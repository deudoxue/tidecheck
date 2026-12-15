import { longWindow } from '../lib/calendar.js'

// Competition ranks: equal returns share a place, regardless of feed or display order.
function places(rows, value) {
  const sorted = rows.toSorted((a, b) => value(b) - value(a))
  const result = new Map()
  let place
  sorted.forEach((row, i) => {
    if (!i || value(row) !== value(sorted[i - 1])) place = i + 1
    result.set(row.id, place)
  })
  return result
}

// Rank the selected basket, not a page or the survivors of a return filter. Compare
// only common observations, so a missing quote cannot promote any other token.
export function returnRanks(rows, period, previous, fetched, cached) {
  const current = t => t.change
  const ranks = places(rows, current)
  if (cached || !Number.isFinite(previous?.fetched) || !(previous.fetched < fetched)) return { ranks }
  const prior = new Map()
  for (const t of previous.tokens) {
    if (ranks.has(t.id) && Number.isFinite(t[period])) prior.set(t.id, t[period])
  }
  if (prior.size < 2) return { ranks }
  const complete = prior.size === rows.length
  const matched = complete ? rows : rows.filter(t => prior.has(t.id))
  return {
    ranks,
    before: places(matched, t => prior.get(t.id)),
    after: complete ? ranks : places(matched, current),
  }
}

export function priceDirection(before, price, updated, fetched) {
  if (!before || !(fetched > before.fetched) || !(Date.parse(updated) > Date.parse(before.updated)) ||
      !Number.isFinite(price) || !Number.isFinite(before.price)) return 0
  return Math.sign(price - before.price)
}

export function hasTrend(token, period) {
  const { line, missingSpark } = token
  return (longWindow(period) || !missingSpark) && Array.isArray(line) && line.length > 2 && line.every(Number.isFinite)
}
