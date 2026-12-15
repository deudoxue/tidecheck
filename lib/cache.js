import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { day } from './calendar.js'
import { Throttled } from './guard.js'

// One encrypted file per fixed projection, never per user-supplied parameter.
const paid = ['market-analyst', 'history', 'archive-analyst']
export const cacheNames = [...paid, 'market-public', 'liquidity', 'archive-public']
const slots = new Map(cacheNames.map((name) => [name, new WeakMap()]))
let purging
const limit = 1024 * 1024
const header = 12 + 16 // GCM nonce and authentication tag
const lease = 30_000

function missing(error) {
  if (error.code !== 'ENOENT') throw error
}

// A read-only volume, full disk, etc. must not take down the in-memory cache.
function storageError(error) {
  if (!error.syscall) throw error
}

function privateToServer(stat) {
  return stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0
}

async function readPrivate(path, max) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(missing)
  if (!file) return
  try {
    const stat = await file.stat()
    if (!stat.isFile() || !privateToServer(stat) || stat.size > max) return
    return await file.readFile()
  } finally {
    await file.close()
  }
}

// Publish a complete random key without overwriting another worker's key.
// It is independent of all provider credentials, including after key rotation.
async function encryptionKey(dir) {
  const path = join(dir, 'cache.key')
  const existing = await readPrivate(path, 32)
  if (existing) return existing
  const temp = join(dir, `${randomBytes(12).toString('hex')}.key`)
  const key = randomBytes(32)
  const file = await open(temp, 'wx', 0o600)
  try {
    await file.writeFile(key)
    try {
      await link(temp, path)
      return key
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      return readPrivate(path, 32)
    }
  } finally {
    await Promise.all([file.close(), unlink(temp)])
  }
}

export async function privateDirectory(create) {
  const configured = process.env.TIDECHECK_CACHE_DIR
  if (!configured) return
  const root = await realpath(process.cwd())
  const outside = (dir) => relative(root, dir).startsWith(`..${sep}`)
  const dir = resolve(configured)
  if (!outside(dir)) return
  if (create) await mkdir(dir, { recursive: true, mode: 0o700 })
  const info = await lstat(dir).catch(missing)
  if (!info?.isDirectory() || !privateToServer(info) || !outside(await realpath(dir))) return
  return dir
}

async function storage(name) {
  const dir = await privateDirectory(true)
  if (!dir) return
  const key = await encryptionKey(dir)
  if (key?.length !== 32) return
  const path = join(dir, `${name}.bin`)
  return { path, lock: `${path}.pending`, key, aad: Buffer.from(`tidecheck:v1:${name}`) }
}

// Changing the slot generation discards every in-memory representation and
// fences off unfinished loads. Unlink the staging inode before the published
// file: a writer can no longer publish it, or has already done so.
export async function purgePaidCache() {
  if (purging) return purging
  for (const name of paid) slots.set(name, new WeakMap())
  purging = privateDirectory(false).then(async (dir) => {
    if (!dir) return
    for (const name of paid) {
      const path = join(dir, `${name}.bin`)
      await unlink(`${path}.pending`).catch(missing)
      await unlink(path).catch(missing)
    }
  }).finally(() => { purging = undefined })
  return purging
}

async function read({ path, key, aad }) {
  const bytes = await readPrivate(path, limit + header)
  if (!bytes || bytes.length <= header) return
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
  cipher.setAAD(aad)
  cipher.setAuthTag(bytes.subarray(12, header))
  const payload = cipher.update(bytes.subarray(header))
  try {
    cipher.final()
  } catch {
    // Tampered, truncated, or written under a different key/schema.
    return
  }
  const result = JSON.parse(payload.toString())
  return result.retryAt ? result : { data: result }
}

// The exclusive staging file doubles as the inter-process refresh lock. A
// crashed writer leaves the last good file intact. All fetch deadlines are
// shorter than the lease; waiters also have a finite deadline of their own.
async function acquire(path) {
  const deadline = performance.now() + 20_000
  let wait = 20
  do {
    try {
      return await open(path, 'wx', 0o600)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    const stat = await lstat(path).catch(missing)
    if (!stat) continue
    if (performance.timeOrigin + performance.now() - stat.mtimeMs > lease) {
      await unlink(path).catch(missing)
      continue
    }
    // Desynchronise workers starting together, without busy-polling a slow fill.
    await delay(wait + Math.random() * wait)
    wait = Math.min(wait * 2, 120)
  } while (performance.now() < deadline)
  throw new Error('Cache refresh busy')
}

async function publish({ path, lock, key, aad }, file, data) {
  const json = JSON.stringify(data)
  if (Buffer.byteLength(json) > limit) return false
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad)
  const body = cipher.update(json)
  cipher.final()
  await file.writeFile([iv, cipher.getAuthTag(), body])
  if (!(await file.stat()).nlink) return false
  await rename(lock, path)
  return true
}

async function release(store, file, published) {
  try {
    if (!published && (await file.stat()).nlink) await unlink(store.lock).catch(missing)
  } finally {
    await file.close()
  }
}

