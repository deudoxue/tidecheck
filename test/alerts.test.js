import { test } from 'node:test'
import assert from 'node:assert/strict'
import { breadthScope, checkAlerts } from '../src/alerts.js'

const midnight = Date.UTC(2026, 0, 2)
const minute = 60_000
const view = { period: '7D', sector: 'DeFi', weight: 'Equal weight', basket: ['a', 'b'] }
const price = { metric: 'price', token: 'a', level: 10, up: true }
const change = { metric: 'change', token: 'a', level: -5, up: false }
const breadth = { metric: 'breadth', scope: breadthScope(view), level: 50, up: true }

function tick(state, offset, value, wins = 0, selection = view, ids = view.basket, quote = offset) {
  const fetched = midnight + offset * minute
  const token = { id: 'a', price: value, '24H': value - 15, updated: new Date(midnight + quote * minute).toISOString() }
  const stats = {
    all: { wins, total: ids.length },
    rows: ids.map((id) => ({ id })),
    times: [offset < 0 ? midnight - 86_400_000 : midnight],
  }
  const data = { fetched, tokens: [token] }
  return checkAlerts(state.rules, state.readings ?? new Map(), { data, stats, view: selection }, fetched)
}

test('crossings are inclusive, directional and one-shot, even across rearm and revisions', () => {
  let state = tick({ rules: [price, change] }, 0, 11)
  assert.equal(state.rules[0].hit, undefined)
  state = tick(state, 5, 10)
  assert.equal(state.rules[1].hit.value, -5)
  state = tick(state, 10, 9)
  state = tick(state, 15, 10)
  assert.equal(state.rules[0].hit.value, 10)
  assert.equal(state.rules[1].hit.time, midnight + 5 * minute)
  state = tick({ ...state, rules: [{ ...price }] }, 20, 12)
  assert.equal(state.rules[0].hit, undefined)
  state = tick({ ...state, rules: [{ ...price, up: false }] }, 25, 9)
  assert.equal(state.rules[0].hit, undefined)
})

test('a delayed refresh, duplicate, or regressed quote cannot cause a false crossing', () => {
  const below = tick({ rules: [price] }, 0, 8)
  assert.equal(tick(below, 10, 12).rules[0].hit, undefined)
  assert.equal(tick(below, 0, 12).rules[0].hit, undefined)
  assert.equal(tick(below, 5, 12, 0, view, view.basket, -2).rules[0].hit, undefined)
  const above = tick({ rules: [price] }, 0, 12)
  const older = tick(above, 1, 8, 0, view, view.basket, -1)
  assert.equal(tick(older, 5, 13).rules[0].hit, undefined)
})

test('breadth pauses across different views and changed coverage but token prices remain global', () => {
  const start = tick({ rules: [breadth, price] }, 0, 8)
  for (const other of [{ sector: 'AI' }, { period: '24H' }, { basket: ['a', 'c'] }, { weight: 'Reserve weight' }]) {
    const away = tick(start, 1, 9, 1, { ...view, ...other })
    const back = tick(away, 5, 10, 1)
    assert.equal(away.rules[0].hit, undefined)
    assert.equal(back.rules[0].hit, undefined)
    assert.equal(back.rules[1].hit.value, 10)
  }
  assert.equal(tick(start, 5, 10, 1, view, ['a', 'c']).rules[0].hit, undefined)
  const reordered = tick(start, 5, 10, 1, { ...view, basket: ['b', 'a'] }, ['b', 'a'])
  assert.equal(reordered.rules[0].hit.value, 50)
})

test('daily breadth waits for a new UTC close and tolerates separate quote and history arrivals', () => {
  const daily = { ...view, period: '30D' }
  const rule = { ...breadth, scope: breadthScope(daily) }
  const initial = tick({ rules: [rule] }, -7, 8, 0, daily)
  const repeated = tick(initial, -2, 9, 0, daily)
  const loading = checkAlerts(repeated.rules, repeated.readings, { stats: null, view: daily }, midnight)
  const next = tick(loading, 3, 10, 2, daily)
  assert.equal(next.rules[0].hit.value, 100)
})
