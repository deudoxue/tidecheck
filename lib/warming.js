import { marketSource } from '../api/market.js'
import { historySource } from '../api/history.js'
import { liquiditySource } from '../api/liquidity.js'
import { purgePaidCache } from './cache.js'
import { day } from './calendar.js'
import { usage } from './usage.js'

export { purgePaidCache }

export function sourceHealth() {
  return {
    market: marketSource.health(),
    history: historySource.health(),
    liquidity: liquiditySource.health(),
  }
}

// Ten seconds of headroom keeps a healthy three-call quote refresh within
// its 900-call rolling daily budget. Never ask for tomorrow's UTC close early.
const lead = 10_000

export function startWarming() {
  const until = usage().expiry
  let timer, expiry, stopped = false

  async function warm() {
    const now = Date.now()
    if (now >= until || !process.env.COINGECKO_PRO_API_KEY) return
    // Get first-paint quotes out before either bulk job. Demand reads do
    // not enter this queue; each source has its own flight and cooldown.
    await marketSource.warm(Math.min(lead, until - now - 1)).catch(() => {})
    const start = Date.now()
    if (stopped || start >= until || !process.env.COINGECKO_PRO_API_KEY) return
    const dailyLead = start % day + lead < day ? lead : 0
    await Promise.allSettled([historySource.warm(dailyLead), liquiditySource.warm(dailyLead)])
  }

  function expire() {
    const remaining = until - Date.now()
    if (remaining > 0) {
      expiry = setTimeout(expire, Math.min(remaining, day)).unref()
      return
    }
    clearInterval(timer)
    purgePaidCache().catch(() => {
      console.warn('Analyst cache removal failed')
      if (!stopped) expiry = setTimeout(expire, 60_000).unref()
    })
  }

  // Retention is independent of warming, temporary cooldowns or lost credits.
  expire()
  if (Date.now() < until && process.env.COINGECKO_PRO_API_KEY && process.env.TIDECHECK_PREWARM !== '0') {
    warm()
    timer = setInterval(warm, lead).unref()
  }
  return () => {
    stopped = true
    clearInterval(timer)
    clearTimeout(expiry)
  }
}
