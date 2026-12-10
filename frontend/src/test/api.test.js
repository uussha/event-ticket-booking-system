import { describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../api.js'

function mockFetch(response) {
  const fetch = vi.fn().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('API client', () => {
  it('sends JSON and a bearer token to the same-origin API', async () => {
    const fetch = mockFetch(Response.json({ id: 5 }, { status: 201 }))

    await expect(apiRequest('/events/2/book', {
      method: 'POST', body: { tickets: 2 }, token: 'test-access-token',
    })).resolves.toEqual({ id: 5 })

    const [[url, request]] = fetch.mock.calls
    const headers = new Headers(request.headers)
    expect(url).toBe('/api/events/2/book')
    expect(request.method).toBe('POST')
    expect(headers.get('Authorization')).toBe('Bearer test-access-token')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(request.body)).toEqual({ tickets: 2 })
  })

  it('returns no data for a 204 response', async () => {
    mockFetch(new Response(null, { status: 204 }))
    await expect(apiRequest('/events/2', { method: 'DELETE' })).resolves.toBeUndefined()
  })

  it('preserves a conflict message and status', async () => {
    mockFetch(Response.json({ detail: 'The booking is already cancelled.' }, { status: 409 }))
    await expect(apiRequest('/bookings/5/cancel', { method: 'POST' })).rejects.toMatchObject({
      status: 409, message: 'The booking is already cancelled.',
    })
  })

  it('maps FastAPI validation details to form fields', async () => {
    mockFetch(Response.json({ detail: [
      { loc: ['body', 'email'], msg: 'Enter a valid email address.', type: 'value_error' },
    ] }, { status: 422 }))

    await expect(apiRequest('/auth/register', { method: 'POST', body: {} })).rejects.toMatchObject({
      status: 422, fields: { email: 'Enter a valid email address.' },
    })
  })

  it('explains a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(apiRequest('/events')).rejects.toMatchObject({
      status: 0, message: 'Could not reach EventHub. Please try again.',
    })
  })
})
