import { pct } from './analytics.js'

const hour = 3_600_000
const day = 24 * hour

function compare(tokens, pools, end, exact) {
  const rows = []
  for (const token of tokens) {
    const pool = pools[token.mint]
    if (!pool) continue
    const before = pool.line.find((point) => point.time === (end - day) / 1000)?.liquidity
    const after = pool.line.find((point) => point.time === end / 1000)?.liquidity
    const prices = exact ? token.daily : token.prices
    if (!prices) continue
    // Never combine UTC closes and approximated sparkline times in one scan.
    const elapsed = (exact ? token.dailyEnd : Date.parse(token.updated)) - end
    if (!Number.isFinite(elapsed) || elapsed < 0) continue
    const index = prices.length - 1 - (exact ? elapsed / day : Math.round(elapsed / hour))
    const open = prices[index - (exact ? 1 : 24)]
    const close = prices[index]
    if (!(before > 0 && after > 0 && open > 0 && close > 0)) continue
    const price = ((close - open) / open) * 100
    const tvl = ((after - before) / before) * 100
    if (!Number.isFinite(price) || !Number.isFinite(tvl)) continue
    const direction = price > 0 && tvl < 0 ? 1 : price < 0 && tvl > 0 ? -1 : 0
    rows.push({ token, pool, open, close, before, after, price, tvl, direction })
  }
  return rows
}

export function liquidityScan(tokens, payload) {
  const total = tokens.length
  const exact = tokens.some(t => Number.isFinite(t.dailyEnd))
  let end = 0
  for (const token of tokens) {
    const updated = exact ? token.dailyEnd : Date.parse(token.updated)
    if (updated > end) end = updated
  }
  end = Math.floor(end / day) * day
  let rows = []
  if (payload?.pools && end) {
    rows = compare(tokens, payload.pools, end, exact)
    // Allow for a publishing delay, but never mix different days in one scan.
    if (!rows.length) {
      end -= day
      rows = compare(tokens, payload.pools, end, exact)
    }
  }
  if (!rows.length) {
    const reason = payload?.pools ? 'No aligned price and pool snapshots' : 'Pool history unavailable'
    return { rows, total, summary: `Raydium TVL (24h UTC): ${reason}. 0/${total} tokens compared.` }
  }

  let up = 0
  let down = 0
  for (const row of rows) {
    if (row.direction > 0) up++
    if (row.direction < 0) down++
  }
  rows.sort((a, b) =>
    Math.abs(b.direction) - Math.abs(a.direction) || Math.abs(b.price - b.tvl) - Math.abs(a.price - a.tvl),
  )
  const window = `24h to ${new Date(end).toISOString().slice(0, 10)} 00:00 UTC`
  const { token, pool, price, tvl } = rows[0]
  const summary = `Liquidity divergence (${window}): ${rows.length}/${total} compared. Price up, TVL down: ${up}; price down, TVL up: ${down}. ${token.symbol} ${exact ? 'UTC close' : 'estimated price'} ${pct(price)} vs. ${token.symbol}/${pool.quote} Raydium TVL ${pct(tvl)}. USD TVL includes both assets, not just net deposits.`
  return { rows, total, up, down, window, summary, exact }
}
