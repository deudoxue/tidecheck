import test from 'node:test'
import assert from 'node:assert/strict'
import { concentration, discover, tradeFlow } from '../lib/chain.js'
import { universe } from '../lib/universe.js'

const { id, mint } = universe[0]

test('pool liquidity includes the exact floor, and only a matching base mint opens a tracked asset', () => {
  function pool(base, reserve) {
    return {
      attributes: { name: 'JUP / SOL', address: base, reserve_in_usd: reserve },
      relationships: {
        network: { data: { id: 'solana' } },
        dex: { data: { id: 'orca' } },
        base_token: { data: { id: `solana_${base}` } },
      },
    }
  }
  const { pools } = discover({ data: [
    pool('thin', '99999.99'), pool('unknown', null), pool(mint, '100000'), pool(mint.toLowerCase(), '200000'),
  ] }, 100000)
  assert.deepEqual(pools.map((row) => [row.token, row.reserve, row.move]), [
    [id, 100000, null], [undefined, 200000, null],
  ])
})

test('holder percentages are already in percent; missing ranks or percentages cannot produce totals', () => {
  const top = { rank: 1, address: 'first', percentage: '22.25' }
  function rank(second) {
    const holders = [top, { rank: 2, address: 'second', ...second }]
    return concentration({ data: { id: `solana_${mint}`, attributes: { holders } } }, mint)
  }
  assert.equal(rank({ percentage: '3.5' }).total, 25.75)
  assert.equal(rank({ percentage: null }), null)
  assert.equal(rank({ percentage: '1.2', rank: 3 }), null)
  assert.equal(rank({ percentage: '1.2', address: 'first' }), null)
})

test('swap direction follows the selected mint, not pool kind, across distinct legs of the same transaction', () => {
  function swap(from, to, kind, volume, anomalous = false) {
    return { attributes: {
      tx_hash: 'same', block_timestamp: '2026-05-28T04:43:59Z', is_anomalous: anomalous,
      from_token_address: from, to_token_address: to, kind, volume_in_usd: volume,
    } }
  }
  const flow = tradeFlow({ data: [
    swap(mint, 'B', 'buy', '19.45'), swap('C', mint, 'sell', '20.25'),
    swap('A', 'B', 'sell', '100'), swap(mint, mint, 'buy', '100'),
    swap(mint, 'D', 'sell', '700', true), swap('D', mint, 'buy', null),
  ] }, mint, Date.parse('2026-05-28T04:44:00Z'))
  assert.deepEqual([flow.buys, flow.bought, flow.sells, flow.sold], [1, 20.25, 1, 19.45])
  assert.deepEqual(flow.recent.map((trade) => trade.buy), [false, true])
})

test('only the trailing day counts, and recent links use the latest five timestamps across pools', () => {
  const now = Date.parse('2026-05-28T00:01:00Z')
  const data = [300, 60, 90, 210, 120, 10, 86400, 86401, -1].map(seconds => ({ attributes: {
    block_timestamp: new Date(now - seconds * 1000).toISOString(), tx_hash: `tx${seconds}`,
    from_token_address: mint, to_token_address: 'B', volume_in_usd: '2',
  } }))
  const flow = tradeFlow({ data }, mint, now)
  assert.deepEqual([flow.first, flow.last, flow.sells, flow.sold], [now - 300_000, now - 10_000, 6, 12])
  assert.deepEqual(flow.recent.map(t => t.hash), ['tx10', 'tx60', 'tx90', 'tx120', 'tx210'])
  assert.equal(tradeFlow({ data: data.slice(6) }, mint, now).first, null)
})
