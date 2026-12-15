import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { purgePaidCache, updateArchive } from '../lib/cache.js'
import { budget } from '../lib/usage.js'

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tide-shared-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

function configure(t, name, value) {
  const old = process.env[name]
  process.env[name] = value
  t.after(() => {
    if (old == null) delete process.env[name]
    else process.env[name] = old
  })
}

for (const disk of [false, true]) {
  test(`overlapping archive updates retain both dates and a paid purge fences unfinished writes (${disk ? 'disk' : 'memory'})`, async (t) => {
    const dir = disk ? await directory(t) : ''
    configure(t, 'TIDECHECK_CACHE_DIR', dir)
    const begun = Promise.withResolvers(), finish = Promise.withResolvers()
    const first = updateArchive(true, async () => {
      begun.resolve()
      await finish.promise
      return { '2026-09-01': 1 }
    })
    await begun.promise
    const second = updateArchive(true, (prior) => ({ ...prior, '2026-09-02': 2 }))
    await updateArchive(false, () => ({ public: 1 }))
    finish.resolve()
    await first
    assert.deepEqual(await second, { '2026-09-01': 1, '2026-09-02': 2 })
    const writing = Promise.withResolvers(), complete = Promise.withResolvers()
    const pending = updateArchive(true, async (prior) => {
      writing.resolve()
      await complete.promise
      return { ...prior, '2026-09-03': 3 }
    })
    await writing.promise
    await purgePaidCache()
    complete.resolve()
    await assert.rejects(pending, /invalidated/)
    assert.equal(await updateArchive(true, (prior) => prior), undefined)
    assert.deepEqual(await updateArchive(false, (prior) => prior), { public: 1 })
    if (disk) {
      assert.deepEqual((await readdir(dir)).sort(), ['archive-public.bin', 'cache.key'])
      const purge = spawnSync(process.execPath, ['scripts/purge.js', '--confirm'], { env: { TIDECHECK_CACHE_DIR: dir } })
      assert.equal(purge.status, 0)
      assert.deepEqual(await readdir(dir), [])
    }
  })
}

test('one account poll across workers keeps simultaneous REST and stream debits across UTC rollover', async (t) => {
  const dir = await directory(t)
  let now = Date.UTC(2026, 8, 1) - 1000
  configure(t, 'COINGECKO_PRO_API_KEY', 'test')
  const options = { directory: dir, until: '2027-01-01', limit: 100, now: () => now }
  const a = budget(options), b = budget(options)
  t.after(() => { a.close(); b.close() })
  const gate = Promise.withResolvers()
  const probe = t.mock.method(globalThis, 'fetch', async () => {
    await gate.promise
    return Response.json({ current_remaining_monthly_calls: 103, monthly_call_credit: 'not-a-number',
      rate_limit_request_per_minute: 1000, api_key_rate_limit_request_per_minute: 300 })
  })
  const requests = Promise.all([a.poll(), b.poll()])
  assert.equal(b.charge(), true)
  now += 2000
  assert.equal(b.charge(), true)
  assert.equal(b.reserveStreamCredit(), true)
  gate.resolve()
  await requests
  assert.equal(probe.mock.callCount(), 1)
  const state = b.stats()
  assert.deepEqual(state.account, { checked: now, remaining: 103, total: null, rpm: 300 })
  assert.equal(state.calls, 1)
  assert.equal(state.streamCredits, 1)
  assert.equal(state.estimatedRemaining, 100)
  assert.equal(state.status, 'blocked')
  assert.equal(a.charge(), false)
  assert.equal(b.reserveStreamCredit(), false)
  a.observe(429, '90')
  assert.equal(b.stats().pausedUntil, now + 90_000)
})

test('operator CLI reads without creating, polling or changing the existing budget', async (t) => {
  const dir = await directory(t)
  const env = { TIDECHECK_CACHE_DIR: dir, TIDECHECK_DAILY_CALLS: '5', TIDECHECK_ANALYST_UNTIL: '2099-01-01' }
  const now = () => Date.UTC(2026, 8, 1, 12)
  const inspect = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    `Date.now = () => ${now()}; await import('./scripts/budget.js')`], { encoding: 'utf8', env })
  assert.equal(inspect().status, 2)
  assert.deepEqual(await readdir(dir), [])
  const ledger = budget({ directory: dir, limit: 5, until: '2099-01-01', now })
  t.after(() => ledger.close())
  configure(t, 'COINGECKO_PRO_API_KEY', 'test')
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    current_remaining_monthly_calls: 200, monthly_call_credit: 'private-message',
  }))
  await ledger.poll()
  const healthy = inspect()
  assert.equal(healthy.status, 0)
  assert.equal(JSON.parse(healthy.stdout).status, 'ok')
  assert.doesNotMatch(healthy.stdout + healthy.stderr, /private-message/)
  for (let i = 0; i < 3; i++) ledger.charge()
  const warning = inspect()
  assert.equal(warning.status, 1)
  assert.deepEqual(JSON.parse(warning.stdout), ledger.stats())
  assert.equal(ledger.stats().calls, 4)
  assert.equal(ledger.stats().status, 'warning')
  ledger.charge()
  assert.equal(JSON.parse(inspect().stdout).status, 'blocked')
})
