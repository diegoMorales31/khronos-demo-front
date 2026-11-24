import { Navigate, Route, Routes } from 'react-router-dom'
import { Building2 } from 'lucide-react'
import { useAuth, useMe } from './auth/AuthContext'
import { Layout, VenuePicker } from './components/Layout'
import { ConnectionLost } from './components/Session'
import { Empty, ErrorNote, Loading } from './components/ui'
import { useT } from './lib/i18n'
import { useHasFeature } from './lib/plan'
import { VenueProvider, useVenue } from './lib/VenueContext'
import Login from './pages/Login'
import Notifications from './pages/Notifications'
import Account from './pages/Account'
import SummaryPage from './pages/owner/SummaryPage'
import SchedulePage from './pages/owner/SchedulePage'
import CashPage from './pages/owner/CashPage'
import ExpensesPage from './pages/owner/ExpensesPage'
import InventoryPage from './pages/owner/inventory/InventoryPage'
import HoursPage from './pages/owner/HoursPage'
import EventsPage from './pages/owner/EventsPage'
import TeamPage from './pages/owner/TeamPage'
import PersonPage from './pages/owner/PersonPage'
import VenuePage from './pages/owner/VenuePage'
import MySchedule from './pages/worker/MySchedule'
import MyHours from './pages/worker/MyHours'
import AdminPage from './pages/admin/AdminPage'

export default function App() {
  const { user, ready, bootError } = useAuth()
  if (!ready) return null
  // A stored session that could not be checked is kept, so the person can retry
  if (!user) return bootError ? <ConnectionLost /> : <Login />
  return user.role === 'OWNER' ? (
    <VenueProvider>
      <OwnerApp />
    </VenueProvider>
  ) : (
    <SimpleApp />
  )
}

function OwnerApp() {
  const { venue, loading, error } = useVenue()
  return (
    <Routes>
      <Route element={<Layout venuePicker={<VenuePicker />} />}>
        <Route path="/account" element={<Account />} />
        <Route
          path="*"
          element={
            loading ? (
              <div className="page"><Loading /></div>
            ) : error ? (
              <div className="page"><ErrorNote error={error} /></div>
            ) : !venue ? (
              <NoVenue />
            ) : (
              <OwnerRoutes key={venue.id} />
            )
          }
        />
      </Route>
    </Routes>
  )
}

/** Only the pages of the owner's plan exist; an address of any other goes back to the start */
function OwnerRoutes() {
  const hasCash = useHasFeature('CASH')
  const hasInventory = useHasFeature('INVENTORY')
  return (
    <Routes>
      {/* The owner starts on the summary when the plan has it, else on the schedule, which has its own address */}
      <Route index element={hasCash ? <SummaryPage /> : <Navigate to="/schedule" replace />} />
      <Route path="schedule" element={<SchedulePage />} />
      <Route path="hours" element={<HoursPage />} />
      {hasCash && <Route path="cash" element={<CashPage />} />}
      {hasCash && <Route path="expenses" element={<ExpensesPage />} />}
      {hasInventory && <Route path="inventory/*" element={<InventoryPage />} />}
      <Route path="events" element={<EventsPage />} />
      <Route path="team" element={<TeamPage />} />
      <Route path="team/:workerId" element={<PersonPage />} />
      <Route path="venue" element={<VenuePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function NoVenue() {
  const t = useT()
  return (
    <div className="page">
      <div className="card">
        <Empty icon={Building2} title={t.noVenue.title}>
          {t.noVenue.body}
        </Empty>
      </div>
    </div>
  )
}

function SimpleApp() {
  const me = useMe()
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={me.role === 'WORKER' ? <MySchedule /> : <AdminPage />} />
        {me.role === 'WORKER' && <Route path="hours" element={<MyHours />} />}
        {me.role === 'WORKER' && <Route path="notifications" element={<Notifications />} />}
        <Route path="account" element={<Account />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
