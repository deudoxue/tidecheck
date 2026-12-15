import { useMemo, useState } from 'preact/compat'
import { longWindow } from '../lib/calendar.js'
import { compact, stamp } from './analytics.js'
import { pp } from './intelligence.js'
import { validation } from './validation.js'
import './validation.css'

const date = time => stamp(time).slice(0, 10)
const edge = n => n == null ? '—' : pp(n)

function StudyTable({ title, columns, children }) {
  return (
    <div className="scroll" tabIndex="0" role="region" aria-label={title}>
      <table aria-label={title}>
        <thead><tr>{columns.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Outcomes({ groups, proxy = false }) {
  const [low, high] = groups
  const unit = proxy ? '%' : ''
  return (
    <>
      <StudyTable title={`${proxy ? 'Price concentration' : 'Fragility'} · next week vs SOL`}
        columns={[proxy ? 'Leader share' : 'Index', 'Pairs / signals', 'Mean vs SOL', 'Sample SD', 'Beat SOL']}>
        {groups.map(({ n, signals, mean, sd, wins }, i) => (
          <tr key={i}>
            <th scope="row">{i ? 'High ≥50' : 'Low <50'}{unit}</th>
            <td>{n}/{signals}</td><td>{edge(mean)}</td>
            <td>{sd == null ? '—' : `${sd.toFixed(2)} pp`}</td><td>{n ? `${wins}/${n}` : '—'}</td>
          </tr>
        ))}
      </StudyTable>
      <p>{low.n && high.n ? <strong>High minus low: {pp(high.mean - low.mean)}. </strong> : 'Both groups need paired returns for a comparison. '}
        {Math.min(low.n, high.n) < 5 && 'Limited sample: fewer than five pairs in at least one group.'}</p>
    </>
  )
}

function ArchiveReview({ history }) {
  const [choice, setChoice] = useState(null)
  const index = history.findIndex(p => p.fetched === choice)
  const pos = index < 0 ? history.length - 1 : index
  const point = history[pos]
  const previous = history[pos - 1]
  const old = new Map(previous?.members.map(t => [t.id, t]))
  const members = new Map(point.members.map(t => [t.id, t]))
  const ids = new Set([...members.keys(), ...old.keys()])
  return (
    <details>
      <summary>Review dated reserves & membership</summary>
      <label>Archive snapshot{' '}
        <select value={point.fetched} onChange={e => setChoice(Number(e.currentTarget.value))}>
          {history.map(p => <option key={p.fetched} value={p.fetched}>{stamp(p.fetched)} · {p.score ?? 'No score'}</option>)}
        </select>
      </label>
      <p aria-live="polite">{point.count}/{point.members.length} observed members with returns · {point.reserves} also with reserve readings.{' '}
        {point.score == null ? point.reason : `Score ${point.score}/100. ${point.edge == null ? 'No matched outcome.' : `${pp(point.edge)} vs SOL through ${stamp(point.exit)}.`}`}</p>
      {previous && <p>Compared with {stamp(previous.fetched)}. A missing member may reflect a data gap, not a delisting.</p>}
      {ids.size > 0 && <StudyTable title="Archived basket membership and reserves" columns={['Token', 'Observed', 'Reserve', 'Previous reserve']}>
        {Array.from(ids, id => {
          const now = members.get(id), before = old.get(id)
          return <tr key={id}>
            <th scope="row">{(now ?? before).symbol}</th>
            <td>{!previous ? 'First sample' : !now ? 'Missing' : !before ? 'New' : 'Both'}</td>
            <td>{compact(now?.reserve)}</td><td>{compact(before?.reserve)}</td>
          </tr>
        })}
      </StudyTable>}
    </details>
  )
}

export default function Validation({ result, view, data, observations = [], loading, error, retry }) {
  const { period, weight, sector, basket } = view
  const study = useMemo(() => validation(result, view, data, observations ?? []),
    [result.fragility, result.universe, period, weight, sector, basket, data, observations])
  const { history, n, percentile, bins, median, groups, sensitivity, prices } = study
  return (
    <section className="validation">
      <h3>Fragility validation</h3>
      {loading && <p role="status">Loading reserve history…</p>}
      {error && <p role="alert">Reserve history unavailable. <button onClick={retry}>Retry reserve history</button></p>}
      {history.length ? <p>{date(history[0].fetched)}{history.length > 1 && ` – ${date(history.at(-1).fetched)}`} UTC · {history.length} archived {history.length === 1 ? 'snapshot' : 'snapshots'} · {weight.toLowerCase()}.</p>
        : !loading && !error && <p>No archived reserve snapshots for this selection yet.</p>}
      {n ? <>
        <p><strong>{n} prior rally scores · median {median}/100.</strong>{' '}
          {percentile == null ? 'No current score to rank.' : `Current ${result.fragility.score}/100 · percentile rank ${percentile.toFixed(1)}% (share at or below).`}
          {n < 5 && ' Limited history.'}</p>
        <div className="validation-bins" aria-label="Prior score distribution" role="group">
          {bins.map((count, i) => <div key={i}>
            <span>{i * 20}–{i === 4 ? 100 : i * 20 + 19}</span>
            <i aria-hidden="true" style={{ width: `${100 * count / n}%` }} />
            <strong>{count}</strong>
          </div>)}
        </div>
        <Outcomes groups={groups} />
      </> : history.length > 0 && <p>No eligible score before the current UTC date. No historical percentile or comparison yet.</p>}
      {history.length > 0 && <>
        <p>{period} · {longWindow(period) ? 'Complete daily prices through the snapshot’s UTC midnight' : 'Archived quoted returns'}.
          {' '}Each snapshot uses its own members and reserves, never today’s weights. The index requires a +0.5% rally, three returns per reserve cohort and five positive reserve readings. Missing returns are excluded; unknown reserves carry no reserve weight. Only dates before {date(data.fetched)} UTC enter the distribution.</p>
        <ArchiveReview history={history} />
      </>}
      {sensitivity.length > 0 && <details>
        <summary>Factor weight sensitivity</summary>
        <p>Double one weight to 33.3% and split the rest equally instead of 20% each. Switches count prior scores crossing 50. Baseline now: {result.fragility.score ?? 'not scored'}.</p>
        <StudyTable title="Reweighted fragility scores" columns={['Double weight', 'Now', 'Switches']}>
          {sensitivity.map(row => <tr key={row.label}>
            <th scope="row">{row.label}</th><td>{row.score ?? '—'}</td><td>{n ? `${row.switches}/${n}` : '—'}</td>
          </tr>)}
        </StudyTable>
      </details>}
      <h3>Price-only check · not the index</h3>
      {prices ? <>
        <p>{date(prices.start)} – {date(prices.end)} UTC · <strong>{prices.rallies} rallies in {prices.windows} eligible {period} windows.</strong>{' '}
          The leader’s share of gross gains measures concentration in equal-weight rallies of at least +0.5%. No reserves. Uses today’s selection with at least five complete daily histories per window, so survivors may be overrepresented.</p>
        {prices.rallies > 0 && <Outcomes groups={prices.groups} proxy />}
      </> : <p>Daily UTC prices are unavailable. No price-only comparison.</p>}
      {(n > 0 || prices?.rallies > 0) && <p>Pairs compare the next seven days with SOL in percentage points, holding starting weights. Archive quotes use the snapshot seven UTC dates later, so hours vary; the price-only check uses UTC closes. Missing exits exclude the entire pair. SD measures observed spread, not forecast confidence. Overlapping windows are not independent; thresholds are descriptive.</p>}
    </section>
  )
}
