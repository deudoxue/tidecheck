import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { request as forward } from 'node:http'
import { createServer, request } from 'node:https'
import { createServer as reserve } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const host = '127.0.0.1'
const source = (path) => new URL('../' + path, import.meta.url)

async function listen(server) {
  server.listen(0, host)
  await once(server, 'listening')
  return server.address().port
}

async function start(t, cwd, settings) {
  const socket = reserve()
  const port = await listen(socket)
  await new Promise((resolve) => socket.close(resolve))
  const child = spawn(process.execPath, [fileURLToPath(source('server.js'))], {
    cwd, stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      HOST: host, PORT: port, TIDECHECK_PREWARM: '0', TIDECHECK_DAILY_CALLS: '0',
      TIDECHECK_CACHE_DIR: join(cwd, '..', 'cache'), TIDECHECK_CONTACT: 'team@example.org', ...settings,
    },
  })
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode) return
    const done = once(child, 'exit')
    child.kill()
    await done
  })
  const output = createInterface({ input: child.stdout })
  const [line] = await once(output, 'line', { signal: AbortSignal.timeout(5000) })
  assert.match(line, /^Tidecheck ready:/)
  return port
}

function visit(port, ca, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const client = request({ host, port, ca, servername: 'localhost', path, headers,
      agent: false, signal: AbortSignal.timeout(4000) }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { body += chunk })
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    client.on('error', reject).end()
  })
}

test('production HTTPS and TLS-terminating reverse proxy', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tide-https-'))
  const cwd = join(root, 'app')
  try {
    // npm test precedes the Vite build. Only the real shell and public assets are needed here.
    await mkdir(join(cwd, 'dist/assets'), { recursive: true })
    for (const file of ['index.html', 'coins.webp', 'tide.svg']) {
      await copyFile(source(file === 'index.html' ? file : `public/${file}`), join(cwd, 'dist', file))
    }
    const key = join(root, 'key.pem'), cert = join(root, 'cert.pem')
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore', timeout: 5000 })
    const ca = await readFile(cert)
    await t.test('direct TLS ignores client forwarding claims and rejects a foreign Host', async (t) => {
      const port = await start(t, cwd, { TIDECHECK_TLS_CERT: cert, TIDECHECK_TLS_KEY: key })
      const claims = { 'x-forwarded-proto': 'http', 'x-forwarded-for': '192.0.2.1', 'x-forwarded-host': 'other.test' }
      const page = await visit(port, ca, '/', claims)
      assert.equal(page.status, 200)
      assert.match(page.headers['strict-transport-security'], /max-age=[1-9]/)
      assert.ok(page.body.includes(`rel="canonical" href="https://${host}:${port}/`))
      assert.equal((await visit(port, ca, '/', { ...claims, host: 'other.test' })).status, 400)
    })

    await t.test('one trusted TLS hop overwrites spoofed headers and preserves same-origin checks', async (t) => {
      let backend
      const proxy = createServer({ key: await readFile(key), cert: ca }, (req, res) => {
        const headers = { ...req.headers, host: `${host}:${backend}`,
          'x-forwarded-proto': 'https', 'x-forwarded-for': req.socket.remoteAddress }
        const upstream = forward({ host, port: backend, path: req.url, headers }, (reply) => {
          res.writeHead(reply.statusCode, reply.headers)
          reply.pipe(res)
        })
        upstream.on('error', () => res.writeHead(502).end()).end()
      })
      const port = await listen(proxy)
      t.after(() => proxy.close())
      const origin = `https://localhost:${port}`
      backend = await start(t, cwd, { TIDECHECK_PROXY: host, TIDECHECK_ORIGIN: origin })
      const page = await visit(port, ca, '/', { 'x-forwarded-for': '192.0.2.1, 192.0.2.2', 'x-forwarded-proto': 'http' })
      assert.equal(page.status, 200)
      assert.ok(page.body.includes(`rel="canonical" href="${origin}/`))
      assert.match(page.headers['strict-transport-security'], /max-age=[1-9]/)
      // Invalid query deliberately stops before any provider access, after the origin gate.
      const path = '/api/market?part=invalid'
      assert.equal((await visit(port, ca, path, { origin })).status, 400)
      assert.equal((await visit(port, ca, path, { origin: 'https://other.test' })).status, 403)
      for (const [scheme, client] of [['http', '192.0.2.1'], ['https', '192.0.2.1, 192.0.2.2']]) {
        const res = await fetch(`http://${host}:${backend}/healthz`, { signal: AbortSignal.timeout(3000),
          headers: { 'x-forwarded-proto': scheme, 'x-forwarded-for': client } })
        assert.equal(res.status, 400)
        await res.body.cancel()
      }
    })

    await t.test('managed private proxy mode supports platform healthchecks and enforces HTTPS host', async (t) => {
      const origin = 'https://tidecheck.up.railway.app'
      const backend = await start(t, cwd, { TIDECHECK_PROXY: 'private', TIDECHECK_ORIGIN: origin })
      const probe = await fetch(`http://${host}:${backend}/healthz`, { signal: AbortSignal.timeout(3000) })
      assert.equal(probe.status, 200)
      assert.equal((await probe.json()).status, 'ok')

      const ok = await fetch(`http://${host}:${backend}/`, {
        signal: AbortSignal.timeout(3000),
        headers: {
          'x-forwarded-host': 'tidecheck.up.railway.app',
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '198.51.100.1, 203.0.113.10',
        },
      })
      assert.equal(ok.status, 200)
      assert.match(ok.headers.get('strict-transport-security') || '', /max-age=[1-9]/)
      assert.ok((await ok.text()).includes(`rel="canonical" href="${origin}/`))

      const badHost = await fetch(`http://${host}:${backend}/`, {
        signal: AbortSignal.timeout(3000),
        headers: { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.10' },
      })
      assert.equal(badHost.status, 400)
      await badHost.body.cancel()

      const badOrigin = await fetch(`http://${host}:${backend}/api/market?part=invalid`, {
        signal: AbortSignal.timeout(3000),
        headers: {
          origin: 'https://evil.example',
          'x-forwarded-host': 'tidecheck.up.railway.app',
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '203.0.113.10',
        },
      })
      assert.equal(badOrigin.status, 403)
      await badOrigin.body.cancel()
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
