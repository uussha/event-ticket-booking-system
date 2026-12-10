import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ApiError, apiRequest } from '../api.js'
import { useAuth } from '../auth.jsx'
import Brand from '../components/Brand.jsx'

const passwordHint = 'Use at least 12 characters.'

export default function AuthPage({ registration = false }) {
  const { signIn, notice } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const registeredEmail = registration ? '' : state?.registeredEmail || ''
  const [email, setEmail] = useState(registeredEmail)
  const [password, setPassword] = useState('')
  const [fields, setFields] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const title = registration ? 'Create account' : 'Sign in'
  const status = registeredEmail ? 'Account created. Sign in to continue.' : registration ? '' : notice

  async function submit(event) {
    event.preventDefault()
    if (busy) return

    const problems = {}
    if (!email.trim() || event.currentTarget.elements.email.validity.typeMismatch) {
      problems.email = 'Enter a valid email address.'
    }
    if (registration && Array.from(password).length < 12) problems.password = passwordHint
    if (!registration && !password) problems.password = 'Enter your password.'
    setFields(problems)
    setError('')
    if (Object.keys(problems).length) return

    setBusy(true)
    const credentials = { email: email.trim(), password }
    try {
      if (registration) {
        await apiRequest('/auth/register', { method: 'POST', body: credentials })
        navigate('/login', { replace: true, state: { registeredEmail: credentials.email } })
      } else {
        await signIn(credentials)
      }
    } catch (requestError) {
      if (requestError instanceof ApiError) setFields(requestError.fields)
      setError(requestError.message || 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-6 sm:px-8 sm:py-10">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-indigo-100 bg-white shadow-xl shadow-indigo-100/70 md:grid-cols-[0.95fr_1.05fr]">
        <aside className="auth-hero flex flex-col items-start justify-between px-7 py-6 text-white sm:px-10 md:min-h-[37rem] md:py-10">
          <Brand />
          <div className="hero-art" aria-hidden="true">
            <span className="ticket ticket-back" />
            <span className="ticket ticket-front"><span /><span /></span>
          </div>
          <div className="relative hidden md:block">
            <p className="max-w-72 text-4xl leading-tight font-semibold tracking-tight">Find your next event.</p>
            <p className="mt-3 text-sm leading-relaxed text-indigo-100">Discover events and manage your tickets in one place.</p>
          </div>
        </aside>
        <section className="flex flex-col justify-center p-7 sm:p-10 md:p-14" aria-labelledby="account-title">
          <h1 id="account-title" className="text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {registration ? 'Use your email to get started.' : 'Use your email and password to access EventHub.'}
          </p>
          {status && <p role="status" className="mt-5 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900">{status}</p>}
          <form noValidate onSubmit={submit} aria-busy={busy} className="mt-6 space-y-5">
            {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
            <div>
              <label htmlFor="account-email" className="form-label">Email address</label>
              <input
                id="account-email" name="email" type="email" autoComplete="email" required
                className="form-input" value={email} onChange={(event) => setEmail(event.target.value)}
                disabled={busy} aria-invalid={Boolean(fields.email)}
                aria-describedby={fields.email ? 'email-error' : undefined}
              />
              {fields.email && <p id="email-error" className="field-error">{fields.email}</p>}
            </div>
            <div>
              <label htmlFor="account-password" className="form-label">Password</label>
              <input
                id="account-password" name="password" type="password" required
                autoComplete={registration ? 'new-password' : 'current-password'} minLength={registration ? 12 : undefined}
                className="form-input" value={password} onChange={(event) => setPassword(event.target.value)}
                disabled={busy} aria-invalid={Boolean(fields.password)}
                aria-describedby={registration || fields.password ? 'password-detail' : undefined}
              />
              {(registration || fields.password) && (
                <p id="password-detail" className={fields.password ? 'field-error' : 'mt-2 text-sm text-slate-500'}>
                  {fields.password || passwordHint}
                </p>
              )}
            </div>
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? (registration ? 'Creating account…' : 'Signing in…') : title}
            </button>
          </form>
          <p className="mt-6 text-sm text-slate-600">
            {registration ? 'Already have an account? ' : 'New to EventHub? '}
            <Link className="font-semibold text-indigo-700 hover:underline" to={registration ? '/login' : '/register'}>
              {registration ? 'Sign in' : 'Create account'}
            </Link>
          </p>
        </section>
      </div>
    </main>
  )
}
