import { mintFor } from '../lib/chain.js'
import { streamLimit } from '../lib/capacity.js'
import { usage } from '../lib/usage.js'
import { analystAvailable, guard, throttle, Throttled } from '../lib/guard.js'

// One OnchainSimpleTokenPrice channel for all visible detail dialogs. The entire
// fixed universe fits within CoinGecko's 100-token per-channel limit.
const identifier = JSON.stringify({ channel: 'OnchainSimpleTokenPrice' })
const feeds = new Map()
let socket, handshake, reconnect, heartbeat
let subscribed = false
let retryDelay = 1000

const stats = { active: 0, peak: 0, connections: 0, frames: 0, limited: 0, slow: 0 }
export function streamStats() {
  return { ...stats, limit: streamLimit, mints: feeds.size, subscribed }
}

const event = (data) => `data: ${JSON.stringify(data)}\n\n`
function write(res, frame) {
  if (!res.write(frame)) {
    stats.slow++
    res.destroy()
  }
}

function publish(feed, frame) {
  if (feed.last === frame) return
  feed.last = frame
  for (const res of feed.clients) write(res, frame)
}

function status(state) {
  const frame = event({ state })
  for (const feed of feeds.values()) publish(feed, frame)
}

function change(action, mints) {
  const addresses = mints.map((mint) => `solana:${mint}`)
  const data = JSON.stringify({ 'network_id:token_addresses': addresses, action })
  socket.send(JSON.stringify({ command: 'message', identifier, data }))
}

function disconnect() {
  clearTimeout(handshake)
  subscribed = false
  const old = socket
  socket = null
  old?.close()
}

function retry() {
  disconnect()
  status('retrying')
  reconnect = setTimeout(connect, retryDelay)
  retryDelay = Math.min(30_000, retryDelay * 2)
}

function deny() {
  disconnect()
  status('denied')
  for (const { clients } of feeds.values()) {
    for (const client of clients) client.end()
  }
}

function receive(frame) {
  if (frame.type === 'welcome') {
    socket.send(JSON.stringify({ command: 'subscribe', identifier }))
  } else if (frame.type === 'confirm_subscription' && frame.identifier === identifier) {
    clearTimeout(handshake)
    subscribed = true
    change('set_tokens', [...feeds.keys()])
    status('waiting')
  } else if (frame.type === 'reject_subscription' || frame.code >= 4000 || (frame.code >= 400 && frame.code < 600)) {
    // Never forward provider messages, which can include connection details.
    deny()
  } else if (frame.c === 'G1' && frame.n === 'solana') {
    if (!analystAvailable()) return deny()
    const feed = feeds.get(frame.ta)
    if (!feed || !Number.isFinite(frame.p) || frame.p <= 0 || !Number.isInteger(frame.t)) return
    const updated = frame.t * 1000
    if (updated < feed.updated || updated <= 0 || updated > Date.now() + 5000) return
    feed.updated = updated
    retryDelay = 1000
    publish(feed, event({ price: frame.p, updated }))
  }
}

function connect() {
  reconnect = null
  if (!analystAvailable()) return deny()
  try {
    guard.check('frames')
    guard.check('connections')
    if (!usage().reserveStreamCredit()) return deny()
    guard.consume('connections')
  } catch (error) {
    if (error instanceof Throttled) return deny()
    throw error
  }
  // Node's native WHATWG WebSocket fails the handshake on redirects.
  const url = new URL('wss://stream.coingecko.com/v1')
  url.searchParams.set('x_cg_pro_api_key', process.env.COINGECKO_PRO_API_KEY)
  const ws = new WebSocket(url)
  stats.connections++
  let framesLeft = 10
  socket = ws
  handshake = setTimeout(retry, 12_000)
  ws.onmessage = ({ data }) => {
    if (socket !== ws) return
    stats.frames++
    try {
      // Charge provider messages once, not per downstream listener. Close at
      // the cap, even if the peer sends only pings or malformed messages.
      guard.consume('frames')
      guard.check('frames')
      if (typeof data !== 'string' || data.length > 65536) return deny()
      receive(JSON.parse(data))
      if (--framesLeft === 0 && socket === ws) {
        if (!usage().reserveStreamCredit()) return deny()
        framesLeft = 10
      }
    } catch (error) {
      if (error instanceof Throttled) return deny()
      retry()
    }
  }
  ws.onerror = ws.onclose = () => {
    if (socket === ws) retry()
  }
}

function leave(mint, feed, res) {
  feed.clients.delete(res)
  if (feed.clients.size) return
  feeds.delete(mint)
  if (feeds.size) {
    if (subscribed && socket.readyState === WebSocket.OPEN) change('unset_tokens', [mint])
    return
  }
  clearInterval(heartbeat)
  heartbeat = null
  clearTimeout(reconnect)
  reconnect = null
  retryDelay = 1000
  disconnect()
}

export default function stream(req, res) {
  const params = guard.enter(req, res, 'stream')
  if (!params) return
  const mint = mintFor(params.get('id'))
  if (!mint) return res.writeHead(400).end()
  let release
  if (analystAvailable() && typeof WebSocket === 'function') {
    try {
      if (!socket && !reconnect) guard.check('connections')
      release = guard.openStream(req)
    } catch (error) {
      if (!throttle(res, error)) throw error
      stats.limited++
      return
    }
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
  })
  if (!release) {
    write(res, event({ state: 'disabled' }))
    return res.end()
  }
  let feed = feeds.get(mint)
  if (!feed) {
    feed = { clients: new Set(), updated: 0, last: event({ state: subscribed ? 'waiting' : 'connecting' }) }
    feeds.set(mint, feed)
    if (subscribed && socket.readyState === WebSocket.OPEN) change('set_tokens', [mint])
  }
  feed.clients.add(res)
  stats.peak = Math.max(stats.peak, ++stats.active)
  const expiry = setTimeout(() => {
    // Terminal state stops EventSource from silently reopening indefinitely.
    write(res, event({ state: 'denied' }))
    res.end()
  }, Math.min(10 * 60_000, usage().expiry - Date.now()))
  res.once('close', () => {
    stats.active--
    clearTimeout(expiry)
    release()
    leave(mint, feed, res)
  })
  write(res, feed.last)
  if (!socket && !reconnect) connect()
  if (!heartbeat) {
    heartbeat = setInterval(() => {
      if (!analystAvailable()) return deny()
      for (const { clients } of feeds.values()) {
        for (const client of clients) write(client, ': keepalive\n\n')
      }
    }, 15_000)
  }
}
