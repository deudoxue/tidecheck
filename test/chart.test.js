import assert from 'node:assert/strict'
import test from 'node:test'
import { geometry, zoomRange } from '../src/chartGeometry.js'

const day = 86400000
const start = Date.UTC(2025, 11, 29)
const daily = Array.from({ length: 8 }, (_, i) => start + i * day)

test('zoom pins the inspected sample even near the boundary and restores the complete interval', () => {
  const full = { first: 0, span: 90 }
  const half = zoomRange(full, 90, 0.5, 90)
  assert.deepEqual(half, { first: 45, span: 45 })
  assert.deepEqual(zoomRange(half, 90, 2, 73), full)
  assert.deepEqual(zoomRange({ first: 10, span: 6 }, 90, 0.5, 13), { first: 11, span: 4 })
})

test('visible primary extrema exclude hidden dates and secondary series, even for losses only', () => {
  const series = [
    { line: [0, 40, -4, -7, -2, -6, -5, -80] },
    { line: [0, -70, -8, -2, -10, -1, -3, 80] },
  ]
  const graph = geometry(series, daily, { first: 2, span: 4 }, 620, 216)
  assert.equal(graph.low, 3)
  assert.equal(graph.high, 4)
  assert.ok(graph.y(-10) <= graph.bottom)
  assert.ok(graph.y(-1) >= graph.top)
  assert.ok(graph.y(-1) < graph.y(-10))
  assert.equal(graph.labels[0].label, 'Dec 31')
  assert.equal(graph.labels.at(-1).label, 'Jan 4')
})

test('a flat series does not inherit comparison markers or bridge a missing sample', () => {
  const series = [{ line: [2, 2, null, 2, 2] }, { line: [0, -7, 1, -2, 4] }]
  const graph = geometry(series, daily, { first: 0, span: 4 }, 260, 216)
  assert.equal(graph.low, undefined)
  assert.equal(graph.high, undefined)
  assert.equal(graph.paths[0].path.match(/M/g).length, 2)
  assert.equal(graph.paths[0].area.match(/Z/g).length, 2)
  const flat = geometry([series[0]], daily, { first: 0, span: 4 }, 260, 216)
  assert.ok(flat.y(2) > flat.top && flat.y(2) < flat.bottom)
})

test('hourly labels follow the provided UTC four-hour samples after zooming over midnight', () => {
  const times = Array.from({ length: 43 }, (_, i) => start + (i * day) / 6)
  const series = [{ line: times.map((_, i) => i) }]
  const graph = geometry(series, times, { first: 4, span: 4 }, 640, 216)
  assert.deepEqual(graph.labels.map(({ label }) => label), ['16:00', '20:00', '00:00', '04:00', '08:00'])
})
