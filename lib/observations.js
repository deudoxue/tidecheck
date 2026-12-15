import { promisify } from 'node:util'
import { deflateRaw, inflateRaw } from 'node:zlib'
import { updateArchive } from './cache.js'
import { day } from './calendar.js'

const pack = promisify(deflateRaw)
const unpack = promisify(inflateRaw)
const horizon = 180
const quote = ({ updated, price, '24H': daily, '7D': weekly }) => ({ updated, price, '24H': daily, '7D': weekly })

// Keep the actual membership, symbols and classifications from each observation.
// A later universe edit must not silently rewrite earlier samples.
export async function archiveDay(data) {
  const stamp = Math.floor(data.fetched / day)
  let observations
  await updateArchive(data.pro, async previous => {
    observations = previous
      ? JSON.parse(await unpack(Buffer.from(previous.payload, 'base64'), { maxOutputLength: 8 * 1024 * 1024 }))
      : []
    if (observations.length && Math.floor(observations.at(-1).fetched / day) >= stamp) return previous
    observations = observations.filter(row => Math.floor(row.fetched / day) > stamp - horizon)
    observations.push({
      fetched: data.fetched,
      sol: quote(data.sol),
      tokens: data.tokens.map(t => ({ id: t.id, symbol: t.symbol, sector: t.sector, reserve: t.reserve, ...quote(t) })),
    })
    const payload = await pack(JSON.stringify(observations))
    return { payload: payload.toString('base64') }
  })
  return observations
}
