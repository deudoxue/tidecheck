import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmod, copyFile, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCache } from '../lib/cache.js'
import { purgePaidCache } from '../lib/warming.js'
import { day } from '../lib/calendar.js'

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tidecheck-cache-'))
  const previous = process.env.TIDECHECK_CACHE_DIR
  process.env.TIDECHECK_CACHE_DIR = dir
  t.after(async () => {
    if (previous === undefined) delete process.env.TIDECHECK_CACHE_DIR
    else process.env.TIDECHECK_CACHE_DIR = previous
    await rm(dir, { recursive: true, force: true })
  })
  return dir
}

function snapshot(value) {
  const fetched = Date.now()
  return { value, fetched, expires: fetched + 2 * day }
}

test('independent workers share one refresh and can reopen only the authenticated projection', async (t) => {
  const dir = await directory(t)
  let calls = 0
  const load = () => snapshot(`private-observation-${++calls}`)
  const a = createCache('market-analyst', load)
  const b = createCache('market-analyst', load)
  const [first, second, third] = await Promise.all([a(), b(), a()])
  assert.equal(calls, 1)
  assert.deepEqual(second.data, first.data)
  assert.equal(third, first)
  const reopened = await createCache('market-analyst', load)()
  assert.deepEqual(reopened.data, first.data)
  assert.equal(calls, 1)

  const path = join(dir, 'market-analyst.bin')
  const bytes = await readFile(path)
  assert.equal(bytes.includes(first.data.value), false)
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.equal((await stat(join(dir, 'cache.key'))).mode & 0o777, 0o600)
  await copyFile(path, join(dir, 'market-public.bin'))
  const other = await createCache('market-public', () => snapshot('public'))()
  assert.equal(other.data.value, 'public')
  bytes[bytes.length - 1] ^= 1
  await writeFile(path, bytes)
  const repaired = await createCache('market-analyst', load)()
  assert.equal(repaired.data.value, 'private-observation-2')
})

test('a day-old snapshot is only a seed; failed or oversized refreshes never replace it', async (t) => {
  const dir = await directory(t)
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 8, 19) })
  const initial = snapshot('yesterday')
  await createCache('history', () => initial)()
  t.mock.timers.tick(day)
  const lock = join(dir, 'history.bin.pending')
  await writeFile(lock, 'interrupted write', { mode: 0o600 })
  await utimes(lock, 1, 1)
  const failing = createCache('history', (old) => {
    assert.deepEqual(old, initial)
    throw new Error('offline')
  })
  await assert.rejects(failing(), /offline/)
  t.mock.timers.tick(30_000)
  await createCache('history', () => snapshot('x'.repeat(1024 * 1024)))()
  const next = await createCache('history', (old) => snapshot(`${old.value}+today`))()
  assert.equal(next.data.value, 'yesterday+today')
  assert.deepEqual((await readdir(dir)).sort(), ['cache.key', 'history.bin'])
})

test('near-expiry refreshes share one lease and a bounded outage cooldown across workers', async (t) => {
  await directory(t)
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 8, 19) })
  let calls = 0
  const load = () => {
    if (++calls > 1) throw new Error('offline')
    return { value: 'quote', fetched: Date.now(), expires: Date.now() + 300_000 }
  }
  const a = createCache('market-public', load, { stale: () => true })
  const b = createCache('market-public', load, { stale: () => true })
  const first = (await a()).data
  t.mock.timers.tick(290_000)
  await Promise.all([a(10_000), b(10_000)])
  assert.equal(calls, 2)
  t.mock.timers.tick(10_000)
  assert.equal(a.health().status, 'stale')
  assert.deepEqual((await b()).data, first)
  assert.equal(calls, 2)
  for (const wait of [20, 60, 120, 240, 240]) {
    t.mock.timers.tick(wait * 1000 - 1)
    const before = calls
    await a()
    assert.equal(calls, before)
    t.mock.timers.tick(1)
    await a()
    assert.equal(calls, before + 1)
  }
})

test('purging Analyst access fences in-flight writes and leaves public snapshots and keys intact', async (t) => {
  const dir = await directory(t)
  let revision = 0
  const market = createCache('market-analyst', () => snapshot(++revision))
  await market()
  await createCache('market-public', () => snapshot('public'))()
  await createCache('liquidity', () => snapshot('pool'))()
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const history = createCache('history', async () => {
    started.resolve()
    await finish.promise
    return snapshot('paid')
  })
  const pending = history()
  await started.promise
  await purgePaidCache()
  finish.resolve()
  await assert.rejects(pending, /invalidated/)
  assert.deepEqual((await readdir(dir)).sort(), ['cache.key', 'liquidity.bin', 'market-public.bin'])
  assert.equal((await market()).data.value, 2)
  assert.equal(history.health().status, 'disabled')
})

test('an unsafe or unconfigured directory leaves only the in-process cache active', async (t) => {
  const dir = await directory(t)
  await chmod(dir, 0o755)
  let calls = 0
  const load = () => snapshot(++calls)
  const first = createCache('liquidity', load)
  assert.equal((await first()).data.value, 1)
  assert.equal((await first()).data.value, 1)
  assert.deepEqual(await readdir(dir), [])
  delete process.env.TIDECHECK_CACHE_DIR
  assert.equal((await createCache('liquidity', load)()).data.value, 2)
})
