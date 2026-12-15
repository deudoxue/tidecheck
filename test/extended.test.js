import test from 'node:test'
import assert from 'node:assert/strict'
import { ServerResponse } from 'node:http'
import chain from '../api/chain.js'
import { day } from '../lib/calendar.js'
import { extendedScreen, extendedUniverse } from '../lib/chain.js'
import { universe } from '../lib/universe.js'
import { defaultScreen, extendedBasket, observeMembership, retention, tier } from '../src/extended.js'

const at = Date.parse('2026-05-01T10:00:00Z')
const [{ mint: a }, { mint: b }, { mint: c }, { mint: d }, { mint: e }] = universe
const wrapped = 'So11111111111111111111111111111111111111112'
const market = { verified: true, cached: false, fetched: at, sol: { '24H': 0, updated: new Date(at).toISOString() } }

function pool(mint, address, attributes = {}) {
  return {
    id: `solana_${address}`, type: 'pool',
    attributes: {
      address, pool_created_at: new Date(at - day).toISOString(), reserve_in_usd: '50000',
      volume_usd: { h24: '10000' }, price_change_percentage: { h24: '0' }, base_token_price_usd: '1.25',
      market_cap_usd: null, fdv_usd: '12500000', ...attributes,
    },
    relationships: { network: { data: { id: 'solana' } }, base_token: { data: { id: `solana_${mint}` } } },
  }
}

function sample(...data) {
  const included = [a, b, c, wrapped].map(address => ({
    id: `solana_${address}`, type: 'token', attributes: { address, symbol: 'SAME' },
  }))
  const pages = Array.from({ length: extendedScreen.pages }, (_, i) => i ? { data: [] } : { data, included })
  return { ...extendedUniverse(pages, at), fetched: at }
}

test('one representative per base mint across same-symbol pools, with no volume aggregation or FDV substitution', () => {
  const scan = sample(pool(a, c, { volume_usd: { h24: '200000' }, market_cap_usd: '42' }),
    pool(a, d, { reserve_in_usd: '50001' }), pool(b, e, { market_cap_usd: '0' }), pool(wrapped, a))
  assert.deepEqual(scan.members.map(r => [r.mint, r.address, r.volume, r.cap, r.token]), [
    [a, d, 10000, null, universe[0].id], [b, e, 10000, null, universe[1].id],
  ])
  assert.equal(scan.excluded, 1)
})

test('age floor uses the oldest qualifying pool, not just the most liquid pool or an ineligible older listing', () => {
  const scan = sample(pool(a, b, { pool_created_at: new Date(at - 30 * day).toISOString() }),
    pool(a, c, { reserve_in_usd: '100000' }),
    pool(a, d, { reserve_in_usd: '1', pool_created_at: new Date(at - 100 * day).toISOString() }))
  const result = extendedBasket(scan, { ...defaultScreen, age: '30d+' }, market)
  assert.deepEqual(result.rows.map(row => [row.address, row.created, row.oldestPool]), [[c, at - day, at - 30 * day]])
  assert.equal(extendedBasket(scan, { ...defaultScreen, age: '90d+' }, market).rows.length, 0)
})

test('minimums are inclusive; missing relationships, invalid dates and unpriced pools cannot fabricate departures', () => {
  const other = pool(a, c)
  other.relationships.network.data.id = 'base'
  const scan = sample(pool(a, b), pool(b, c, { reserve_in_usd: '49999.99' }),
    pool(b, d, { volume_usd: { h24: '9999.99' } }), pool(b, e, { pool_created_at: new Date(at - day + 1).toISOString() }),
    pool(c, d, { base_token_price_usd: 0 }), pool(c, e, { pool_created_at: '2026-02-31T00:00:00Z' }),
    pool(d, b), other, pool(a, 'bad/address'))
  assert.deepEqual(scan.members.map(r => r.mint), [a])
  assert.equal(scan.invalid, 5)
  assert.equal(scan.excluded, 3)
  assert.equal(observeMembership([{ at: at - day, mints: [a, b] }], scan), null)
  assert.throws(() => sample(), /coverage/)
})

