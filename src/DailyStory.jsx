import { pct, stamp } from './analytics.js'
import { qualityLabel } from './quality.js'
import { Skeleton } from './Skeleton.jsx'

export default function DailyStory({ result, fetched, scanning, open, report }) {
  const { regime, headline, quality, stats, scan, summary, selected, reserves } = result
  const { rows, influence } = stats
  const reversal = result.insights.find((item) => item.reversal)
  const tokenId = reversal?.tokenId ?? (influence?.impact >= 0.005 ? influence.id : null)
  const key = tokenId && rows.find((row) => row.id === tokenId)
  return (
    <article className="daily-story">
      <small>{result.title} · Fetched {stamp(fetched)}</small>
      <h3>{headline}</h3>
      <section>
        <h4>1. {regime.title} <small>{quality}</small></h4>
        <p>{regime.body}</p>
        <p>Beating SOL ({pct(stats.benchmark.at(-1))}) is a relative result. The regime counts rises and falls in USD.</p>
      </section>
      <section>
        <h4>2. Does one token change the story? <small>{reversal ? quality : qualityLabel(reserves, selected)}</small></h4>
        <p>{summary}</p>
        {key && <button onClick={() => open(key.id)}>Inspect {key.symbol} and its pool</button>}
      </section>
      <section>
        <h4>3. Cross-check liquidity {scan && !scanning && <small>{qualityLabel(scan.rows.length, selected)}</small>}</h4>
        {scanning || !scan ? <Skeleton compact>Matching UTC observations…</Skeleton> : <p>{scan.summary}</p>}
        <p>Pool values are from <a href="https://raydium.io" target="_blank" rel="noreferrer">Raydium</a>. The calendar day is separate from the rolling 24-hour return.</p>
      </section>
      <button className="primary" onClick={report}>Draft a daily recap</button>
    </article>
  )
}
