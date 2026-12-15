import { useCallback, useEffect, useRef, useState } from 'preact/compat'

const minute = 60_000
const storageKey = 'tide:market:v2'

function cachedOverview() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey))
    const age = Date.now() - value?.fetched
    if (age >= 0 && age < 60 * minute && (value.sol?.samples || value.sol?.missingSpark) && value.tokens?.length &&
        (!value.pro || value.accessUntil > Date.now())) return value
    if (value) localStorage.removeItem(storageKey)
  } catch {
    // Storage can be disabled independently of network access.
  }
  return null
}

function retryTime(header) {
  const now = Date.now()
  const until = /^\d+$/.test(header) ? now + Number(header) * 1000 : Date.parse(header)
  return Number.isFinite(until) && until > now ? until : now + minute
}

// The pool feed expires at UTC midnight (earlier for partial coverage).
// Quotes expire five minutes after collection, not five minutes after page load.
export function useSnapshot(url, enabled = true) {
  const [data, setData] = useState(() => (url === '/api/market' ? cachedOverview() : null))
  const [expires, setExpires] = useState(0)
  const lastSaved = useRef(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const active = useRef(null)
  const timer = useRef(null)
  const due = useRef(0)
  const throttledUntil = useRef(0)
  const disconnected = useRef(false)
  const refresh = useCallback(
    async function refresh() {
      if (!enabled || document.hidden || active.current || Date.now() < throttledUntil.current || !navigator.onLine) return
      clearTimeout(timer.current)
      const controller = new AbortController()
      active.current = controller
      // Bound both connection and body reads, independently of route cancellation.
      const deadline = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
        url === '/api/history' ? 28_000 : 18_000)
      setLoading(true)
      try {
        const response = await fetch(url, { signal: controller.signal })
        if (controller.signal.aborted) return
        disconnected.current = false
        if (response.status === 429 || (response.status === 503 && response.headers.has('Retry-After'))) {
          throttledUntil.current = retryTime(response.headers.get('Retry-After'))
          due.current = throttledUntil.current
          setError(true)
          return
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const next = await response.json()
        if (controller.signal.aborted) return
        const cutoff = next.pro || url === '/api/history' || url.startsWith('/api/chain?')
          ? Number(response.headers.get('X-Analyst-Until')) : 0
        if (cutoff) next.accessUntil = cutoff
        const expiry = Math.min(next.expires ?? next.fetched + 5 * minute, cutoff || Infinity)
        const fresh = Number.isFinite(expiry) && expiry > Date.now()
        due.current = fresh ? expiry : Date.now() + minute
        // Never certify the localStorage copy merely because its timestamp matches.
        if (url === '/api/market' && lastSaved.current == null) setData(next)
        else setData((previous) => (previous?.fetched === next.fetched && previous.pro === next.pro ? previous : next))
        setExpires(expiry)
        if (fresh && url === '/api/market' && next.fetched !== lastSaved.current) {
          try {
            localStorage.setItem(storageKey, JSON.stringify(next))
            lastSaved.current = next.fetched
          } catch {
            // Still show the verified response when local storage is full.
          }
        }
        setError(!fresh)
      } catch (failure) {
        if (active.current !== controller) return
        disconnected.current = failure instanceof TypeError
        due.current = Date.now() + minute
        setError(true)
      } finally {
        clearTimeout(deadline)
        if (active.current === controller) {
          active.current = null
          setLoading(false)
          if (!document.hidden && navigator.onLine) timer.current = setTimeout(refresh, due.current - Date.now())
        }
      }
    },
    [url, enabled],
  )

  useEffect(() => {
    if (!enabled) return
    function offline() {
      clearTimeout(timer.current)
      active.current?.abort()
      active.current = null
      disconnected.current = true
      setError(true)
      setLoading(false)
    }
    function schedule() {
      if (!navigator.onLine) return offline()
      clearTimeout(timer.current)
      if (document.hidden || active.current) return
      const next = disconnected.current ? throttledUntil.current : due.current
      const delay = next - Date.now()
      if (delay <= 0) refresh()
      else timer.current = setTimeout(refresh, delay)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('offline', offline)
    window.addEventListener('online', schedule)
    return () => {
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', schedule)
      clearTimeout(timer.current)
      active.current?.abort()
      active.current = null
    }
  }, [refresh, enabled])
  useEffect(() => {
    if (!data?.accessUntil) return
    let timer
    const expire = () => {
      const left = data.accessUntil - Date.now()
      if (left > 0) {
        timer = setTimeout(expire, Math.min(left, 86_400_000))
        return
      }
      setData(null)
      setError(true)
      if (url === '/api/market') {
        cachedOverview()
        due.current = 0
        refresh()
      }
    }
    expire()
    return () => clearTimeout(timer)
  }, [data, url, refresh])
  return { data, loading, error, refresh, verified: !error && expires > Date.now() }
}
