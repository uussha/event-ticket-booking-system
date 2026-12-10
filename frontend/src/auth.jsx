import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { ApiError, apiRequest } from './api.js'

const AuthContext = createContext(null)
const sessionKey = 'eventhub.session'
const expiredNotice = 'Your session has expired. Please sign in again.'
const signedOut = { session: null, notice: '' }

function expiration(token) {
  try {
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
    const { exp } = JSON.parse(atob(payload))
    return Number.isFinite(exp) ? exp * 1000 : 0
  } catch {
    return 0
  }
}

function validProfile(user) {
  return Number.isInteger(user?.id) && typeof user.email === 'string' && typeof user.is_admin === 'boolean'
}

function readAuth() {
  try {
    const session = JSON.parse(sessionStorage.getItem(sessionKey))
    if (!validProfile(session?.user)) return signedOut
    if (expiration(session.token) <= Date.now()) return { session: null, notice: expiredNotice }
    return { session, notice: '' }
  } catch {
    return signedOut
  }
}

export function AuthProvider({ children }) {
  const [{ session, notice }, setAuth] = useState(readAuth)
  const token = session?.token

  const expire = useCallback((expiredToken) => {
    setAuth((current) => current.session?.token === expiredToken
      ? { session: null, notice: expiredNotice }
      : current)
  }, [])

  useEffect(() => {
    try {
      if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session))
      else sessionStorage.removeItem(sessionKey)
    } catch {
      // Keep the current session usable if browser storage is unavailable.
    }
  }, [session])

  useEffect(() => {
    if (!token) return undefined
    const timer = window.setTimeout(() => expire(token), Math.max(0, expiration(token) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expire, token])

  async function signIn(credentials) {
    const data = await apiRequest('/auth/login', { method: 'POST', body: credentials })
    if (!validProfile(data?.user) || expiration(data.access_token) <= Date.now()) {
      throw new ApiError(502, 'The sign-in response could not be used. Please try again.')
    }
    setAuth({ session: { token: data.access_token, user: data.user }, notice: '' })
  }

  const request = useCallback(async (path, options) => {
    if (!token || expiration(token) <= Date.now()) {
      if (token) expire(token)
      throw new ApiError(401, expiredNotice)
    }

    try {
      return await apiRequest(path, { ...options, token })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expire(token)
      throw error
    }
  }, [expire, token])

  function signOut() {
    setAuth(signedOut)
  }

  return (
    <AuthContext.Provider value={{ user: session?.user, notice, signIn, signOut, request }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
