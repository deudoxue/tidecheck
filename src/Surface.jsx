import { Suspense } from 'preact/compat'
import { useErrorBoundary } from 'preact/hooks'
import { Skeleton } from './Skeleton.jsx'

const metrics = {}
const enabled = !!document.querySelector('meta[name="tidecheck-metrics"]') && navigator.doNotTrack !== '1' && !navigator.globalPrivacyControl
function count(key) {
  if (enabled) metrics[key] = (metrics[key] ?? 0) + 1
}
if (enabled) {
  window.addEventListener('error', () => count('runtime'))
  window.addEventListener('unhandledrejection', () => count('runtime'))
  let start = -Infinity, previous = -Infinity, shift = 0
  for (const type of ['paint', 'largest-contentful-paint', 'layout-shift']) {
    if (!window.PerformanceObserver?.supportedEntryTypes?.includes(type)) continue
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') metrics.fcp = Math.round(entry.startTime)
        if (type === 'largest-contentful-paint') metrics.lcp = Math.round(entry.startTime)
        if (type !== 'layout-shift' || entry.hadRecentInput) continue
        if (entry.startTime - previous >= 1000 || entry.startTime - start >= 5000) {
          shift = 0
          start = entry.startTime
        }
        previous = entry.startTime
        shift += entry.value
        metrics.cls = Math.max(metrics.cls ?? 0, Math.round(shift * 1000))
      }
    }).observe({ type, buffered: true })
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !Object.keys(metrics).length) return
    navigator.sendBeacon?.('/api/vitals', JSON.stringify(metrics))
    for (const key of Object.keys(metrics)) delete metrics[key]
  })
}

export function Surface({ children, name, compact = false, quiet = false }) {
  const [error, retry] = useErrorBoundary(() => count('render'))
  if (error) return (
    <div className="surface-error" role="alert">
      {name} unavailable. <button onClick={retry}>Retry</button>
      <button onClick={() => location.reload()}>Reload page</button>
    </div>
  )
  return <Suspense fallback={quiet ? null : <Skeleton compact={compact}>Loading {name}…</Skeleton>}>{children}</Suspense>
}
