import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const day = 86_400_000
const interval = 900_000
const pro = 'https://pro-api.coingecko.com/api/v3/'
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null

function config() {
  return {
    limit: Number(process.env.TIDECHECK_DAILY_CALLS ?? 2400),
    floor: Number(process.env.TIDECHECK_CREDIT_FLOOR ?? 100),
    until: process.env.TIDECHECK_ANALYST_UNTIL ?? '2027-01-01',
    directory: process.env.TIDECHECK_CACHE_DIR,
  }
}

function cutoff(limit, floor, until) {
  if (count(floor) == null) throw new Error('Invalid TIDECHECK_CREDIT_FLOOR')
  if (count(limit) == null) throw new Error('Invalid TIDECHECK_DAILY_CALLS')
  const expiry = Date.parse(until + 'T00:00:00Z')
  if (!Number.isFinite(expiry) || new Date(expiry).toISOString().slice(0, 10) !== until)
    throw new Error('Invalid TIDECHECK_ANALYST_UNTIL (expected UTC YYYY-MM-DD)')
  return expiry
}

// Only numbers and fixed operator guidance leave this module. In particular,
// neither the provider's plan/key metadata nor any error response is logged.
function report({ calls, streamCredits, remaining, paused, checked, balance, total, rpm }, { limit, floor, until, expiry }, now) {
  const account = checked == null ? null : { remaining: balance, total, checked, rpm }
  const estimatedRemaining = Number.isSafeInteger(remaining) ? remaining : null
  const pausedUntil = paused > now ? paused : null
  const dailyLeft = Math.max(0, limit - calls)
  const aboveFloor = estimatedRemaining == null ? null : Math.max(0, estimatedRemaining - floor)
  const notices = []
  let status = 'ok'
  if (!limit || now >= expiry) status = 'disabled'
  else {
    if (pausedUntil) notices.push('Provider cooldown: wait until pausedUntil; check access and rate limits.')
    if (!dailyLeft) notices.push('Daily cap reached: wait for UTC midnight.')
    else if (calls >= limit * 0.8) notices.push('At least 80% of the daily cap used: reduce demand or disable prewarming.')
    if (aboveFloor === 0) notices.push('Credit reserve reached: check the provider balance before resuming data calls.')
    else if (aboveFloor != null && aboveFloor <= limit) notices.push('At most one daily allowance above reserve: review monthly usage.')
    if (!account || now - checked >= 2 * interval) notices.push('No recent balance: check server polling and Analyst access.')
    if (pausedUntil || !dailyLeft || aboveFloor === 0) status = 'blocked'
    else if (notices.length) status = 'warning'
  }
  return { status, notices, calls, streamCredits, limit, dailyLeft, resets: (Math.floor(now / day) + 1) * day,
    until, floor, estimatedRemaining, aboveFloor, pausedUntil, account }
}

const summary = `SELECT COALESCE((SELECT calls FROM usage WHERE day=?),0) AS calls,
  COALESCE((SELECT reserved FROM stream WHERE day=?),0) AS streamCredits,
  credits.remaining, monitor.paused, checked, balance, total, rpm
  FROM credits JOIN monitor USING(id) WHERE id=1`

// The operator CLI must never create/migrate a ledger or spend a poll credit.
export function readBudget(directory) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(join(directory, 'usage.sqlite'), { readOnly: true })
  try {
    const limits = config()
    limits.expiry = cutoff(limits.limit, limits.floor, limits.until)
    const now = Date.now()
    const today = Math.floor(now / day)
    const row = db.prepare(summary).get(today, today)
    return report(row, limits, now)
  } finally {
    db.close()
  }
}

