import { Link, NavLink, Outlet } from 'react-router'
import { useAuth } from '../auth.jsx'
import Brand from './Brand.jsx'

export default function AppLayout() {
  const { user, signOut } = useAuth()

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="border-b border-indigo-100 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 sm:px-8">
          <Link to="/events" className="rounded-md text-indigo-950"><Brand /></Link>
          <nav aria-label="Main navigation" className="order-last flex w-full flex-wrap gap-1 md:order-none md:w-auto">
            <NavLink className="nav-link" to="/events">Explore Events</NavLink>
            <NavLink className="nav-link" to="/bookings">My Bookings</NavLink>
            {user.is_admin && <NavLink className="nav-link" to="/admin">Admin Dashboard</NavLink>}
          </nav>
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden max-w-32 truncate text-sm text-slate-600 lg:inline">{user.email}</span>
            <button className="sign-out" type="button" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <Outlet />
      </main>
    </>
  )
}
