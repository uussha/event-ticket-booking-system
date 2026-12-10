import { Navigate, Outlet, Route, Routes } from 'react-router'
import { useAuth } from './auth.jsx'
import AppLayout from './components/AppLayout.jsx'
import AuthPage from './pages/AuthPage.jsx'

function SignedIn() {
  const { user } = useAuth()
  return user ? <Outlet /> : <Navigate to="/login" replace />
}

function SignedOut() {
  const { user } = useAuth()
  return user ? <Navigate to="/events" replace /> : <Outlet />
}

function AdminOnly() {
  const { user } = useAuth()
  return user.is_admin ? <Outlet /> : <Navigate to="/events" replace />
}

function WorkspacePage({ title, description }) {
  return (
    <section className="rounded-3xl border border-indigo-100 bg-white p-7 shadow-sm shadow-indigo-100/60 sm:p-10">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-950">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{description}</p>
    </section>
  )
}

export default function App() {
  return (
    <Routes>
      <Route element={<SignedOut />}>
        <Route path="/login" element={<AuthPage key="login" />} />
        <Route path="/register" element={<AuthPage key="register" registration />} />
      </Route>
      <Route element={<SignedIn />}>
        <Route element={<AppLayout />}>
          <Route path="/events" element={<WorkspacePage title="Explore Events" description="Upcoming events will appear here." />} />
          <Route path="/bookings" element={<WorkspacePage title="My Bookings" description="Your confirmed and cancelled bookings will appear here." />} />
          <Route element={<AdminOnly />}>
            <Route path="/admin" element={<WorkspacePage title="Admin Dashboard" description="Event management will be available here." />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/events" replace />} />
    </Routes>
  )
}