export function budget({ limit, until, directory, floor = 100, now = Date.now }) {
  const expiry = cutoff(limit, floor, until)
  const limits = { limit, floor, until, expiry }
  let period, spent = 0, paused = 0, account, lastPoll = -Infinity, available = Infinity
  let db, read, debit, updateCredits, pause, claim, save, totals, snapshot, reserve
  let streamCredits = 0, debits = 0
  if (directory) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    db = new DatabaseSync(join(directory, 'usage.sqlite'))
    db.exec('PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS usage (day INTEGER PRIMARY KEY, calls INTEGER NOT NULL)')
    db.exec('CREATE TABLE IF NOT EXISTS stream (day INTEGER PRIMARY KEY, reserved INTEGER NOT NULL)')
    const oldest = Math.floor(now() / day) - 2
    db.prepare('DELETE FROM usage WHERE day < ?').run(oldest)
    db.prepare('DELETE FROM stream WHERE day < ?').run(oldest)
    // The separate metadata row also upgrades existing ledgers in place.
    db.exec(`
      CREATE TABLE IF NOT EXISTS credits (id INTEGER PRIMARY KEY, remaining INTEGER);
      INSERT OR IGNORE INTO credits VALUES (1,NULL);
      CREATE TABLE IF NOT EXISTS monitor (id INTEGER PRIMARY KEY, paused INTEGER NOT NULL,
        poll INTEGER, checked INTEGER, balance INTEGER, total INTEGER, rpm INTEGER);
      INSERT OR IGNORE INTO monitor (id,paused) VALUES (1,0);
      CREATE TRIGGER IF NOT EXISTS debit_new AFTER INSERT ON usage
        BEGIN UPDATE credits SET remaining=remaining-1 WHERE id=1; END;
      CREATE TRIGGER IF NOT EXISTS debit_more AFTER UPDATE ON usage
        BEGIN UPDATE credits SET remaining=remaining-1 WHERE id=1; END;
    `)
    snapshot = db.prepare(summary)
    read = db.prepare(`SELECT remaining, paused, (SELECT calls FROM usage WHERE day=?) AS calls
      FROM credits JOIN monitor USING(id) WHERE id=1`)
    debit = db.prepare(`INSERT INTO usage SELECT ?,1 FROM credits JOIN monitor USING(id)
      WHERE id=1 AND paused<=? AND (? OR remaining IS NULL OR remaining>?)
      ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls < ? RETURNING calls`)
    pause = db.prepare('UPDATE monitor SET paused=MAX(paused,?) WHERE id=1')
    claim = db.prepare('UPDATE monitor SET poll=? WHERE id=1 AND (poll IS NULL OR poll<=?) RETURNING poll')
    reserve = db.prepare('INSERT INTO stream VALUES (?,1) ON CONFLICT(day) DO UPDATE SET reserved=reserved+1')
    totals = db.prepare(`SELECT (SELECT SUM(calls) FROM usage WHERE day>=?) +
      COALESCE((SELECT SUM(reserved) FROM stream WHERE day>=?),0) AS calls`)
    save = db.prepare('UPDATE monitor SET checked=?, balance=?, total=?, rpm=? WHERE id=1 AND poll=? RETURNING checked')
    updateCredits = db.prepare('UPDATE credits SET remaining=? WHERE id=1')
  }

  function current() {
    const today = Math.floor(now() / day)
    if (today !== period) {
      period = today
      spent = streamCredits = 0
    }
    if (db) {
      const state = read.get(today)
      spent = state.calls ?? 0
      available = state.remaining ?? Infinity
      paused = state.paused
    }
    return spent
  }
  function allows(count = 1) {
    return now() < expiry && current() + count <= limit && now() >= paused && available - count >= floor
  }
  function charge(checkAccount = false) {
    if (checkAccount) {
      if (now() >= expiry || current() >= limit || now() < paused) return false
    } else if (!allows()) return false
    if (db) return !!debit.get(period, now(), Number(checkAccount), floor, limit)
    spent++
    debits++
    available--
    return true
  }
  function observe(status, retry) {
    if (status === 429 || status === 401 || status === 403) {
      const seconds = status === 429 ? Math.min(3600, Math.max(60, Number(retry) || 0)) : 3600
      paused = Math.max(paused, now() + seconds * 1000)
      pause?.run(paused)
    }
  }

  // Hold the write lock only around local statements, never across the network.
  function transaction(run) {
    if (!db) return run()
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = run()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  // Reserve blocks of ten upstream responses at 0.1 credit each, not ten
  // downstream deliveries. This is a monthly estimate, not a REST attempt.
  function reserveStreamCredit() {
    return transaction(() => {
      if (!allows()) return false
      if (db) {
        reserve.run(period)
        if (Number.isFinite(available)) updateCredits.run(available - 1)
      } else {
        streamCredits++
        debits++
        available--
      }
      return true
    })
  }
  async function poll() {
    const key = process.env.COINGECKO_PRO_API_KEY
    const start = now()
    if (!key || start >= expiry || start - lastPoll < interval || !limit) return
    const firstDay = Math.floor(start / day)
    try {
      // Claim and debit once for the entire host, including simultaneous starts.
      const before = transaction(() => {
        if (db && !claim.get(start, start - interval)) return
        if (!charge(true)) return
        lastPoll = start
        return db ? totals.get(firstDay, firstDay).calls : debits
      })
      if (before == null) return
      const r = await fetch(pro + 'key', { headers: { 'x-cg-pro-api-key': key }, signal: AbortSignal.timeout(4500), redirect: 'error' })
      observe(r.status, r.headers.get('retry-after'))
      if (!r.ok) return await r.body?.cancel()
      const data = await limited(r, 16_384).json()
      const balance = count(data.current_remaining_monthly_calls)
      if (balance == null) return
      const total = count(data.monthly_call_credit)
      const rate = Math.min(count(data.rate_limit_request_per_minute) || Infinity,
        count(data.api_key_rate_limit_request_per_minute) || Infinity)
      const rpm = Number.isFinite(rate) ? rate : null
      const checked = now()
      transaction(() => {
        if (db && !save.get(checked, balance, total, rpm, start)) return
        // Include concurrent debits made by other workers even across midnight.
        const after = db ? totals.get(firstDay, firstDay).calls : debits
        available = balance - Math.max(0, after - before)
        updateCredits?.run(available)
        account = { checked, balance, total, rpm }
      })
    } catch {
      console.warn('CoinGecko usage check unavailable')
    }
  }
  function stats() {
    const time = now()
    const today = Math.floor(time / day)
    const row = db ? snapshot.get(today, today) : { calls: current(), streamCredits, remaining: available, paused, ...account }
    return report(row, limits, time)
  }
  return { allows, charge: () => charge(), reserveStreamCredit, observe, poll, expiry, close: () => db?.close(), stats }
}

// Cap decoded bytes too: compressed upstream responses can expand considerably.
export function limited(response, bytes = 4 * 1024 * 1024) {
  if (!response.body || !response.ok) return response
  const body = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      bytes -= chunk.byteLength
      if (bytes < 0) throw new RangeError('Upstream response too large')
      controller.enqueue(chunk)
    },
  }))
  return new Response(body, { status: response.status, headers: response.headers })
}

let active
export function usage() {
  return active ??= budget(config())
}