// Unlike snapshots, archive changes are read-modify-write operations. Serialize
// even async transforms without a directory; on disk the lease covers the read.
export async function updateArchive(pro, transform) {
  const name = pro ? 'archive-analyst' : 'archive-public'
  const slot = slots.get(name)
  function check() {
    if ((pro && purging) || slots.get(name) !== slot) throw new Error('Cache invalidated')
  }
  check()
  const store = await storage(name)
  if (!store) {
    let entry = slot.get(updateArchive)
    if (!entry) {
      entry = {}
      slot.set(updateArchive, entry)
    }
    const update = async () => {
      check()
      const data = await transform(entry.data)
      check()
      return entry.data = data
    }
    return entry.pending = entry.pending ? entry.pending.then(update, update) : update()
  }
  const file = await acquire(store.lock)
  let published = false
  try {
    check()
    const prior = (await read(store))?.data
    const data = await transform(prior)
    check()
    if (data !== prior) {
      published = await publish(store, file, data)
      if (!published) throw new Error('Archive not saved')
    }
    check()
    return data
  } finally {
    await release(store, file, published)
  }
}

function fresh(data, now, lead = 0) {
  return data && data.fetched <= now && now - data.fetched < day && now + lead < data.expires
}

async function refresh(name, load, record, lead, retry, active, due) {
  const store = await storage(name).catch(storageError)
  // A freshly started worker can open a complete published snapshot without
  // contending for a writer lease. Atomic rename keeps this read consistent.
  if (store && !record) {
    record = await read(store).catch(storageError)
    if (!due(record, Date.now(), lead)) return record
  }
  const file = store && await acquire(store.lock).catch(storageError)
  let published = false
  try {
    if (file) {
      // Re-check both freshness and failure cooldown under the same lease.
      const disk = await read(store).catch(storageError)
      if (disk && (!record?.data || disk.data?.fetched >= record.data.fetched)) record = disk
      if (!due(record, Date.now(), lead)) return record
    }
    if (!active()) throw new Error('Cache invalidated')
    let next, failure
    try {
      next = { data: await load(record?.data) }
    } catch (error) {
      // Persist only retry metadata and the unmodified last observation.
      // Never publish error text, nor extend a failed snapshot's expiry.
      const backoff = Math.min((record?.backoff ?? retry / 2) * 2, retry * 8)
      next = { data: record?.data, backoff, retryAt: Date.now() + backoff }
      if (error instanceof Throttled) next.throttled = true
      failure = error
    }
    if (file && active()) published = await publish(store, file, next.data && !failure ? next.data : next).catch(storageError)
    if (failure) next.error = failure
    return next
  } finally {
    if (file) await release(store, file, published).catch(storageError)
  }
}

// One flight per cache, shared by readers and the background refresh. Readers
// may still use a fresh snapshot while its replacement is being prepared.
export function createCache(name, load, { stale, quality, defer, retry = 30_000 } = {}) {
  if (!slots.has(name)) throw new RangeError('Unknown snapshot')
  const state = () => slots.get(name).get(get)
  function due(record, now, lead) {
    return !fresh(record?.data, now, lead) && !(record?.retryAt > now) && !defer?.(record?.data, now)
  }
  async function get(lead = 0) {
    const slot = slots.get(name)
    if (purging && paid.includes(name)) throw new Error('Cache invalidated')
    let entry = slot.get(get)
    if (!entry) {
      entry = {}
      slot.set(get, entry)
    }
    const now = Date.now()
    if (fresh(entry.record?.data, now, lead)) return entry.current
    if (!entry.pending && due(entry.record, now, lead)) {
      const active = () => slots.get(name) === slot
      entry.pending = refresh(name, load, entry.record, lead, retry, active, due)
        .then((record) => {
          if (!active()) throw new Error('Cache invalidated')
          entry.record = record
          if (record.data !== entry.current?.data) entry.current = { data: record.data }
        })
        .finally(() => { entry.pending = undefined })
    }
    if (entry.pending) await entry.pending
    const { data, error, throttled, retryAt } = entry.record
    const time = Date.now()
    if (fresh(data, time) || (data && data.fetched <= time && stale?.(data, time))) return entry.current
    if (throttled) throw new Throttled(Math.max(retryAt - time, (error?.retryAfter ?? 0) * 1000))
    throw error ?? new Error('Snapshot unavailable')
  }
  get.due = (lead) => {
    const entry = state()
    return !entry?.pending && due(entry?.record, Date.now(), lead)
  }
  get.health = () => {
    const entry = state()
    const data = entry?.record?.data
    if (!data) return { status: entry?.pending ? 'warming' : entry ? 'down' : 'disabled' }
    const now = Date.now()
    const status = fresh(data, now) ? quality?.(data, now) ?? 'fresh'
      : data.fetched <= now && stale?.(data, now) ? 'stale' : 'down'
    return { status, fetched: data.fetched, expires: data.expires }
  }
  return get
}
