export class ApiError extends Error {
  constructor(status, message, fields = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
  }
}

function responseError(status, detail) {
  if (typeof detail === 'string') return new ApiError(status, detail)

  const fieldErrors = []
  if (Array.isArray(detail)) {
    for (const error of detail) {
      const field = error.loc?.at(-1)
      if (error.loc?.length > 1 && typeof field === 'string' && typeof error.msg === 'string') {
        fieldErrors.push([field, error.msg])
      }
    }
  }

  const message = fieldErrors.length
    ? 'Check the highlighted fields and try again.'
    : detail?.[0]?.msg || `The request could not be completed (${status}). Please try again.`
  return new ApiError(status, message, Object.fromEntries(fieldErrors))
}

export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const headers = new Headers({ Accept: 'application/json' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (body !== undefined) headers.set('Content-Type', 'application/json')

  let response
  try {
    response = await fetch(`/api${path}`, { method, headers, body: JSON.stringify(body), signal })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new ApiError(0, 'Could not reach EventHub. Please try again.')
  }

  if (response.status === 204) return undefined
  const data = response.headers.get('Content-Type')?.includes('application/json')
    ? await response.json().catch(() => undefined)
    : undefined
  if (!response.ok) throw responseError(response.status, data?.detail)
  return data
}
