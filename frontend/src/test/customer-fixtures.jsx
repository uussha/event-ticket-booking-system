import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import App from '../App.jsx'
import { AuthProvider } from '../auth.jsx'

function renderSignedIn(path, isAdmin) {
  const payload = btoa(JSON.stringify({ sub: '20', exp: Math.floor(Date.now() / 1000) + 1800 }))
    .replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_')
  const token = `test-header.${payload}.test-signature`
  sessionStorage.setItem('eventhub.session', JSON.stringify({
    token, user: { id: 20, email: 'customer@example.com', is_admin: isAdmin },
  }))
  render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>)
  return token
}

export function renderCustomer(path = '/events') {
  return renderSignedIn(path, false)
}

export function renderAdmin() {
  return renderSignedIn('/admin', true)
}

export function mockFetch() {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  return fetch
}

export function makeEvent(fields = {}) {
  return {
    id: 3,
    event_code: 'EVT-003',
    name: 'Evening Jazz',
    category: 'Concert',
    venue: 'Riverside Hall',
    starts_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    ticket_price: '19.99',
    seats_available: 4,
    seat_version: 0,
    ...fields,
  }
}
