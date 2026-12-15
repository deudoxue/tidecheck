import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseView, permalink, reportText, research, withLiquidity } from '../src/research.js'

const url = 'https://example.org/?unrelated=private#ignore'
const price = (id, sector, change, reserve) => ({
  id,
  sector,
  symbol: id.toUpperCase(),
  updated: '2026-12-10T11:00:00Z',
  price: 100 + change,
  prices: Array(168).fill(100),
  '7D': change,
  '24H': change,
  reserve,
})
const data = {
  tokens: [
    price('raydium', 'DeFi', 15, 2e6),
    price('kamino', 'DeFi', -1, 1e5),
    price('bonk', 'Memes', -3, 4e6),
  ],
  sol: price('solana', 'L1', 2),
  size: 3,
  fetched: Date.UTC(2026, 11, 10, 11),
  pro: false,
}

test('a shared view is reproducible in another browser without tracking parameters or local state', () => {
  const selection = {
    period: '24H',
    sector: 'DeFi',
    weight: 'Reserve weight',
    basket: ['raydium', 'bonk'],
  }
  const link = permalink(url, selection)
  assert.doesNotMatch(link, /private|ignore/)
  const shared = parseView(link)
  assert.deepEqual(shared, selection)
  const result = withLiquidity(research(data, shared), null)
  assert.equal(result.stats.all.total, 1)
  assert.equal(result.stats.line.at(-1), 15)
  assert.match(reportText(result, data, link), /RAYDIUM, BONK/)
})

test('an invalid basket is never silently expanded to the entire market', () => {
  const unknown = parseView('https://example.org/?sector=constructor&basket=not-a-token')
  assert.equal(unknown.sector, 'All sectors')
  assert.equal(research(data, unknown), null)
  const deduped = parseView('https://example.org/?basket=bonk,bonk,invalid')
  assert.deepEqual(deduped.basket, ['bonk'])
})

test('report explains when a minority carries the index and preserves attribution with TVL offline', () => {
  const result = withLiquidity(research(data, parseView(url)), null)
  const text = reportText(result, data, url)
  assert.match(text, /1 of 3 beat SOL/)
  assert.match(text, /without a majority/)
  assert.match(text, /spread was 18.00 percentage points/)
  assert.match(text, /Powered by CoinGecko API/)
  assert.match(text, /GeckoTerminal/)
  assert.match(text, /Pool history unavailable/)
  assert.doesNotMatch(text, /NaN|undefined|Infinity/)
  assert.doesNotMatch(reportText(result, { ...data, pro: true }, url), /GeckoTerminal/)
})

test('price gaps stay in the coverage denominator and missing reserves are not zero-liquidity votes', () => {
  const tokens = [price('raydium', 'DeFi', 4, null), price('bonk', 'Memes', 8, 100)]
  const view = { ...parseView(url), sector: 'DeFi', basket: ['raydium', 'kamino', 'bonk'] }
  const result = research({ ...data, tokens }, view)
  assert.match(result.notes, /1\/2 selected returns · 0\/1 Solana reserve readings/)
  const brief = reportText(result, data, url, true)
  assert.match(brief, /Insufficient sample/)
  assert.match(brief, /Powered by CoinGecko API https:\/\/www.coingecko.com\/en\/api\//)
  assert.match(brief, /GeckoTerminal https:/)
  assert.doesNotMatch(brief, /Raydium https:/)
})

test('the report flags a reversal when a thin winner masks a loss in the reserve-weighted basket', () => {
  const tokens = [price('raydium', 'DeFi', 10, 1e5), price('kamino', 'DeFi', -2, 9e5)]
  for (const weight of ['Equal weight', 'Reserve weight']) {
    const view = { ...parseView(url), weight }
    const result = withLiquidity(research({ ...data, tokens }, view), null)
    const text = reportText(result, data, url)
    assert.match(text, /reverses the result against SOL/)
    assert.match(text, /-0.80%/)
    assert.match(text, /\+4.00%/)
  }
})
