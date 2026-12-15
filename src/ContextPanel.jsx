import { useMemo } from 'preact/hooks'
import { contextInsights } from './context.js'
import './context.css'

function Movers({ entered, exited }) {
  const names = (
    <p>
      <strong>Started beating SOL:</strong> {entered.join(', ') || 'None'}<br />
      <strong>Stopped beating SOL:</strong> {exited.join(', ') || 'None'}
    </p>
  )
  if (entered.length + exited.length <= 6) return names
  return (
    <details>
      <summary>{entered.length} started beating SOL · {exited.length} stopped</summary>
      {names}
    </details>
  )
}

export default function ContextPanel({ result, sol, period, publicMode, loading, cached, actions }) {
  const findings = useMemo(() => contextInsights(result, sol, period), [result, sol, period])
  return (
    <div className="context-panel">
      {findings.map((finding, index) => {
        const pending = index === 0 && !sol.daily && loading && !publicMode
        const restricted = index === 0 && publicMode
        const populated = !restricted && finding.quality !== 'Unavailable'
        const quality = pending ? 'Retrieving data' : !populated ? 'Unavailable' : cached ? 'Stale data' : finding.quality
        return (
          <article key={finding.title}>
            <h3>{finding.title}</h3>
            <p>{restricted ? 'UTC closes require Analyst access on the server.' : pending ? 'Loading UTC closes…' : finding.body}</p>
            {finding.entered && <Movers entered={finding.entered} exited={finding.exited} />}
            {finding.shifts && <p>{finding.shifts}</p>}
            <small data-warning={quality !== 'Complete coverage' || undefined}>
              <strong>{quality}</strong>{!restricted && finding.detail && ` · ${finding.detail}`}
            </small>
            {populated && actions(finding)}
          </article>
        )
      })}
    </div>
  )
}
