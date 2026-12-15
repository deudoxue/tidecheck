import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { purgePaidCache } from '../lib/cache.js'
import { day } from '../lib/calendar.js'
import { archiveDay } from '../lib/observations.js'
import { analyze } from '../src/analytics.js'
import { changeSummary, splitReserves } from '../src/pulse.js'
import { parseView, research, withLiquidity } from '../src/research.js'
import { liquidityScan } from '../src/liquidity.js'

const fetched = Date.UTC(2026, 11, 8, 10)
const asset = (id, change, reserve) => ({id, symbol:id, sector:'DeFi', updated:new Date(fetched).toISOString(), price:100, '24H':change, '7D':change, reserve, prices:Array(168).fill(100)})
const sol = asset('SOL', 0)
const tokens = [asset('A', 10, 100), asset('B', -8, 200), asset('C', 3, 200), asset('D', 15, null)]

test('first observed membership and reserves survive concurrent readers, gaps, and separate provider expiry', async t => {
  const prior = process.env.TIDECHECK_CACHE_DIR
  const dir = await mkdtemp(join(tmpdir(), 'tide-reserves-'))
  process.env.TIDECHECK_CACHE_DIR = dir
  t.after(async () => {
    if (prior === undefined) delete process.env.TIDECHECK_CACHE_DIR
    else process.env.TIDECHECK_CACHE_DIR = prior
    await rm(dir, {force:true, recursive:true})
  })
  const save = (time, rows, pro = true) => archiveDay({fetched:time, sol, tokens:rows, pro})
  await save(fetched, tokens)
  const [result] = await Promise.all([save(fetched + 1000, [tokens[2]]), save(fetched + 2000, [])])
  assert.deepEqual(result[0].tokens.map(r => r.reserve), [100,200,200,null])
  assert.equal(result[0].tokens[0].prices, undefined)
  assert.deepEqual((await save(fetched + 3 * day, [tokens[1]])).map(r => r.tokens.length), [4, 1])
  assert.deepEqual((await save(fetched + 180 * day, [tokens[1]])).map(r => r.fetched), [fetched + 3 * day, fetched + 180 * day])
  await save(fetched, [tokens[3]], false)
  await purgePaidCache()
  assert.deepEqual((await save(fetched + 181 * day, tokens)).map(r => r.fetched), [fetched + 181 * day])
  assert.deepEqual((await save(fetched + day, tokens, false)).map(r => r.tokens[0].id), ['D','A'])
})

test('a quote without a sparkline is a vote and endpoint, not an invented path', () => {
  const partial = [{ ...tokens[0], prices:null, missingSpark:true }, ...tokens.slice(1)]
  const data = {sol, fetched, tokens:partial, size:4}
  const study = withLiquidity(research(data, parseView('https://example.org/')), {pools:{}})
  assert.deepEqual(study.stats.line, [0,5])
  assert.equal(study.stats.all.wins, 3)
  assert.equal(study.model.total, 3)
  assert.equal(study.stats.rows[1].line.length, 169)
  assert.match(study.notes, /3\/4 selected returns with matched samples/)
  const missing = research({...data,sol:{...sol, prices:null, missingSpark:true}}, parseView('https://example.org/'))
  assert.deepEqual(missing.stats.line, [0,5])
  assert.equal(missing.model.rotation.length, 0)
})

test('percentile split preserves ties and excludes unknowns, previous visit compares matched IDs only', () => {
  const stats = analyze(tokens, sol, '7D', false)
  assert.deepEqual(splitReserves(stats, 'P50'), {threshold:200,small:{total:1,wins:1},large:{total:2,wins:1}})
  assert.equal(stats.large.total, 0)
  const previous = {fetched,sol,tokens:[asset('A',-1),asset('B',0),asset('other',10)]}
  assert.match(changeSummary(stats,sol,'7D',previous), /from 0 to 1 among 2 matched/)
})

test('precision scan uses the timestamped close, never fills a missing UTC row with a contradictory sample', () => {
  const end = Math.floor(fetched / day) * day
  const a = {...tokens[0], mint:'A', dailyEnd:end, daily:[100,120]}
  const b = {...tokens[1], mint:'B', dailyEnd:end, daily:[null,130]}
  const pool = {quote:'USDC', line:[{time:(end-day)/1000,liquidity:100},{time:end/1000,liquidity:90}]}
  const scan = liquidityScan([a,b],{pools:{A:pool,B:pool}})
  assert.deepEqual(scan.rows.map(r => r.price), [20])
  assert.equal(scan.up, 1)
  assert.match(scan.summary, /UTC close \+20\.00%/)
})
