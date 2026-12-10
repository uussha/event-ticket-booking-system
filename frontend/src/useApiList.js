import { useEffect, useMemo, useState } from 'react'
import { useAuth } from './auth.jsx'

export function useApiList(path) {
  const { request } = useAuth()
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState(null)
  const query = useMemo(() => ({ path, revision }), [path, revision])

  useEffect(() => {
    const controller = new AbortController()
    request(query.path, { signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setResult({ query, items })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ query, error: error.message })
      })
    return () => controller.abort()
  }, [query, request])

  const current = result?.query === query ? result : null
  return {
    items: current?.items ?? [],
    error: current?.error,
    loading: current === null,
    reload: () => setRevision((value) => value + 1),
  }
}
