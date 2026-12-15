import { pct } from './analytics.js'

const day = 24
const growth = (prices, end) => prices[end] / prices[end - day]

function median(values) {
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2
}

// Keep signs and precision consistent between the rotation panel and the report.
export const points = (value) => (Math.abs(value) < 0.005 ? '0.00' : pct(value).slice(0, -1))

function rotationText(rows, sector) {
  if (!rows.length) return 'No sectors to compare.'
  const extremes = rows.filter((row, i) => !i || i === rows.length - 1 || row.sector === sector)
  const details = extremes.map(({ sector, count, prior, latest, shift }) =>
    `${sector} (${count} ${count === 1 ? 'token' : 'tokens'}) ${points(prior)} → ${points(latest)} pp (${points(shift)} pp shift)`,
  )
  const metric = rows.length === 1 && rows[0].count === 1 ? 'Return' : 'Median sector return'
  return `${metric} vs SOL, prior 24h → latest 24h: ${details.join('; ')}.`
}

export function trends(tokens, sol, sector) {
  if (!sol.prices) return {
    wins: [], total: 0, change: null, rotation: [],
    breadthSummary: 'No hourly SOL history; quoted returns are still available.',
    rotationSummary: 'No hourly SOL benchmark to compare sectors.',
  }
  tokens = tokens.filter(t => t.prices)
  // Use only aligned hourly samples, including at the latest endpoint. Quoted
  // returns have no equivalent for the previous 24h in CoinGecko's sparkline.
  const end = sol.prices.length - 1
  const selected = sector === 'All sectors' ? tokens : tokens.filter((t) => t.sector === sector)
  const total = selected.length
  const wins = []
  for (let i = day; i <= end; i++) {
    const benchmark = growth(sol.prices, i)
    let count = 0
    for (const token of selected) {
      if (growth(token.prices, i) > benchmark) count++
    }
    wins.push(count)
  }
  const latest = wins.at(-1)
  const prior = wins.at(-1 - day)
  const change = total ? ((latest - prior) * 100) / total : null
  const breadthSummary = total
    ? `Rolling 24h breadth: ${latest} of ${total} ${total === 1 ? 'token' : 'tokens'} beat SOL (${((latest * 100) / total).toFixed(1)}%) versus ${((prior * 100) / total).toFixed(1)}% 24h earlier (${points(change)} pp).`
    : 'No tokens in this selection.'

  const groups = new Map()
  const priorSol = growth(sol.prices, end - day)
  const latestSol = growth(sol.prices, end)
  for (const token of tokens) {
    if (!groups.has(token.sector)) groups.set(token.sector, { prior: [], latest: [] })
    const group = groups.get(token.sector)
    group.prior.push((growth(token.prices, end - day) - priorSol) * 100)
    group.latest.push((growth(token.prices, end) - latestSol) * 100)
  }
  const rotation = Array.from(groups, ([sector, group]) => {
    const prior = median(group.prior)
    const latest = median(group.latest)
    return { sector, count: group.latest.length, prior, latest, shift: latest - prior }
  })
  rotation.sort((a, b) => b.shift - a.shift || a.sector.localeCompare(b.sector))
  return { wins, total, change, rotation, breadthSummary, rotationSummary: rotationText(rotation, sector) }
}
