import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'
import { AuthProvider, useAuth } from '../auth.jsx'

const customer = { id: 7, email: 'customer@example.com', is_admin: false }
const admin = { id: 8, email: 'admin@example.com', is_admin: true }
const password = 'test-account-password'

function fakeToken(account, expiresInSeconds = 1800) {
  const encode = (claims) => btoa(JSON.stringify(claims)).replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_')
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds
  return `${encode({ alg: 'HS256' })}.${encode({ sub: String(account.id), exp })}.test-signature`
}

function storeSession(account, expiresInSeconds) {
  const token = fakeToken(account, expiresInSeconds)
  sessionStorage.setItem('eventhub.session', JSON.stringify({ token, user: account }))
  return token
}

function renderApp(path, extra = null) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
        {extra}
      </AuthProvider>
    </MemoryRouter>,
  )
}

async function fillCredentials(user, email = customer.email, secret = password) {
  await user.type(screen.getByLabelText('Email address'), email)
  await user.type(screen.getByLabelText('Password', { exact: true }), secret)
}

function loginResponse(account) {
  return Response.json({ access_token: fakeToken(account), token_type: 'bearer', user: account })
}

function RequestProbe() {
  const { user, request } = useAuth()
  if (!user) return null
  return <button onClick={() => request('/bookings/me').catch(() => {})}>Refresh bookings</button>
}

describe('EventHub access and navigation', () => {
  it.each(['/events', '/bookings', '/admin'])('requires sign-in for %s', async (path) => {
    renderApp(path)

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Admin Dashboard' })).not.toBeInTheDocument()
  })

  it('signs in a customer, shows customer navigation, and restores the session on reload', async () => {
    const fetch = vi.fn().mockResolvedValue(loginResponse(customer))
    vi.stubGlobal('fetch', fetch)
    const user = userEvent.setup()
    const rendered = renderApp('/login')
    await fillCredentials(user)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Explore Events' })).toBeVisible()
    const navigation = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    expect(navigation.getByRole('link', { name: 'My Bookings' })).toBeVisible()
    expect(navigation.queryByRole('link', { name: 'Admin Dashboard' })).not.toBeInTheDocument()
    const [[url, request]] = fetch.mock.calls
    expect(url).toBe('/api/auth/login')
    expect(JSON.parse(request.body)).toEqual({ email: customer.email, password })

    rendered.unmount()
    renderApp('/bookings')
    expect(await screen.findByRole('heading', { name: 'My Bookings' })).toBeVisible()
  })

  it('shows and opens admin navigation for an authenticated admin', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(loginResponse(admin)))
    const user = userEvent.setup()
    renderApp('/login')
    await fillCredentials(user, admin.email)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await user.click(await screen.findByRole('link', { name: 'Admin Dashboard' }))

    expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeVisible()
  })

  it('keeps a signed-in customer out of a direct admin URL', async () => {
    storeSession(customer)
    renderApp('/admin')

    expect(await screen.findByRole('heading', { name: 'Explore Events' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Admin Dashboard' })).not.toBeInTheDocument()
  })

  it('signs out and clears the stored session', async () => {
    storeSession(admin)
    const user = userEvent.setup()
    renderApp('/admin')

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(sessionStorage.getItem('eventhub.session')).toBeNull()
  })

  it('redirects an expired stored session with an explanation', async () => {
    storeSession(customer, -10)
    renderApp('/events')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent(/session has expired/i)
    expect(sessionStorage.getItem('eventhub.session')).toBeNull()
  })

  it('redirects when a token expires while the user is on a protected page', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-01-01T12:00:00Z'))
    storeSession(customer, 2)
    renderApp('/events')
    expect(screen.getByRole('heading', { name: 'Explore Events' })).toBeVisible()

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent(/session has expired/i)
  })

  it('redirects on a protected API 401 even before the local expiry time', async () => {
    const token = storeSession(customer)
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ detail: 'A valid bearer token is required.' }, { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    const user = userEvent.setup()
    renderApp('/events', <RequestProbe />)

    expect(await screen.findByText('No upcoming events')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Refresh bookings' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent(/session has expired/i)
    expect(fetch.mock.calls[1][0]).toBe('/api/bookings/me')
    expect(new Headers(fetch.mock.calls[1][1].headers).get('Authorization')).toBe(`Bearer ${token}`)
  })
})

describe('EventHub account forms', () => {
  it('disables sign-in while the request is pending', async () => {
    let complete
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise((resolve) => { complete = resolve })))
    const user = userEvent.setup()
    renderApp('/login')
    await fillCredentials(user)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled()
    complete(loginResponse(customer))
    expect(await screen.findByRole('heading', { name: 'Explore Events' })).toBeVisible()
  })

  it('displays an incorrect-password error without treating it as session expiry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'Incorrect email or password.' }, { status: 401 })))
    const user = userEvent.setup()
    renderApp('/login')
    await fillCredentials(user)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.')
    expect(screen.queryByText(/session has expired/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('validates registration before submitting invalid values', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const user = userEvent.setup()
    renderApp('/register')
    await fillCredentials(user, 'not-an-email', 'too-short')

    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(screen.getByText('Enter a valid email address.')).toBeVisible()
    expect(screen.getByLabelText('Password', { exact: true })).toHaveAccessibleDescription(/at least 12 characters/i)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('registers an account and sends the user to sign-in', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(customer, { status: 201 }))
    vi.stubGlobal('fetch', fetch)
    const user = userEvent.setup()
    renderApp('/register')
    await fillCredentials(user)

    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent(/account created/i)
    expect(screen.getByLabelText('Email address')).toHaveValue(customer.email)
    const [[url, request]] = fetch.mock.calls
    expect(url).toBe('/api/auth/register')
    expect(JSON.parse(request.body)).toEqual({ email: customer.email, password })
    expect(sessionStorage.getItem('eventhub.session')).toBeNull()
  })

  it('displays a duplicate-email error and keeps registration available', async () => {
    const detail = 'An account with this email already exists.'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail }, { status: 409 })))
    const user = userEvent.setup()
    renderApp('/register')
    await fillCredentials(user)

    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled()
  })
})
