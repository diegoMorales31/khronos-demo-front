import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { ApiError } from '../api/client'
import { ToastProvider } from '../components/ui'
import { LocaleProvider } from '../lib/i18n'
import { AuthProvider, isDisabledAccount } from './AuthContext'

type Handler = (path: string, init?: RequestInit) => Response | Promise<Response>

function mockFetch(handler: Handler) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input).replace(/^.*\/api/, ''), init)),
  )
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

function renderApp() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LocaleProvider initialLocale="es">
          <AuthProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </AuthProvider>
        </LocaleProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function storeSession(minutesLeft = 30) {
  localStorage.setItem(
    'khronos.session',
    JSON.stringify({ token: 'stored-token', expiresAt: Date.now() + minutesLeft * 60_000, refreshToken: 'stored-refresh' }),
  )
}

const stored = () => JSON.parse(localStorage.getItem('khronos.session') ?? 'null')

const tokenPair = (access: string, refresh: string) =>
  json(200, { accessToken: access, tokenType: 'Bearer', expiresAt: new Date(Date.now() + 3600_000).toISOString(), expiresIn: 3600, refreshToken: refresh })

const bearer = (init?: RequestInit) => (init?.headers as Record<string, string> | undefined)?.Authorization

const admin = { id: 1, username: 'admin', firstName: 'Ana', lastName: 'Gil', phoneNumber: null, email: 'a@b.es', role: 'PLATFORM_ADMIN' }

