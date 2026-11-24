import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ApiError, setAccessToken, setUnauthorizedHandler } from '../api/client'
import { api } from '../api/endpoints'
import type { TokenResponse, User } from '../api/types'
import { showAppBadge } from '../lib/badge'
import { clearDrafts } from '../lib/drafts'

// Signing in keeps the person signed in on this device until they sign out. The API's access token
// lasts an hour; the refresh token that comes with it is swapped for a new pair before then, or on the
// first 401, without anyone noticing. Both live in localStorage, so closing the app or the tab keeps
// the session. It ends when the API refuses the refresh token: signed out, password changed or reset,
// account deactivated, or the device unused for the API's idle time.
const STORAGE_KEY = 'khronos.session'
// Swap the pair this long before the access token runs out
const REFRESH_BEFORE_MS = 60_000

interface Session {
  token: string
  /** Epoch milliseconds */
  expiresAt: number
  refreshToken: string
}

export type SignOutReason = 'expired' | 'disabled' | null

interface AuthState {
  user: User | null
  ready: boolean
  /** Changes on each sign-in or app start, not on the silent refreshes in between */
  signedInAt: number | null
  /** Why the last session ended, so the login screen can say so */
  signOutReason: SignOutReason
  /** The stored session could not be checked (no connection, server error); it is kept for a retry */
  bootError: unknown
  retryBoot: () => Promise<void>
  login: (username: string, password: string) => Promise<void>
  logout: () => void
  setUser: (user: User) => void
}

const AuthContext = createContext<AuthState | null>(null)

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Session
    return typeof s.token === 'string' && typeof s.expiresAt === 'number' && typeof s.refreshToken === 'string' ? s : null
  } catch {
    return null
  }
}

function writeSession(session: Session | null) {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage blocked: the session lasts until reload
  }
}

function toSession(token: TokenResponse): Session {
  return { token: token.accessToken, expiresAt: Date.parse(token.expiresAt), refreshToken: token.refreshToken }
}

/** Whose session it is: the subject of the access token (the API's user id), or null if it can't be read */
function sessionUser(session: Session): string | null {
  try {
    const payload = session.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const sub = (JSON.parse(atob(payload)) as { sub?: unknown }).sub
    return sub == null ? null : String(sub)
  } catch {
    return null
  }
}

/**
 * Tabs share the stored session, so only one of them swaps the refresh token at a time: the API ends
 * a session whose replaced token comes back later. Where the browser has no Web Locks, tabs go ahead
 * on their own and the API's short grace for a replaced token covers the race.
 */
function oneTabAtATime<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request('khronos.session', task)
  return task()
}

/**
 * The API answers 401 when a worker is deactivated. Newer APIs say so with the code
 * ACCOUNT_DISABLED; older ones send no code, only the message "This account is disabled".
 */
