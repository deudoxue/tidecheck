import { createHash } from 'node:crypto'
import { gzip } from 'node:zlib'
import { promisify } from 'node:util'

const compress = promisify(gzip)

// Encode each upstream snapshot only once, even for concurrent requests.
export async function encodeSnapshot(value) {
  const body = Buffer.from(JSON.stringify(value))
  const tag = createHash('sha256').update(body).digest('base64url')
  return { body, gzip: await compress(body), etag: `W/"${tag}"` }
}

export function sendSnapshot(req, res, snapshot, expires) {
  const seconds = Math.max(0, Math.floor((expires - Date.now()) / 1000))
  res.setHeader(
    'Cache-Control',
    seconds ? `public, max-age=${Math.min(seconds, 30)}, s-maxage=${seconds}` : 'no-cache',
  )
  res.setHeader('Vary', [res.getHeader('Vary'), 'Accept-Encoding'].filter(Boolean).join(', '))
  res.setHeader('ETag', snapshot.etag)
  if (req.headers['if-none-match'] === snapshot.etag) return res.writeHead(304).end()

  const encodings = req.headers['accept-encoding'] ?? ''
  const acceptsGzip = encodings.split(',').some((item) => {
    const [encoding, quality] = item
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/)
    return encoding === 'gzip' && (quality === undefined || Number(quality) > 0)
  })
  if (acceptsGzip) res.setHeader('Content-Encoding', 'gzip')
  res.end(acceptsGzip ? snapshot.gzip : snapshot.body)
}
