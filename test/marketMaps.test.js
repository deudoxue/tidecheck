import test from 'node:test'
import assert from 'node:assert/strict'
import { day } from '../lib/calendar.js'
import { analyze } from '../src/analytics.js'
import {
  breadthCalendar, contributions, correlation, dailyGrid, scatter, sectorHeat, treemap,
} from '../src/marketMaps.js'

const quote = (change, reserve, sector = 'A') => ({
  sector, '24H': change, price: 10, prices: Array(168).fill(10), reserve,
})
const tokens = [quote(-2, 300), quote(-4, 100), quote(15, null, 'B'), quote(-1, 0, 'B')]
const sol = quote(-2)

test('sector means and strict breadth remain equal votes even with reserve weighting', () => {
  const { rows } = analyze(tokens, sol, '24H', true)
  assert.deepEqual(sectorHeat(rows), [
    { sector: 'B', change: 7, wins: 2, total: 2 },
    { sector: 'A', change: -3, wins: 0, total: 2 },
  ])
})

test('signed bars match the basket, distinguish missing and zero reserves and respect equal fallback', () => {
  const stats = analyze(tokens, sol, '24H', true)
  const { bars, gains, losses } = contributions(stats)
  assert.equal(gains + losses, stats.line.at(-1))
  assert.deepEqual(bars.map((b) => b.weight), [0.75, 0.25, 0])
  assert.equal(bars[0].value, -1.5)
  assert.equal(bars[1].value, -1)
  const fallback = analyze(tokens.slice(2), sol, '24H', true)
  const equal = contributions(fallback)
  assert.equal(equal.gains, 7.5)
  assert.equal(equal.losses, -0.5)
  assert.equal(equal.gains + equal.losses, fallback.line.at(-1))
})

test('treemap preserves proportional area without overlap, including very small positions', () => {
  const rows = [null, 10, 2, 0, 85, 1, 1, 1].map((reserve) => ({ reserve }))
  const cells = treemap(rows, 'reserve')
  assert.deepEqual(cells.map((cell) => cell.size), [85, 10, 2, 1, 1, 1])
  for (const a of cells) {
    assert.ok(Math.abs(a.width * a.height / 100 - a.size) < 1e-10)
    assert.ok(a.left >= 0 && a.top >= 0 && a.left + a.width <= 100 + 1e-10 && a.top + a.height <= 100 + 1e-10)
    for (const b of cells) {
      if (a === b) continue
      assert.ok(a.left + a.width <= b.left + 1e-10 || b.left + b.width <= a.left + 1e-10 ||
        a.top + a.height <= b.top + 1e-10 || b.top + b.height <= a.top + 1e-10)
    }
  }
  const signed = treemap([{ change: -3 }, { change: 1 }, { change: 0 }], 'change')
  assert.equal(signed[0].row.change, -3)
  assert.equal(signed[0].width * signed[0].height, 7500)
  assert.deepEqual(treemap([{ volume: null }, { volume: 0 }], 'volume'), [])
})

test('scatter uses positive log reserves, includes SOL in range and centers degenerate axes', () => {
  const rows = [0, 10, 100, 1000, null].map((reserve) => ({ reserve, change: 10 }))
  const plot = scatter(rows, -10)
  assert.deepEqual(plot.points.map((p) => p.x), [100, 50, 0])
  assert.equal(plot.sol, 100)
  assert.equal(plot.zero, 50)
  const flat = scatter([{ reserve: 2, change: 0 }], 0)
  assert.equal(flat.points[0].x, 50)
  assert.equal(flat.points[0].y, 50)
  assert.equal(scatter([{ reserve: null, change: 1 }], 2), null)
})

const end = Date.UTC(2026, 2, 2)
const asset = (daily, dailyEnd = end) => ({ daily, dailyEnd })

test('UTC breadth aligns lagging and shorter feeds, counts ties as non-wins and never fills gaps', () => {
  const benchmark = asset([2, 2, 2, 2, null, 2, 2])
  const history = dailyGrid([
    asset([1, 2, 2, null, 4, 8], end - day),
    asset([4, 2]), asset([1, 0, 3]), asset([1, 2], end - day / 2), asset(undefined),
  ], benchmark, 30)
  const calendar = breadthCalendar(history)
  assert.equal(calendar[0].time, end - 5 * day)
  assert.equal(calendar.at(-1).time, end)
  assert.deepEqual(calendar.map((p) => p.share), [1, 0, null, null, null, 0])
  assert.deepEqual(calendar.map((p) => p.total), [1, 1, 0, 0, 0, 1])
  assert.equal(calendar[2].sol, 0)
  assert.equal(calendar[3].sol, null)
  assert.equal(history.tokens[0].values[4], 100)
  assert.equal(history.tokens[0].values[5], null)
  assert.equal(dailyGrid([], asset(undefined), 30), null)
  assert.equal(dailyGrid([], asset([1, 2], end + 1), 30), null)
})

test('Pearson samples use the intersection of UTC days, not compressed sequences or SOL coverage', () => {
  const daily = Array.from({ length: 17 }, (_, i) => i % 2 ? 2 : 1)
  const a = daily.slice(), b = daily.map((n) => 3 - n)
  a[3] = null
  b[9] = null
  const grid = dailyGrid([asset(a), asset(b)], asset(Array(17).fill(null)), 15)
  const [x, y] = grid.tokens.map((t) => t.values)
  const { r, count } = correlation(x, y)
  assert.equal(count, 11)
  assert.ok(Math.abs(r + 1) < 1e-12)
  assert.ok(Math.abs(correlation(x, x).r - 1) < 1e-12)
  assert.equal(correlation(x, grid.benchmark.values).r, null)
  assert.equal(correlation(x, Array(15).fill(0)).r, null)
  const short = correlation(x.slice(2, -1), y.slice(2, -1))
  assert.equal(short.count, 9)
  assert.equal(short.r, null)
})
