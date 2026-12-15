import { useMemo, useState } from 'preact/compat'
import { pct } from './analytics.js'
import { pp, regimeRules, regimeTitles } from './intelligence.js'
import { regimeStudy } from './regime.js'

const date = (point) => new Date(point.time).toISOString().slice(0, 10)
const percent = (n) => `${n.toFixed(1)}%`
const ruleNames = {
  move: 'Basket move (±)',
  participation: 'Participation ≥',
  concentration: 'Top gain share <',
}
const threshold = (rules, key) => `${key === 'move' ? rules[key] : Math.round(100 * rules[key])}%`

function Timeline({ timeline, selected }) {
  const [index, setIndex] = useState(timeline.length - 1)
  const point = timeline[index]
  const previous = timeline.findLastIndex((p, i) => i < index && p.from)
  const next = timeline.findIndex((p, i) => i > index && p.from)
  const name = regimeTitles[point.label] ?? (point.benchmark == null ? 'SOL gap' : 'Insufficient sample')
  const strip = useMemo(() => timeline.map((p) => <i key={p.time} className={p.label || 'gap'} />), [timeline])
  return (
    <div className="regime-timeline">
      <div className="between">
        <small>{date(timeline[0])}</small>
        <small>Explore daily closes · UTC</small>
        <small>{date(timeline.at(-1))}</small>
      </div>
      <div className="regime-track">
        <div aria-hidden="true">{strip}</div>
        <input
          type="range"
          aria-label="Historical regime by UTC close"
          aria-valuetext={`${date(point)} · ${name}`}
          aria-describedby="regime-day-detail"
          min="0"
          max={timeline.length - 1}
          value={index}
          onInput={(e) => setIndex(Number(e.currentTarget.value))}
        />
      </div>
      <div className="between">
        <h3 aria-live="polite" aria-atomic="true">{date(point)} · {name}</h3>
        <div className="regime-jump">
          <button disabled={previous < 0} onClick={() => setIndex(previous)}>← Previous switch</button>
          <button disabled={next < 0} onClick={() => setIndex(next)}>Next switch →</button>
        </div>
      </div>
      <p id="regime-day-detail">
        {point.label ? (
          <>
            {point.from ? `From ${regimeTitles[point.from]}. ` : `Observed day ${point.run}. `}
            Basket {pct(point.basket)} vs SOL {pct(point.benchmark)} · {point.count}/{selected} matched ·{' '}
            {point.up} rose, {point.down} fell · {point.wins} beat SOL ({percent(100 * point.wins / point.count)}).
            {point.up > 0 && ` Top share of gains: ${percent(100 * point.leaderShare)}.`}
            {point.from && (point.pair
              ? ` Breadth before → after: ${percent(point.pair.before)} → ${percent(point.pair.after)} (same ${point.pair.count} tokens).`
              : ' No complete before/after pair.')}
          </>
        ) : point.benchmark == null ? (
          'Missing SOL close in this window. No matched return.'
        ) : (
          `${point.count}/${selected} matched. At least 5 complete token histories are required.`
        )}
      </p>
    </div>
  )
}

function Sensitivity({ sensitivity, classified }) {
  return (
    <details className="regime-variants">
      <summary>Threshold sensitivity · how often would labels change?</summary>
      <p>
        Change one cutoff at a time. Counts show days with a different label out of {classified} classified days.
        Broad rallies require both participation and a top contributor below the gain cap.
        Broad declines require the same participation threshold on the downside. Other declines and smaller moves are mixed.
      </p>
      <div className="scroll" tabIndex="0" role="region" aria-label="Threshold sensitivity">
        <table>
          <thead><tr><th>Rule</th><th>Default</th><th>Lower · days changed</th><th>Higher · days changed</th></tr></thead>
          <tbody>
            {sensitivity.map(({ key, low, high, lowerChanges, higherChanges }) => (
              <tr key={key}>
                <th scope="row">{ruleNames[key]}</th>
                <td>{threshold(regimeRules, key)}</td>
                <td>{threshold(low, key)} · {lowerChanges} ({percent(100 * lowerChanges / classified)})</td>
                <td>{threshold(high, key)} · {higherChanges} ({percent(100 * higherChanges / classified)})</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

export default function RegimeHistory({ universe, sol, period, selected }) {
  const study = useMemo(() => regimeStudy(universe, sol, period), [universe, sol, period])
  const { timeline, classified, frequency, switches, paired, before, after } = study
  if (!timeline.length) return <p>Not enough UTC closes for a full {period} window.</p>
  return (
    <section className="regime-history">
      <p>
        Rolling {period} · equal weights only · {classified}/{timeline.length} UTC closes classified.
        {' '}Each day needs SOL and at least 5 tokens with uninterrupted prices throughout the window.
        {classified < timeline.length && ` ${timeline.length - classified} gaps (striped) break runs and switches.`}
      </p>
      <Timeline key={`${period}:${timeline.length}`} timeline={timeline} selected={selected} />
      {classified ? (
        <>
          <div className="scroll" tabIndex="0" role="region" aria-label="Regime frequencies and observed duration">
            <table>
              <thead><tr><th>Regime</th><th>Days</th><th>Frequency</th><th>Runs</th><th>Mean days</th><th>Longest</th></tr></thead>
              <tbody>
                {Object.entries(frequency).map(([label, { days, runs, longest }]) => (
                  <tr key={label}>
                    <th scope="row"><i aria-hidden="true" className={label} />{regimeTitles[label]}</th>
                    <td>{days}</td>
                    <td>{percent(100 * days / classified)}</td>
                    <td>{runs}</td>
                    <td>{runs ? (days / runs).toFixed(1) : '—'}</td>
                    <td>{longest || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Frequency excludes gaps. Runs count consecutive labeled days, including partial runs at gaps and history edges.</p>
          <h3>
            Breadth around switches · {paired}/{switches} paired
            {paired > 0 && paired < 5 && ' · Limited sample'}
          </h3>
          <p>
            {paired ? (
              <strong>Mean before {percent(before)} → after {percent(after)} ({pp(after - before)}). </strong>
            ) : switches ? 'No matched follow-up yet. ' : 'No changes between consecutive classified days. '}
            Breadth is the share beating SOL over {period}. Compare the close one day before a switch with
            one day after, using the same 5 or more tokens across all three windows. Each completed pair
            counts once. Later prices never determine a label.
          </p>
          <Sensitivity sensitivity={study.sensitivity} classified={classified} />
        </>
      ) : (
        <p>No classifiable windows. Frequency, run length, switch breadth and sensitivity are unavailable.</p>
      )}
      <p>
        Today’s selection can introduce survivorship bias. Coverage can change daily, and multi-day windows
        overlap. Historical reserves are unavailable, so the defensive rotation proxy is not tested.
        Descriptive only, not a forecast.
      </p>
    </section>
  )
}
