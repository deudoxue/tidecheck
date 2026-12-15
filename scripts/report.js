import { parseView, permalink, reportText, research, withLiquidity } from '../src/research.js'
import { joinHistory, longWindow } from '../lib/calendar.js'

// Reuse an already running deployment's caches; no API credentials in scheduled jobs.
const address = process.argv[2] ?? 'http://127.0.0.1:5173/'
const view = parseView(address)
async function read(path) {
  const response = await fetch(new URL(path, address), { signal: AbortSignal.timeout(25_000) })
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`)
  return response.json()
}
try {
  const data = await read('/api/market?part=hourly')
  if (Date.now() - data.fetched > 600_000) throw new Error('Stale market snapshot; not publishing')
  const [pools, history] = await Promise.all([
    read('/api/liquidity').catch((error) => {
      console.error(`TVL history unavailable: ${error.message}`)
      return null
    }),
    data.pro ? read('/api/history').then(daily => {
      if (daily.expires <= Date.now()) throw new Error('UTC closes are stale')
      return daily
    }).catch(error => {
      if (longWindow(view.period)) throw error
      console.error(`UTC closes unavailable: ${error.message}. Using approximate hourly prices.`)
      return null
    }) : null,
  ])
  const study = research(joinHistory(data, history), view)
  if (!study) throw new Error('No available tokens match this selection')
  console.log(reportText(withLiquidity(study, pools), data, permalink(address, view)))
} catch (error) {
  console.error('Report failed:', error.message)
  process.exitCode = 1
}
