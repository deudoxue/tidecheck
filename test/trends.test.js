import test from 'node:test'
import assert from 'node:assert/strict'
import { trends } from '../src/trends.js'

function asset(sector, prior = 100, latest = 100) {
  const prices = Array(168).fill(100)
  prices[143] = prior
  prices[167] = latest
  return { prices, sector }
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≠ ${expected}`)

test('rolling 24h breadth uses hourly endpoints, counts smaller losses and excludes ties', () => {
  const sol = asset('SOL', 80, 72)
  const winner = asset('AI', 75, 69)
  winner.prices[24] = winner.prices[48] = 110
  const tie = asset('DeFi', 90, 81)
  const loser = { ...asset('DeFi', 100, 75), '24H': 100 }
  const model = trends([winner, tie, loser], sol, 'All sectors')
  assert.equal(model.wins.length, 144)
  assert.equal(model.wins[0], 1)
  assert.equal(model.wins[24], 0)
  assert.equal(model.wins.at(-25), 2)
  assert.equal(model.wins.at(-1), 1)
  close(model.change, -100 / 3)
  assert.match(model.breadthSummary, /1 of 3 tokens.*33.3%.*66.7%.*24h earlier.*-33.33 pp/)
})

test('sector focus limits breadth but ranks every sector by change in median excess return', () => {
  const sol = asset('SOL', 125, 112.5)
  const model = trends([
    asset('DeFi', 140, 142.8),
    asset('AI', 105, 94.5),
    asset('AI', 110, 97.9),
    asset('AI', 325, 3575),
  ], sol, 'DeFi')
  assert.equal(model.total, 1)
  assert.equal(model.wins.at(-1), 1)
  assert.equal(model.change, 0)
  const [first, second] = model.rotation
  assert.equal(first.sector, 'AI')
  assert.equal(first.count, 3)
  close(first.prior, -15)
  close(first.latest, 0)
  close(first.shift, 15)
  assert.equal(second.sector, 'DeFi')
  close(second.latest, 12)
  close(second.shift, -3)
})

test('an even-sized sector keeps full precision for both its median and ranking', () => {
  const model = trends([
    asset('AI', 100, 101.007),
    asset('Gaming', 100, 101.004),
    asset('Gaming', 100, 101.014),
  ], asset('SOL'), 'All sectors')
  assert.equal(model.rotation[0].sector, 'Gaming')
  close(model.rotation[0].shift, 1.009)
})

test('single-token watchlists report both windows without inventing a sector rivalry', () => {
  const model = trends([asset('AI', 90, 99)], asset('SOL'), 'All sectors')
  assert.match(model.breadthSummary, /1 of 1 token beat SOL.*100.0%.*0.0%.*\+100.00 pp/)
  assert.match(model.rotationSummary, /prior 24h.*latest 24h.*AI \(1 token\).*\-10.00.*\+10.00 pp.*\+20.00 pp shift/)
})
