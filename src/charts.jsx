import { memo, useState } from 'preact/compat'
import { compact, pct, rate, usd } from './analytics.js'
import { splitReserves } from './pulse.js'
import { ReserveControl } from './Pulse.jsx'

export const Spark = memo(function Spark({ line }) {
  const min = Math.min(...line),
    max = Math.max(...line),
    span = max - min || 1
  const points = line
    .map(
      (n, i) =>
        `${((i * 105) / (line.length - 1)).toFixed(1)},${(29 - ((n - min) * 26) / span).toFixed(1)}`,
    )
    .join(' ')
  return (
    <svg className="spark" viewBox="0 0 105 32" role="img"
      aria-label={`Return range: low ${pct(min)}, high ${pct(max)}`} key={points}>
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
})

export function Breadth(stats) {
  const [choice, setChoice] = useState('$1M')
  const { all } = stats
  const split = splitReserves(stats, choice)
  const display = split && compact(split.threshold)
  const wins = all.wins / all.total
  const share = rate(all)
  return (
    <>
      <div className="participation">
        <div className="ring" role="img" aria-label={`${share} beat SOL`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="45" stroke="var(--muted)" opacity=".5" strokeWidth="3"
              pathLength="100" strokeDasharray=".42 1.58" />
            <circle cx="60" cy="60" r="54" stroke="var(--red)" />
            <circle
              cx="60"
              cy="60"
              r="54"
              stroke="var(--green)"
              pathLength="100"
              strokeDasharray="100 100"
              strokeDashoffset={100 - wins * 100}
            />
          </svg>
          <strong className="reading" key={share}>{share}</strong>
        </div>
        <div className="split">
          <span>
            <i className="green" />
            Beat SOL <b className="reading" key={all.wins}>{all.wins}</b>
          </span>
          <span>
            <i className="red" />
            At or below <b className="reading" key={all.total - all.wins}>{all.total - all.wins}</b>
          </span>
        </div>
      </div>
      <div className="breakdown">
        <div className="between">
          <ReserveControl choice={choice} change={setChoice} />
          <span>Beat SOL</span>
        </div>
        {split ? [
          [split.large, `≥ ${display}`],
          [split.small, `< ${display}`],
        ].map(([group, name]) => (
          <div key={name} className="cohort">
            <span title={usd(split.threshold)}>{name}</span>
            <div className="bar" aria-hidden="true">
              <div style={{ width: group.total ? `${100 * group.wins / group.total}%` : 0 }} />
            </div>
            <span className="reading" key={`${group.wins}/${group.total}`}>
              {group.wins}/{group.total}
            </span>
            <b className="reading" key={rate(group)}>{rate(group)}</b>
          </div>
        )) : <p>No observed reserves for this split.</p>}
        {choice !== '$1M' && <small>Exploratory split only. {choice.startsWith('P') && 'Nearest rank; ties included above. '}Reports and regime use $1M.</small>}
      </div>
    </>
  )
}
