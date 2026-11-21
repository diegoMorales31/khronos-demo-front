import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  Building2,
  CalendarClock,
  CalendarRange,
  Clock,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Package,
  ReceiptText,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useAuth, useMe } from '../auth/AuthContext'
import type { PlanFeature } from '../api/types'
import { showAppBadge } from '../lib/badge'
import { useT, type Messages } from '../lib/i18n'
import { planIncludes, planOf } from '../lib/plan'
import { forgetPushDevice, syncPush } from '../lib/push'
import { useVenue } from '../lib/VenueContext'
import { displayName, initials, keys, useUnreadCount } from '../lib/queries'
import { ErrorBoundary } from './ErrorBoundary'
import { Avatar, Logo } from './ui'

interface NavItem {
  to: string
  label: keyof Messages['nav']
  icon: LucideIcon
  /** Only shown when the owner's plan includes it */
  feature?: PlanFeature
}

const NAV: Record<string, NavItem[]> = {
  OWNER: [
    { to: '/', label: 'summary', icon: LayoutDashboard, feature: 'CASH' },
    { to: '/schedule', label: 'schedule', icon: CalendarRange },
    { to: '/hours', label: 'hours', icon: Clock },
    { to: '/cash', label: 'cash', icon: Wallet, feature: 'CASH' },
    { to: '/expenses', label: 'expenses', icon: ReceiptText, feature: 'CASH' },
    { to: '/inventory', label: 'inventory', icon: Package, feature: 'INVENTORY' },
    { to: '/events', label: 'events', icon: CalendarClock },
    { to: '/team', label: 'team', icon: Users },
    { to: '/venue', label: 'venue', icon: MapIcon },
  ],
  WORKER: [
    { to: '/', label: 'mySchedule', icon: CalendarRange },
    { to: '/hours', label: 'myHours', icon: Clock },
    { to: '/notifications', label: 'notifications', icon: Bell },
  ],
  PLATFORM_ADMIN: [{ to: '/', label: 'admin', icon: Building2 }],
}

export function Layout({ venuePicker }: { venuePicker?: ReactNode }) {
  const t = useT()
  const me = useMe()
  const { logout, signedInAt } = useAuth()
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // Only workers get notifications today
  const unreadCount = useUnreadCount(me.role === 'WORKER').data
  const unread = unreadCount ?? 0
  const sidebarId = useId()
  const sidebarRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => setOpen(false), [location.pathname])

  // The app's icon shows the same count as the menu: reading notices here brings it down, and a push
  // while the app is closed puts it up (src/sw.ts). Nothing is shown until the count has loaded
  useEffect(() => {
    if (unreadCount !== undefined) void showAppBadge(unreadCount)
  }, [unreadCount])

  // Each sign-in and app start puts this device back on the worker's list, if they turned notifications on here
  useEffect(() => {
    if (me.role === 'WORKER') void syncPush(me.id)
  }, [me.id, me.role, signedInAt])

  // A tapped notification, with the app already open: the service worker asks for its page
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_URL' && typeof event.data.url === 'string') navigate(event.data.url)
      // A push arrived while the app is open: its notice is already in the list
      if (event.data?.type === 'PUSH_RECEIVED') void queryClient.invalidateQueries({ queryKey: keys.notifications() })
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [navigate, queryClient])

  const signOut = async () => {
    await forgetPushDevice()
    logout()
  }

  // On small screens the menu slides over the page: focus goes into it, and Escape closes it
  useEffect(() => {
    if (!open) return
    sidebarRef.current?.querySelector<HTMLElement>('.nav a')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className={open ? 'shell nav-open' : 'shell'}>
      <aside className="sidebar" id={sidebarId} ref={sidebarRef}>
        <div className="brand">
          <Logo />
          Khronos
        </div>

        {venuePicker}

        <nav className="nav" aria-label={t.nav.main}>
          {NAV[me.role]
            .filter((item) => !item.feature || planIncludes(planOf(me), item.feature))
            .map((item) => (
              <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
                <item.icon size={16} strokeWidth={1.5} />
                {t.nav[item.label]}
                {item.to === '/notifications' && unread > 0 && (
                  <span className="nav-badge" aria-label={t.inbox.unreadCount(unread)}>
                    {unread}
                  </span>
                )}
              </NavLink>
            ))}
        </nav>

        <div className="sidebar-foot">
          <NavLink to="/account" className="nav-link">
            <UserCog size={16} strokeWidth={1.5} />
            {t.nav.account}
          </NavLink>
          <button className="nav-link" onClick={signOut}>
            <LogOut size={16} strokeWidth={1.5} />
            {t.nav.signOut}
          </button>
          <div className="user-chip">
            <Avatar initials={initials(me)} />
            <div className="who">
              <span>{displayName(me)}</span>
              <span>{t.roles[me.role]}</span>
            </div>
          </div>
        </div>
      </aside>

      {open && <div className="overlay" style={{ zIndex: 35 }} onClick={() => setOpen(false)} />}

      <div>
        <div className="mobile-bar">
          <button
            ref={menuButtonRef}
            className="btn btn-ghost btn-icon"
            onClick={() => setOpen(true)}
            aria-label={t.nav.openMenu}
            aria-expanded={open}
            aria-controls={sidebarId}
          >
            <Menu size={18} strokeWidth={1.5} />
          </button>
          <div className="brand" style={{ padding: 0 }}>
            <Logo />
            Khronos
          </div>
          {me.role === 'WORKER' && (
            <Link
              to="/notifications"
              className="btn btn-ghost btn-icon mobile-bell"
              aria-label={unread > 0 ? `${t.nav.notifications}, ${t.inbox.unreadCount(unread)}` : t.nav.notifications}
            >
              <Bell size={18} strokeWidth={1.5} />
              {unread > 0 && (
                <span className="nav-badge" aria-hidden>
                  {unread}
                </span>
              )}
            </Link>
          )}
        </div>
        <main className="main">
          {/* A crash on one page keeps the menu usable, and clears when another page is opened */}
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  )
}

export function VenuePicker() {
  const t = useT()
  const { venues, venue, setVenueId } = useVenue()
  if (!venue) return null
  if (venues.length === 1) {
    return (
      <div className="venue-static">
        <div className="venue-name">{venue.establishmentName}</div>
        <div className="muted" style={{ fontSize: 13 }}>
          {venue.establishmentAddress}
        </div>
      </div>
    )
  }
  return (
    <div className="venue-picker">
      <select
        className="select"
        aria-label={t.nav.venuePicker}
        value={venue.id}
        onChange={(e) => setVenueId(Number(e.target.value))}
      >
        {venues.map((v) => (
          <option key={v.id} value={v.id}>
            {v.establishmentName}
          </option>
        ))}
      </select>
    </div>
  )
}
