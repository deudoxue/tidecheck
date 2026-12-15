import { day } from '../lib/calendar.js'
import { pct, stamp } from './analytics.js'
import { parseView } from './research.js'
import { points } from './trends.js'

export const reportKey = 'tide:reports:v1'
export const reportLimit = 20

// Compare adjacent 24h intervals from the same source, not a quoted return
// against an older sparkline. Use identical members and weights on both days.
export function yesterday(study, sol) {
  const { rows, useReserves, approximate } = study.stats
  const step = approximate ? 24 : 1
  function pair(token) {
    const prices = approximate ? token.prices : token.daily
    if (!prices || (approximate ? token.missingSpark : token.dailyEnd !== sol.dailyEnd)) return null
    const start = prices.at(-1 - 2 * step), middle = prices.at(-1 - step), end = prices.at(-1)
    if (!(start > 0 && middle > 0 && end > 0)) return null
    return [(middle / start - 1) * 100, (end / middle - 1) * 100]
  }
  const benchmark = pair(sol)
  const wins = [0, 0], basket = [0, 0]
  let count = 0, weight = 0
  if (benchmark) {
    for (const token of rows) {
      const returns = pair(token)
      if (!returns) continue
      const share = useReserves ? token.reserve ?? 0 : 1
      count++
      weight += share
      for (let i = 0; i < 2; i++) {
        if (returns[i] > benchmark[i]) wins[i]++
        basket[i] += returns[i] * share
      }
    }
  }
  if (!count) return ['Two adjacent 24h windows are unavailable. SOL and at least one token need matching price history.']
  const basis = approximate ? 'Approximate hourly samples, not quotes' : `UTC closes to ${stamp(sol.dailyEnd)}`
  const facts = [
    `${basis}. Matched ${count}/${study.selected} selected tokens.`,
    `Beat SOL: ${wins[0]}/${count} → ${wins[1]}/${count} (${points((wins[1] - wins[0]) * 100 / count)} pp).`,
    `SOL: ${pct(benchmark[0])} → ${pct(benchmark[1])}.`,
  ]
  if (weight) {
    const prior = basket[0] / weight, latest = basket[1] / weight
    facts.push(`${useReserves ? 'Current reserve' : 'Equal'} weight: ${pct(prior)} → ${pct(latest)} (${points(latest - prior)} pp).`)
    const relative = (latest - benchmark[1]) - (prior - benchmark[0])
    const shift = Math.abs(relative) < 0.005 ? 'was flat to two decimals' : relative > 0 ? 'improved' : 'weakened'
    const breadth = wins[1] === wins[0] ? 'held steady' : wins[1] > wins[0] ? 'rose' : 'fell'
    facts.push(`Breadth ${breadth}. The basket’s return relative to SOL ${shift} (${points(relative)} pp).`)
  } else facts.push('No positive reserve weights among matched tokens. Basket comparison unavailable.')
  return facts
}

export function reading({ link, study }, data) {
  const { period, sector, basket, weight } = parseView(link)
  const { stats, selected } = study
  return {
    selection: JSON.stringify([period, sector, weight, basket?.sort() ?? null]),
    members: stats.rows.map((row) => stats.useReserves && !(row.reserve > 0) ? `${row.id}:unweighted` : row.id).sort().join(','),
    fetched: data.fetched,
    asOf: stats.approximate ? data.fetched : stats.times.at(-1),
    daily: !stats.approximate,
    weighted: stats.useReserves,
    selected,
    total: stats.all.total,
    wins: stats.all.wins,
    basket: stats.line.at(-1),
    sol: stats.benchmark.at(-1),
  }
}

export function compareReadings(saved, latest) {
  if (saved.selection !== latest.selection)
    return { note: 'Switch to the saved period, sector, basket and weighting to compare the same selection.' }
  const changed = saved.members !== latest.members || saved.selected !== latest.selected || saved.weighted !== latest.weighted
  const note = changed ? 'Return coverage or effective weighting changed. Differences are not comparable.'
    : saved.asOf === latest.asOf ? 'Same observation time. Figures can change with revisions or current reserve weights.'
    : saved.asOf > latest.asOf ? 'The current observation predates this saved one.'
    : saved.weighted ? 'Each basket uses reserve weights at its own retrieval time.' : 'Both baskets use equal weights.'
  const breadth = (entry) => 100 * entry.wins / entry.total
  function row(name, before, now, format = pct) {
    return [name, format(before), format(now), changed ? '—' : `${points(now - before)} pp`]
  }
  return { note, rows: [
    ['Weighting', saved.weighted ? 'Reserves' : 'Equal', latest.weighted ? 'Reserves' : 'Equal', '—'],
    ['Return coverage', `${saved.total}/${saved.selected}`, `${latest.total}/${latest.selected}`, '—'],
    row('Beat SOL', breadth(saved), breadth(latest), (value) => `${value.toFixed(2)}%`),
    row('Basket', saved.basket, latest.basket),
    row('SOL', saved.sol, latest.sol),
    row('Gap vs SOL', saved.basket - saved.sol, latest.basket - latest.sol, (value) => `${points(value)} pp`),
  ] }
}

export function saveReading(edition, data, saved = Date.now()) {
  const { format, preview, text } = edition
  return { ...reading(edition, data), saved, format, title: preview.title, headline: preview.headline, text }
}

const timestamp = (value) => Number.isSafeInteger(value) && value > 0 && value <= day * 1e8

export function readReports(storage) {
  const records = JSON.parse(storage.getItem(reportKey) ?? '[]')
  if (!Array.isArray(records)) return []
  return records.filter((entry) => entry && [entry.saved, entry.fetched, entry.asOf].every(timestamp) &&
    [entry.selection, entry.members, entry.title, entry.format, entry.headline, entry.text].every((value) => typeof value === 'string') &&
    [entry.wins, entry.total, entry.selected].every(Number.isSafeInteger) && entry.total > 0 && entry.wins >= 0 &&
    entry.wins <= entry.total && entry.total <= entry.selected && Number.isFinite(entry.basket) && Number.isFinite(entry.sol) &&
    typeof entry.weighted === 'boolean' && typeof entry.daily === 'boolean').slice(0, reportLimit)
}

export function writeReports(storage, reports) {
  if (!reports.length) storage.removeItem(reportKey)
  else storage.setItem(reportKey, JSON.stringify(reports))
}
