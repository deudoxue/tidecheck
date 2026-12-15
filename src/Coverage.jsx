import { stamp } from './analytics.js'

function quoteWindow(rows) {
  let first = Infinity, last = -Infinity
  for (const row of rows) {
    const time = Date.parse(row.updated)
    if (time < first) first = time
    if (time > last) last = time
  }
  if (first === Infinity) return 'Not reported'
  return stamp(first) === stamp(last) ? stamp(first) : `${stamp(first)} – ${stamp(last)}`
}

export default function Coverage({ data, result, period, cached, openGuide }) {
  const { stats, selected, reserves, scan } = result
  const total = stats.all.total
  const rows = [
    ['Server retrieval', `${stamp(data.fetched)}${cached ? ' · cached' : ''}`],
    ['Global price updates · tokens', quoteWindow(stats.rows)],
    ['SOL quote', stamp(data.sol.updated)],
    [`${period} return basis`, stats.approximate ? 'Latest quoted changes' : `Daily close · ${stamp(data.sol.dailyEnd)}`],
    ['Complete returns · selection', `${total}/${selected}`],
    ['Global prices · tracked list', `${data.tokens.length}/${data.size}`],
    ['Complete hourly paths · selection', `${stats.rows.filter(t => !t.missingSpark).length}/${total}`],
    ['Solana reserves · eligible tokens', `${reserves}/${total}`],
    ['24h DEX volume · eligible tokens', `${stats.rows.filter((t) => t.volume != null).length}/${total}`],
  ]
  if (scan) rows.push(['Raydium · matched observations', `${scan.rows.length}/${scan.total}${scan.window ? ` · ${scan.window}` : ''}`])
  return (
    <div className="method coverage-data">
      <h3>{data.pro ? 'Analyst data' : 'Public data'} · {period}</h3>
      <p>Global USD prices determine returns. Solana DEX candles and top-pool quotes are separate observations. Retrieval time is not the time of the last trade.</p>
      <dl>{rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      <p>Coverage counts the chosen sector and basket, not the search results. Missing price histories are excluded, not filled. Unknown reserves enter neither cohort. Zero and missing reserves carry no weight in a reserve-weighted basket.</p>
      <p>Prices refresh every five minutes. Quotes over 30 minutes old at collection are excluded. A missing sparkline does not invalidate a quoted return. The chart labels any smaller group with complete paths. Daily closes use UTC midnight. Raydium TVL covers both sides of a pool, not net flows.</p>
      {!data.pro && <p>Historical closes, pool discovery, candles, traders and live quotes require Analyst access on the server. No browser key is needed.</p>}
      <button className="secondary" onClick={() => openGuide('breadth')}>Explore historical examples</button>
    </div>
  )
}