export function isDisabledAccount(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 401) return false
  if (error.code) return error.code === 'ACCOUNT_DISABLED'
  return /disabled|deactivated/i.test(error.message)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [signedInAt, setSignedInAt] = useState<number | null>(null)
  const [signOutReason, setSignOutReason] = useState<SignOutReason>(null)
  const [bootError, setBootError] = useState<unknown>(null)
  const session = useRef<Session | null>(null)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refreshing = useRef<Promise<string | null> | null>(null)
  // Set below; the timer and the 401 handler both refresh, and refreshing schedules the next timer
  const refreshRef = useRef<() => Promise<string | null>>(async () => null)

  const endSession = useCallback(
    (reason: SignOutReason) => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
      refreshTimer.current = null
      session.current = null
      writeSession(null)
      // What this person left half typed is not for whoever signs in next on this device, nor their count on the icon
      clearDrafts()
      void showAppBadge(0)
      setAccessToken(null)
      setSignedInAt(null)
      setUser(null)
      setBootError(null)
      setSignOutReason(reason)
      queryClient.clear()
    },
    [queryClient],
  )

  const adoptSession = useCallback((next: Session) => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current)
    session.current = next
    writeSession(next)
    setAccessToken(next.token)
    refreshTimer.current = setTimeout(
      () => void refreshRef.current().catch(() => {}),
      Math.max(0, next.expiresAt - REFRESH_BEFORE_MS - Date.now()),
    )
  }, [])

  /**
   * Swaps the refresh token for a new pair and answers with the new access token, or null once the
   * session has ended. A lost connection throws instead and keeps the session, to try again later.
   */
  const refresh = useCallback((): Promise<string | null> => {
    refreshing.current ??= oneTabAtATime(async () => {
      const mine = session.current
      if (!mine) return null
      // Another tab may have swapped it while this one waited
      const stored = readSession()
      if (stored && stored.refreshToken !== mine.refreshToken) {
        adoptSession(stored)
        if (stored.expiresAt - REFRESH_BEFORE_MS > Date.now()) return stored.token
      }
      const current = session.current ?? mine
      try {
        const next = toSession(await api.auth.refresh(current.refreshToken))
        adoptSession(next)
        return next.token
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          endSession(isDisabledAccount(e) ? 'disabled' : 'expired')
          return null
        }
        throw e
      }
    }).finally(() => {
      refreshing.current = null
    })
    return refreshing.current
  }, [adoptSession, endSession])

  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])

  const logout = useCallback(() => {
    const refreshToken = session.current?.refreshToken
    // The API forgets the session; signing out here does not wait for it
    if (refreshToken) void api.auth.logout(refreshToken).catch(() => {})
    endSession(null)
  }, [endSession])

  // A 401 has already ended the session through the handler. Anything else, like a lost
  // connection or a 5xx, keeps the session so the person can retry instead of being signed out.
  const loadUser = useCallback(async () => {
    try {
      setUser(await api.users.me())
      setBootError(null)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setBootError(e)
    }
  }, [])

  useEffect(() => {
    // A 401 on an authenticated call: try a new token, unless the account is disabled
    setUnauthorizedHandler(async (error) => {
      if (isDisabledAccount(error)) {
        endSession('disabled')
        return null
      }
      return refresh()
    })
    const stored = readSession()
    if (!stored) {
      setReady(true)
      return () => setUnauthorizedHandler(null)
    }
    // An expired access token is fine: the first call gets a 401 and swaps the refresh token
    adoptSession(stored)
    setSignedInAt(Date.now())
    loadUser().finally(() => setReady(true))
    return () => {
      setUnauthorizedHandler(null)
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
    }
  }, [endSession, adoptSession, refresh, loadUser])

  // Someone else signed in in another tab. The browser holds one session, now theirs, so this tab
  // becomes theirs too: it starts again from their home page, with nothing of the previous person's
  // left in it, instead of showing one person while acting as another.
  const switchAccount = useCallback(
    (next: Session) => {
      setReady(false)
      setUser(null)
      clearDrafts()
      void showAppBadge(0)
      queryClient.clear()
      adoptSession(next)
      navigate('/', { replace: true })
      void loadUser().finally(() => {
        setSignedInAt(Date.now())
        setSignOutReason(null)
        setReady(true)
      })
    },
    [queryClient, adoptSession, navigate, loadUser],
  )

  // Signing out in another tab signs out this one; a pair swapped there is picked up here, and a
  // sign-in there as someone else switches this tab to them
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !session.current) return
      const stored = readSession()
      if (!stored) endSession(null)
      else if (stored.refreshToken !== session.current.refreshToken) {
        const mine = sessionUser(session.current)
        const theirs = sessionUser(stored)
        if (mine && theirs && mine !== theirs) switchAccount(stored)
        else adoptSession(stored)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [endSession, adoptSession, switchAccount])

  // Coming back online is a good moment to try the stored session again
  useEffect(() => {
    if (!bootError) return
    const retry = () => void loadUser()
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [bootError, loadUser])

  const login = useCallback(
    async (username: string, password: string) => {
      const previous = session.current?.refreshToken
      adoptSession(toSession(await api.auth.login(username, password)))
      // Signing in again on this device (as after a password change) leaves no other session behind here
      if (previous) void api.auth.logout(previous).catch(() => {})
      try {
        setUser(await api.users.me())
        setSignedInAt(Date.now())
        setSignOutReason(null)
        setBootError(null)
      } catch (e) {
        endSession(null)
        throw e
      }
    },
    [adoptSession, endSession],
  )

  const value = useMemo(
    () => ({
      user,
      ready,
      signedInAt,
      signOutReason,
      bootError,
      retryBoot: loadUser,
      login,
      logout,
      setUser,
    }),
    [user, ready, signedInAt, signOutReason, bootError, loadUser, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export function useMe(): User {
  const { user } = useAuth()
  if (!user) throw new Error('useMe needs a signed-in user')
  return user
}