function signIn() {
  fireEvent.change(screen.getByLabelText('Usuario'), { target: { value: 'lucia' } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'secret123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('stored session', () => {
  it('keeps the session and offers a retry when the server cannot be reached', async () => {
    storeSession()
    mockFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    renderApp()
    expect(await screen.findByText('No se puede conectar con Khronos')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy()
    expect(stored()).not.toBeNull()
  })

  it('does not call a 5xx an expired session', async () => {
    storeSession()
    mockFetch(() => new Response('Bad gateway', { status: 502 }))
    renderApp()
    expect(await screen.findByText('No se puede conectar con Khronos')).toBeTruthy()
    expect(screen.queryByText(/Tu sesión ha terminado/)).toBeNull()
  })

  it('explains a sign-out caused by a disabled account, without trying to refresh', async () => {
    storeSession()
    const paths: string[] = []
    mockFetch((path) => {
      paths.push(path)
      return json(401, { status: 401, message: 'This account is disabled' })
    })
    renderApp()
    expect(await screen.findByText(/tu cuenta está desactivada/)).toBeTruthy()
    expect(stored()).toBeNull()
    expect(paths).not.toContain('/auth/refresh')
  })

  it('says the session ended when the API refuses the refresh token too', async () => {
    storeSession()
    mockFetch(() => json(401, { status: 401, message: 'Your session has expired or is no longer valid. Sign in again', code: 'SESSION_EXPIRED' }))
    renderApp()
    expect(await screen.findByText(/Tu sesión ha terminado/)).toBeTruthy()
    expect(stored()).toBeNull()
  })

  it('reads a disabled account from the error code, whatever the message says', async () => {
    storeSession()
    mockFetch(() => json(401, { status: 401, message: 'Unauthorized', code: 'ACCOUNT_DISABLED' }))
    renderApp()
    expect(await screen.findByText(/tu cuenta está desactivada/)).toBeTruthy()
  })
})

describe('isDisabledAccount', () => {
  const error = (body: { message: string; code?: string }, status = 401) => new ApiError({ status, ...body })

  it('trusts the code when the API sends one', () => {
    expect(isDisabledAccount(error({ message: 'Unauthorized', code: 'ACCOUNT_DISABLED' }))).toBe(true)
    expect(isDisabledAccount(error({ message: 'Sign in again, this token is disabled', code: 'SESSION_EXPIRED' }))).toBe(false)
    expect(isDisabledAccount(error({ message: 'Invalid username or password', code: 'INVALID_CREDENTIALS' }))).toBe(false)
  })

  it('falls back on the message for an API without codes', () => {
    expect(isDisabledAccount(error({ message: 'This account is disabled' }))).toBe(true)
    expect(isDisabledAccount(error({ message: 'Invalid username or password' }))).toBe(false)
  })

  it('only applies to a 401', () => {
    expect(isDisabledAccount(error({ message: 'This account is disabled', code: 'ACCOUNT_DISABLED' }, 403))).toBe(false)
    expect(isDisabledAccount(new Error('This account is disabled'))).toBe(false)
  })
})

describe('login', () => {
  it('locks the button for as long as Retry-After says after too many attempts', async () => {
    mockFetch(() => json(429, { status: 429, message: 'Too many login attempts' }, { 'Retry-After': '30' }))
    renderApp()
    signIn()
    expect(await screen.findByText('Demasiados intentos. Espera 30 segundos y vuelve a probar.')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Espera 30 s' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
  })

  it('counts the wait down and unlocks the button when it is over', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mockFetch(() => json(429, { status: 429, message: 'Too many login attempts' }, { 'Retry-After': '2' }))
      renderApp()
      signIn()
      expect(await screen.findByRole('button', { name: 'Espera 2 s' })).toBeTruthy()
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(screen.getByRole('button', { name: 'Espera 1 s' })).toBeTruthy()
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect((screen.getByRole('button', { name: 'Entrar' }) as HTMLButtonElement).disabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not send a password longer than the API accepts', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderApp()
    fireEvent.change(screen.getByLabelText('Usuario'), { target: { value: 'lucia' } })
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'ñ'.repeat(40) } })
    expect(screen.getByText(/^Es demasiado larga/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Entrar' }) as HTMLButtonElement).disabled).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('words wrong credentials and disabled accounts', async () => {
    mockFetch(() => json(401, { status: 401, message: 'Invalid username or password' }))
    renderApp()
    signIn()
    expect(await screen.findByText('Usuario o contraseña incorrectos.')).toBeTruthy()

    mockFetch(() => json(401, { status: 401, message: 'This account is disabled' }))
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText('Tu cuenta está desactivada. Habla con el responsable de tu local.')).toBeTruthy()
  })
})

describe('staying signed in', () => {
  it('swaps the refresh token on a 401 and repeats the call with the new token', async () => {
    storeSession()
    const refreshCalls: unknown[] = []
    mockFetch((path, init) => {
      if (path === '/auth/refresh') {
        refreshCalls.push(JSON.parse(String(init?.body)))
        return tokenPair('fresh-token', 'fresh-refresh')
      }
      if (bearer(init) !== 'Bearer fresh-token') return json(401, { status: 401, message: 'expired', code: 'SESSION_EXPIRED' })
      if (path === '/users/me') return json(200, admin)
      return json(200, [])
    })
    renderApp()

    expect(await screen.findByRole('heading', { name: 'Propietarios y locales' })).toBeTruthy()
    // Every call that got a 401 waited for the same swap
    expect(refreshCalls).toEqual([{ refreshToken: 'stored-refresh' }])
    expect(stored()).toMatchObject({ token: 'fresh-token', refreshToken: 'fresh-refresh' })
  })

  it('opens the app signed in even when the stored access token ran out long ago', async () => {
    storeSession(-24 * 60)
    mockFetch((path, init) => {
      if (path === '/auth/refresh') return tokenPair('fresh-token', 'fresh-refresh')
      if (bearer(init) !== 'Bearer fresh-token') return json(401, { status: 401, message: 'expired', code: 'SESSION_EXPIRED' })
      return path === '/users/me' ? json(200, admin) : json(200, [])
    })
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Propietarios y locales' })).toBeTruthy()
  })

  it('signs out with the reason when the refresh finds the account disabled', async () => {
    storeSession()
    mockFetch((path) =>
      path === '/auth/refresh'
        ? json(401, { status: 401, message: 'This account is disabled', code: 'ACCOUNT_DISABLED' })
        : json(401, { status: 401, message: 'expired', code: 'SESSION_EXPIRED' }),
    )
    renderApp()
    expect(await screen.findByText(/Se ha cerrado tu sesión porque tu cuenta está desactivada/)).toBeTruthy()
  })

  it('keeps the session when the refresh cannot reach the server', async () => {
    storeSession()
    mockFetch((path) => {
      if (path === '/auth/refresh') throw new TypeError('Failed to fetch')
      return json(401, { status: 401, message: 'expired', code: 'SESSION_EXPIRED' })
    })
    renderApp()
    expect(await screen.findByText('No se puede conectar con Khronos')).toBeTruthy()
    expect(stored()).toMatchObject({ refreshToken: 'stored-refresh' })
  })

  it('keeps the session in localStorage after signing in, refresh token included', async () => {
    mockFetch((path) => {
      if (path === '/auth/login') return tokenPair('new-token', 'new-refresh')
      return path === '/users/me' ? json(200, admin) : json(200, [])
    })
    renderApp()
    signIn()
    expect(await screen.findByRole('heading', { name: 'Propietarios y locales' })).toBeTruthy()
    expect(stored()).toMatchObject({ token: 'new-token', refreshToken: 'new-refresh' })
  })

  it('switches to the person who signed in in another tab, instead of acting as them under the old name', async () => {
    const base64url = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '')
    const jwt = (sub: number) => `${base64url({ alg: 'HS256' })}.${base64url({ sub: String(sub) })}.signature`
    const worker = { ...admin, id: 5, username: 'lucia', firstName: 'Lucía', role: 'WORKER' }
    sessionStorage.setItem('khronos.stockCount.1', 'half typed by Ana')
    localStorage.setItem(
      'khronos.session',
      JSON.stringify({ token: jwt(1), expiresAt: Date.now() + 30 * 60_000, refreshToken: 'ana-refresh' }),
    )
    mockFetch((path, init) => {
      const asWorker = bearer(init) === `Bearer ${jwt(5)}`
      if (path === '/users/me') return json(200, asWorker ? worker : admin)
      if (path === '/workers/5') return json(200, { userId: 5, establishmentId: 1, isActive: true })
      if (path === '/establishments/1') return json(200, { id: 1, name: 'La Terraza', address: 'Calle 1', timeZone: 'Europe/Madrid' })
      if (path === '/time-entries/me/open') return new Response(null, { status: 204 })
      return json(200, [])
    })
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Propietarios y locales' })).toBeTruthy()

    // Another tab signs in as Lucía: the browser's one session is now hers
    const theirs = JSON.stringify({ token: jwt(5), expiresAt: Date.now() + 60 * 60_000, refreshToken: 'lucia-refresh' })
    localStorage.setItem('khronos.session', theirs)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'khronos.session', newValue: theirs }))
    })

    expect(await screen.findByRole('heading', { name: 'Mi horario' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Propietarios y locales' })).toBeNull()
    expect(stored()).toMatchObject({ refreshToken: 'lucia-refresh' })
    expect(sessionStorage.getItem('khronos.stockCount.1')).toBeNull()
  })

  it('stays on the page when another tab only swapped the same person’s tokens', async () => {
    const base64url = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '')
    const jwt = (sub: number, n: number) => `${base64url({ alg: 'HS256' })}.${base64url({ sub: String(sub), n })}.signature`
    localStorage.setItem(
      'khronos.session',
      JSON.stringify({ token: jwt(1, 1), expiresAt: Date.now() + 30 * 60_000, refreshToken: 'first-refresh' }),
    )
    const meCalls: (string | undefined)[] = []
    mockFetch((path, init) => {
      if (path === '/users/me') {
        meCalls.push(bearer(init))
        return json(200, admin)
      }
      return json(200, [])
    })
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Propietarios y locales' })).toBeTruthy()

    const swapped = JSON.stringify({ token: jwt(1, 2), expiresAt: Date.now() + 60 * 60_000, refreshToken: 'second-refresh' })
    localStorage.setItem('khronos.session', swapped)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'khronos.session', newValue: swapped }))
    })

    expect(screen.getByRole('heading', { name: 'Propietarios y locales' })).toBeTruthy()
    expect(meCalls).toHaveLength(1)
  })

  it('tells the API to end the session on sign-out', async () => {
    storeSession()
    const calls: { path: string; body: unknown }[] = []
    mockFetch((path, init) => {
      calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      if (path === '/auth/logout') return new Response(null, { status: 204 })
      return path === '/users/me' ? json(200, admin) : json(200, [])
    })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))

    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeTruthy()
    expect(calls).toContainEqual({ path: '/auth/logout', body: { refreshToken: 'stored-refresh' } })
    expect(stored()).toBeNull()
  })
})
