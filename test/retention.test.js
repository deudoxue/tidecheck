import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { budget } from '../lib/usage.js'

function temp(t) {
  const directory = mkdtempSync(join(tmpdir(), 'tidecheck-ledger-'))
  t.after(() => rmSync(directory, { recursive: true }))
  return directory
}

test('manual deletion requires confirmation; only snapshots, staging files and key are removed', t => {
  const directory = temp(t)
  const purge = (...args) => spawnSync(process.execPath, ['scripts/purge.js', ...args], {env:{TIDECHECK_CACHE_DIR:directory}})
  const keep = ['other.bin', 'usage.sqlite']
  for (const name of [...keep, 'history.bin', 'liquidity.bin.pending', 'cache.key', 'market-analyst.bin', 'market-public.bin'])
    writeFileSync(join(directory, name), 'test')
  assert.notEqual(purge().status, 0)
  assert.ok(readdirSync(directory).includes('history.bin'))
  assert.equal(purge('--confirm').status, 0)
  assert.deepEqual(readdirSync(directory).sort(), keep)
})

test('shared account reserve blocks a large batch and survives restarts until the provider replenishes it', async t => {
  const directory = temp(t)
  let now = Date.UTC(2026, 11, 31, 23), remaining = 102
  const key = process.env.COINGECKO_PRO_API_KEY
  process.env.COINGECKO_PRO_API_KEY = 'test'
  t.after(() => { if (key == null) delete process.env.COINGECKO_PRO_API_KEY; else process.env.COINGECKO_PRO_API_KEY = key })
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({current_remaining_monthly_calls:remaining}))
  const options = {directory, limit:100, until:'2027-01-01', now:() => now}
  const a = budget(options)
  await a.poll()
  assert.equal(a.allows(3), false)
  assert.equal(a.charge(), true)
  const b = budget(options)
  assert.equal(b.charge(), true)
  assert.equal(a.charge(), false)
  b.close()
  const c = budget(options)
  assert.equal(c.allows(), false)
  remaining = 1000
  now += 900000
  await a.poll()
  assert.equal(c.allows(61), true)
  now = Date.UTC(2027, 0, 1)
  await a.poll()
  assert.equal(request.mock.callCount(), 2)
  assert.equal(c.charge(), false)
  a.close(); c.close()
})
