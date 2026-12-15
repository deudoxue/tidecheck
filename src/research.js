import { sectors, universe } from '../lib/universe.js'
import { analyze, brief, compact, pct, rate, stamp } from './analytics.js'
import { trends } from './trends.js'
import { liquidityScan } from './liquidity.js'
import { periods, longWindow } from '../lib/calendar.js'
import { insights, liquidityInsight, marketRegime } from './intelligence.js'
import { selectionQuality } from './quality.js'
import { fragility } from './fragility.js'

export const marketCredit = 'Powered by CoinGecko API https://www.coingecko.com/en/api/'
export const chainCredit = 'On-chain data provided by GeckoTerminal https://www.geckoterminal.com'
export const poolCredit = 'Pool TVL: Raydium https://raydium.io'

const ids = new Set(universe.map((t) => t.id))
const points = (n) => `${pct(n).slice(0, -1)} pp`

// Only link to the analytical selection, never to mutable local storage or untrusted report text.
export function parseView(url) {
  const query = new URL(url).searchParams
  const sector = query.get('sector')
  const basket = query.get('basket')
  return {
    period: periods.includes(query.get('period')) ? query.get('period') : '7D',
    weight: query.get('weight') === 'reserve' ? 'Reserve weight' : 'Equal weight',
    sector: Object.hasOwn(sectors, sector) ? sector : 'All sectors',
    basket: basket == null ? null : [...new Set(basket.split(',').filter((id) => ids.has(id)))],
  }
}

export function permalink(base, { period, weight, sector, basket }) {
  const url = new URL(base)
  url.search = ''
  url.hash = ''
  url.searchParams.set('period', period)
  if (sector !== 'All sectors') url.searchParams.set('sector', sector)
  if (weight === 'Reserve weight') url.searchParams.set('weight', 'reserve')
  if (basket) url.searchParams.set('basket', basket.join(','))
  return url.href
}

function participation({ all, small, large, line, benchmark, rows, totalReserve, useReserves }) {
  const sol = benchmark.at(-1)
  const lead = line.at(-1) - sol
  const majority = all.wins > all.total / 2
  let story = `Breadth was ${rate(all)}. The basket’s gap to SOL was ${points(lead)}.`
  if (lead > 0 && !majority) story += ' The basket won without a majority of tokens outperforming.'
  if (lead < 0 && majority) story += ' Most tokens beat SOL, but the basket still trailed it.'
  if (totalReserve > 0 && rows.length > 1) {
    const alternative = useReserves
      ? rows.reduce((sum, t) => sum + t.change / rows.length, 0)
      : rows.reduce((sum, t) => sum + t.change * ((t.reserve ?? 0) / totalReserve), 0)
    const weight = useReserves ? 'equal weights' : 'current reserve weights'
    story += ` With ${weight}, the basket returned ${pct(alternative)} (${points(alternative - sol)} vs SOL).`
    if (Math.sign(lead) * Math.sign(alternative - sol) === -1)
      story += ' Changing the weights reverses the result against SOL.'
  }
  if (small.total && large.total) {
    const gap = (small.wins / small.total - large.wins / large.total) * 100
    story += ` Breadth below $1M in Solana token reserves (${small.wins}/${small.total}) versus at least $1M (${large.wins}/${large.total}): ${points(gap)}.`
  }
  const missing = all.total - small.total - large.total
  if (missing) story += ` Missing reserve observations: ${missing}.`
  return story
}

function extremes(rows) {
  let best = rows[0],
    worst = rows[0]
  for (const row of rows) {
    if (row.edge > best.edge) best = row
    if (row.edge < worst.edge) worst = row
  }
  const describe = (row) =>
    `${row.symbol} (${pct(row.change)}, ${points(row.edge)} vs SOL, ${row.reserve == null ? 'reserves unknown' : compact(row.reserve) + ' in Solana reserves'})`
  if (best === worst) return `${describe(best)}. No spread in returns.`
  return `Highest: ${describe(best)}. Lowest: ${describe(worst)}. The spread was ${(best.edge - worst.edge).toFixed(2)} percentage points.`
}

