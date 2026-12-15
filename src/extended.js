import { day } from '../lib/calendar.js'
import { extendedScreen, solanaAddress } from '../lib/chain.js'

export const defaultScreen = { cap: 'All', age: '1d+', reserve: extendedScreen.reserve, volume: extendedScreen.volume }
export const capRanges = {
  All: 'All', Micro: 'Micro · <$10M', Small: 'Small · $10M–<$100M', Mid: 'Mid · $100M–<$1B',
  Large: 'Large · $1B+', Unknown: 'Unknown',
}
export const ages = { '1d+': 1, '1d to <7d': 1, '7d+': 7, '30d+': 30, '90d+': 90 }

export function tier(cap) {
  if (!(cap > 0)) return 'Unknown'
  return cap < 10e6 ? 'Micro' : cap < 100e6 ? 'Small' : cap < 1e9 ? 'Mid' : 'Large'
}

// Compare quoted rolling changes only. Megafilter does not provide a quote
// timestamp, so the scan time is an alignment check, not an exact end point.
export function extendedBasket(scan, screen, { sol, fetched, cached, verified }) {
  const asOf = Date.parse(sol?.updated)
  const aligned = verified && !cached && Number.isFinite(sol?.['24H']) && sol['24H'] > -100 &&
    asOf <= fetched + 60_000 && fetched - asOf <= extendedScreen.ttl &&
    Math.abs(scan.fetched - asOf) <= extendedScreen.ttl
  const benchmark = aligned ? sol['24H'] : null
  const rows = []
  let quoted = 0, wins = 0, sum = 0, unknown = 0
  for (const row of scan.members) {
    const age = (scan.fetched - row.oldestPool) / day
    if (row.reserve < screen.reserve || row.volume < screen.volume || age < ages[screen.age] ||
        (screen.age === '1d to <7d' && age >= 7) || (screen.cap !== 'All' && tier(row.cap) !== screen.cap)) continue
    rows.push(row)
    if (row.cap == null) unknown++
    if (!Number.isFinite(row.move)) continue
    quoted++
    sum += row.move
    if (aligned && row.move > benchmark) wins++
  }
  const move = quoted ? sum / quoted : null
  const compare = aligned && quoted > 0
  return {
    rows, move, quoted, unknown, benchmark, asOf,
    edge: compare ? move - benchmark : null,
    wins: compare ? wins : null,
    limited: !compare || !scan.complete || quoted < 10 || quoted < .8 * rows.length,
  }
}

// The key versions the fixed server screen, never a user's display filters.
// Only dates and public addresses go to storage; no prices or Analyst metadata.
export const membershipKey = 'tide:extended:v1'
export const retention = 32

function valid(records) {
  return Array.isArray(records) && records.length <= retention && records.every((row, i) =>
    Number.isSafeInteger(row?.at) && row.at > (records[i - 1]?.at ?? 0) && row.at <= 8.64e15 &&
    Array.isArray(row.mints) && row.mints.length <= extendedScreen.pages * 20 &&
    row.mints.every(solanaAddress) && new Set(row.mints).size === row.mints.length)
}

export function observeMembership(records, scan) {
  if (!valid(records)) records = []
  const last = records.at(-1)
  if (!scan.complete || last?.at > scan.fetched) return null
  const save = last?.at !== scan.fetched
  if (save) {
    records = records.slice(1 - retention)
    records.push({ at: scan.fetched, mints: scan.members.map((row) => row.mint) })
  }
  const first = new Map()
  for (const { at, mints } of records) for (const mint of mints) if (!first.has(mint)) first.set(mint, at)
  const now = new Set(records.at(-1).mints)
  const previous = records.at(-2)
  const added = new Set(now)
  const left = []
  if (previous) {
    for (const mint of previous.mints) if (!added.delete(mint)) left.push(mint)
  } else added.clear()
  return { save, records, first, added, left, previous }
}