test('unknown changes do not enter either denominator; a real tie remains in breadth and all-missing is unavailable', () => {
  const scan = sample(pool(a, d), pool(b, e, { price_change_percentage: { h24: '4' } }),
    pool(c, a, { price_change_percentage: { h24: '-100' }, market_cap_usd: '9000000' }))
  const { move, edge, wins, quoted, limited } = extendedBasket(scan, defaultScreen, market)
  assert.deepEqual([move, edge, wins, quoted, limited], [2, 2, 1, 2, true])
  const micro = extendedBasket(scan, { ...defaultScreen, cap: 'Micro' }, market)
  assert.deepEqual([micro.rows.map(r => r.mint), micro.move, micro.wins, micro.edge], [[c], null, null, null])
})

test('cap, age, liquidity and volume screens filter before aggregation and do not mutate membership', () => {
  assert.deepEqual([null, 1, 1e7, 1e8, 1e9].map(tier), ['Unknown', 'Micro', 'Small', 'Mid', 'Large'])
  const scan = sample(pool(a, d), pool(b, e, { market_cap_usd: '10000000', pool_created_at: new Date(at - 7 * day).toISOString(),
    volume_usd: { h24: '100000' }, reserve_in_usd: '100000', price_change_percentage: { h24: '-4' } }))
  for (const filter of [{ age: '7d+' }, { volume: 100000 }, { reserve: 100000 }, { cap: 'Small' }]) {
    const result = extendedBasket(scan, { ...defaultScreen, ...filter }, market)
    assert.deepEqual([result.rows.map(r => r.mint), result.move, result.wins], [[b], -4, 0])
  }
  assert.deepEqual(extendedBasket(scan, { ...defaultScreen, age: '1d to <7d' }, market).rows.map(r => r.mint), [a])
  assert.deepEqual(observeMembership([], scan).records, [{ at, mints: [b, a] }])
})

test('cached or mismatched SOL cannot turn missing comparisons into zero wins', () => {
  const scan = sample(pool(a, b))
  for (const override of [{ cached: true }, { verified: false }, { sol: null },
    { sol: { '24H': 0, updated: new Date(at - extendedScreen.ttl - 1).toISOString() } },
    { sol: { '24H': null, updated: market.sol.updated } }]) {
    const result = extendedBasket(scan, defaultScreen, { ...market, ...override })
    assert.deepEqual([result.move, result.benchmark, result.edge, result.wins], [0, null, null, null])
  }
})

test('local history stores dates and mints only, separates re-entry from first seen, ignores replays and caps retention', () => {
  const first = observeMembership(null, sample(pool(a, d), pool(b, e)))
  assert.equal(first.added.size, 0)
  const next = { ...sample(pool(b, e), pool(c, d)), fetched: at + day }
  const second = observeMembership(first.records, next)
  assert.deepEqual(second.left, [a])
  assert.deepEqual([...second.added], [c])
  const replay = observeMembership(second.records, next)
  assert.equal(replay.save, false)
  assert.deepEqual(replay.left, [a])
  const back = observeMembership(second.records, { ...sample(pool(a, d)), fetched: at + 2 * day })
  assert.equal(back.first.get(a), at)
  assert.deepEqual([...back.added], [a])
  assert.equal(observeMembership(back.records, next), null)
  const history = Array.from({ length: retention }, (_, i) => ({ at: at - (retention - i) * day, mints: [a] }))
  const rolled = observeMembership(history, next)
  assert.deepEqual(rolled.records[0], history[1])
  assert.deepEqual(rolled.records.at(-1), { at: at + day, mints: [b, c] })
  assert.equal(observeMembership([{ at, mints: ['unsafe/path'] }], next).previous, undefined)
})

test('extended mode does not allow caller-supplied variants or mixed pool/detail filters', async () => {
  for (const query of ['view=other', 'view=extended&min=0', 'view=extended&id=raydium', 'page=2&view=extended']) {
    const req = { method: 'GET', url: `/api/chain?${query}`, headers: { host: 'localhost:5173' } }
    const res = new ServerResponse(req)
    await chain(req, res)
    assert.equal(res.statusCode, 400)
  }
})