export function research(data, view, stale = false) {
  const { basket, period, sector, weight } = view
  const base = basket ? data.tokens.filter((t) => basket.includes(t.id)) : data.tokens
  const selected = sector === 'All sectors' ? base : base.filter((t) => t.sector === sector)
  const tokens = selected.filter((t) => Number.isFinite(t[period]))
  if (!tokens.length || !Number.isFinite(data.sol[period])) return null
  const stats = analyze(tokens, data.sol, period, weight === 'Reserve weight')
  const model = Object.hasOwn(data.sol, 'prices') ? trends(base, data.sol, sector) : null
  const title = `${basket ? 'Custom basket' : 'Solana'} · ${sector} · ${period}`
  const headline = `${stats.all.wins} of ${stats.all.total} beat SOL over ${period.toLowerCase()}`
  const findings = insights(stats, model)
  const regime = marketRegime(stats)
  const expected = sector === 'All sectors'
    ? basket?.length ?? data.size
    : basket
      ? basket.filter((id) => Object.hasOwn(sectors[sector], id)).length
      : Object.keys(sectors[sector]).length
  const summary = findings[0]?.reversal ? findings[0].body : brief(stats)
  const core = {
    title,
    stats,
    model,
    summary,
    headline,
    insights: findings,
    custom: !!basket,
    regime,
    quality: selectionQuality(stats, expected, weight === 'Reserve weight', stale),
    fragility: fragility(stats, expected, stale),
    universe: selected,
    basketSize: basket?.length ?? data.size,
    selected: expected,
    reserves: stats.small.total + stats.large.total,
  }
  if (!model) return core
  const timingNote =
    period === '24H' && model.total && model.wins.at(-1) !== stats.all.wins
      ? ' This uses the last hourly sample, not the newer 24h quotes in the headline.'
      : ''
  const sections = [
    [regime.title, regime.body],
    ...(core.fragility.score == null ? [] : [[core.fragility.title, `${core.fragility.body} ${core.fragility.detail}.`]]),
    ['Participation', participation(stats)],
    ...findings.filter((f) => (f !== findings[0] ? f.gains : !f.reversal)).map((f) => [f.title, f.body]),
    ['Return range', extremes(stats.rows)],
    ['Rolling breadth · hourly samples', model.breadthSummary + timingNote],
    ['Sector rotation · across the basket', model.rotationSummary],
  ]
  const notes = [
    `${tokens.length}/${expected} selected returns · ${core.reserves}/${tokens.length} Solana reserve readings · ${base.length}/${basket ? basket.length : data.size} price histories in the ${basket ? 'custom basket' : 'universe'}.`,
  ]
  if (stats.endpointsOnly) notes.push('Only endpoint returns are shown. Missing hourly paths were not interpolated.')
  if (model.total < tokens.length)
    notes.push(`Hourly breadth covers ${model.total}/${tokens.length} selected returns with matched samples.`)
  if (longWindow(period)) {
    notes.push(
      `Daily observations through ${stamp(data.sol.dailyEnd)}. Returns use UTC closes, not live prices.`,
    )
  }
  if (basket) notes.push(`Basket before sector filtering: ${base.map((t) => t.symbol).join(', ')}.`)
  if (weight === 'Reserve weight' && !stats.useReserves)
    notes.push('Equal weight used because positive reserves were unavailable.')
  notes.push(
    'Prices are global USD quotes. Current token reserves are not historical weights. Hourly sample times are approximate. Pool TVL includes both assets and can move with prices; it does not measure net deposits.',
  )
  return { ...core, sections, notes: notes.join(' ') }
}

// Pool history arrives separately. Keep the market chart and explorer rows intact.
export function withLiquidity(study, payload, loading = false) {
  const scan = liquidityScan(study.stats.rows, payload)
  const summary = loading ? 'Loading Raydium pool history…' : scan.summary
  const flag = liquidityInsight(scan)
  return {
    ...study,
    scan,
    insights: flag ? [flag, ...study.insights] : study.insights,
    sections: [...study.sections, ['Liquidity divergence · Raydium', summary]],
  }
}

export function reportText(result, data, link, short = false) {
  const { title, headline, summary, sections, notes } = result
  const paragraphs = [`Tidecheck | ${title} · ${stamp(data.fetched)}`, `${headline} · ${result.quality}`, summary]
  if (!short) {
    for (const [heading, body] of sections) paragraphs.push(`${heading}\n${body}`)
    paragraphs.push(notes, `Open this selection with live data: ${link}`)
  }
  if (short) paragraphs.push(`${result.regime.title}: ${result.regime.body}`)
  const sources = [marketCredit]
  if (!data.pro) sources.push(chainCredit)
  if (!short) sources.push(poolCredit)
  return [...paragraphs, sources.join('\n')].join('\n\n')
}
