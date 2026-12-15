import { day } from './calendar.js'
import { universe } from './universe.js'

export const minimums = [0, 10_000, 50_000, 100_000, 500_000, 1_000_000, 10_000_000]
export const rankings = {
  h6_trending: 'Trending · 6h',
  h24_volume_usd_desc: 'Volume · 24h',
  reserve_in_usd_desc: 'Most liquid',
  pool_created_at_desc: 'Newest pools',
}
export const maxPage = 10

export function mintFor(id) {
  return universe.find((token) => token.id === id)?.mint
}

function number(value) {
  if (typeof value === 'string' && value.trim()) value = Number(value)
  return Number.isFinite(value) ? value : null
}

export function discover({ data, included }, min) {
  const dexes = new Map(included?.map((dex) => [dex.id, dex.attributes.name]))
  const pools = []
  for (const { attributes: a, relationships: r } of data) {
    const reserve = number(a.reserve_in_usd)
    if (r.network.data.id !== 'solana' || !a.address || reserve == null || reserve < min) continue
    const base = r.base_token.data.id
    const baseMint = base.startsWith('solana_') ? base.slice(7) : null
    const dex = r.dex.data.id
    pools.push({
      address: a.address,
      name: a.name,
      dex: dexes.get(dex) ?? dex,
      token: tracked.get(baseMint),
      created: Date.parse(a.pool_created_at) || null,
      price: number(a.base_token_price_usd),
      move: number(a.price_change_percentage?.h24),
      reserve,
      volume: number(a.volume_usd?.h24),
      buys: number(a.transactions?.h24?.buys),
      sells: number(a.transactions?.h24?.sells),
    })
  }
  return { pools, more: data.length === 20 }
}

// One server-side sample for every screen. Changing a client-side threshold
// must not change the ranking window or trigger another paid request.
export const extendedScreen = { pages: 8, reserve: 50_000, volume: 10_000, ttl: 15 * 60_000 }
const wrappedSol = 'So11111111111111111111111111111111111111112'
const tracked = new Map(universe.map(({ mint, id }) => [mint, id]))

export function solanaAddress(value) {
  return typeof value === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)
}

function poolCreated(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)) return null
  const at = Date.parse(value)
  return at > 0 && new Date(at).toISOString().startsWith(value.slice(0, 19)) ? at : null
}

function candidate(pool, bases, now) {
  const a = pool?.attributes
  const r = pool?.relationships
  const base = r?.base_token?.data?.id
  const token = bases.get(base)
  const mint = token?.address
  if (r?.network?.data?.id !== 'solana' || !solanaAddress(mint) || base !== `solana_${mint}` ||
      !solanaAddress(a?.address) || pool.id !== `solana_${a.address}`) return null
  const created = poolCreated(a.pool_created_at)
  const reserve = number(a.reserve_in_usd)
  const volume = number(a.volume_usd?.h24)
  const price = number(a.base_token_price_usd)
  if (!created || created > now || !(price > 0) || reserve == null || volume == null) return null
  const cap = number(a.market_cap_usd)
  const move = number(a.price_change_percentage?.h24)
  return {
    mint, address: a.address, created, reserve, volume, price, token: tracked.get(mint),
    symbol: typeof token.symbol === 'string' ? token.symbol.trim().slice(0, 32) : '',
    cap: cap > 0 ? cap : null,
    move: move != null && move > -100 ? move : null,
  }
}

export function extendedUniverse(pages, now) {
  const unique = new Map()
  let scanned = 0, invalid = 0, excluded = 0, short = false, gap = false
  for (const page of pages) {
    if (!Array.isArray(page?.data) || page.data.length > 20) throw new Error('Invalid Megafilter page')
    if (short && page.data.length) gap = true
    if (page.data.length < 20) short = true
    scanned += page.data.length
    const bases = new Map()
    for (const item of page.included ?? []) if (item?.type === 'token') bases.set(item.id, item.attributes)
    for (const pool of page.data) {
      const row = candidate(pool, bases, now)
      if (!row) {
        invalid++
        continue
      }
      if (row.mint === wrappedSol || now - row.created < day ||
          row.reserve < extendedScreen.reserve || row.volume < extendedScreen.volume) {
        excluded++
        continue
      }
      // Take all fields from one pool, never sum volume or mix price paths.
      const prev = unique.get(row.mint)
      const useRow = !prev || row.reserve > prev.reserve || (row.reserve === prev.reserve && row.address < prev.address)
      const selected = useRow ? row : prev
      // A mint existed when its oldest observed pool opened. This is a lower
      // bound on token age, not its launch date or the selected pool's age.
      selected.oldestPool = prev ? Math.min(row.created, prev.oldestPool) : row.created
      if (useRow) unique.set(row.mint, row)
    }
  }
  if (!scanned || invalid === scanned) throw new Error('No usable Megafilter coverage')
  const members = [...unique.values()].sort((a, b) => b.volume - a.volume)
  return { members, scanned, invalid, excluded, complete: !gap && !invalid && pages.length === extendedScreen.pages }
}

export function concentration({ data }, mint) {
  if (data?.id !== `solana_${mint}`) return null
  const { holders, last_updated_at } = data.attributes
  if (!holders?.length) return null
  const top = []
  const addresses = new Set()
  let total = 0
  for (const { rank, address, percentage } of holders) {
    const share = number(percentage)
    // Never label an incomplete ranking or an unknown share as a top-N total.
    if (rank !== top.length + 1 || !address || addresses.has(address) || share == null || share < 0 || share > 100) return null
    addresses.add(address)
    total += share
    top.push({ address, share })
  }
  if (total > 100.01) return null
  return { top, total: Math.min(100, total), updated: Date.parse(last_updated_at) || null }
}

export function tradeFlow({ data }, mint, now = Date.now()) {
  const recent = []
  let buys = 0, sells = 0, bought = 0, sold = 0, first = null, last = null
  for (const { attributes: a } of data) {
    // `kind` describes the pool base. The requested token can be on either side.
    const buy = a.to_token_address === mint
    const sell = a.from_token_address === mint
    const volume = number(a.volume_in_usd)
    const at = Date.parse(a.block_timestamp)
    if (buy === sell || a.is_anomalous || !(volume > 0) || !(at > now - day && at <= now)) continue
    if (buy) {
      buys++
      bought += volume
    } else {
      sells++
      sold += volume
    }
    first = first == null ? at : Math.min(first, at)
    last = last == null ? at : Math.max(last, at)
    // Pool legs can arrive out of order and may share a transaction hash.
    if (a.tx_hash && (recent.length < 5 || at > recent[4].at)) {
      const index = recent.findIndex(swap => swap.at < at)
      if (recent.length === 5) recent.pop()
      recent.splice(index < 0 ? recent.length : index, 0, { buy, volume, at, hash: a.tx_hash })
    }
  }
  return { buys, sells, bought, sold, first, last, recent }
}
