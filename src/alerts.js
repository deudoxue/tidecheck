const marketTTL = 5 * 60_000
const maxGap = marketTTL + 60_000 // Allow the scheduled refresh time to arrive.
const day = 86_400_000

export function breadthScope({ period, sector, weight, basket }) {
  return [period, sector, weight, basket ? basket.toSorted().join(', ') : 'Full market'].join(' · ')
}

export function alertValue(metric, value) {
  return metric === 'price' ? `$${value}` : `${+value.toPrecision(8)}%`
}

export function alertLabel(rule) {
  const metric = rule.metric === 'price' ? 'price' : '24h change'
  const name = rule.metric === 'breadth' ? 'Breadth' : `${rule.symbol} ${metric}`
  const level = rule.metric === 'price' ? `$${rule.level}` : `${rule.level}%`
  return `${name} ${rule.up ? '≥' : '≤'} ${level}`
}

function quoteTime(token, fetched) {
  if (!token) return NaN
  return token.updated === undefined ? fetched : Date.parse(token.updated)
}

export function observation(rule, { data, stats, view }, now = Date.now()) {
  const fetched = data?.fetched
  if (!Number.isFinite(fetched) || now < fetched || now - fetched >= marketTTL) return null
  if (rule.metric !== 'breadth') {
    const token = rule.token === 'solana' ? data.sol : data.tokens.find((t) => t.id === rule.token)
    const at = quoteTime(token, fetched)
    if (!Number.isFinite(at) || at > fetched || now - at > marketTTL) return null
    const value = rule.metric === 'price' ? token.price : token['24H']
    return Number.isFinite(value) ? { value, fetched, at } : null
  }
  if (!stats?.all.total || rule.scope !== breadthScope(view)) return null
  const { wins, total } = stats.all
  const daily = view.period === '30D' || view.period === '90D'
  const at = daily ? stats.times?.at(-1) : fetched
  if (daily && at !== Math.floor(now / day) * day) return null
  // A missing constituent can move breadth even with no change in returns.
  const coverage = stats.rows ? stats.rows.map((row) => row.id).sort().join(',') : total
  return { value: (100 * wins) / total, fetched, at, coverage }
}

// Baselines belong to this open tab and rule revision, never to stored settings.
export function checkAlerts(rules, previous, context, now = Date.now()) {
  const readings = new Map()
  let next = rules
  for (const [index, rule] of rules.entries()) {
    if (rule.hit) continue
    const prior = previous.get(rule)
    const sample = observation(rule, context, now)
    if (!sample) {
      // Quotes and history load separately. Keep the last reading during a short
      // loading gap, but never carry breadth across a view change.
      const pending = rule.metric === 'breadth'
        ? !context.stats && rule.scope === breadthScope(context.view)
        : !context.data
      if (pending && prior && now - prior.fetched <= maxGap) readings.set(rule, prior)
      continue
    }
    if (prior && (sample.fetched <= prior.fetched || sample.at < prior.at ||
      (rule.metric !== 'breadth' && sample.at === prior.at))) {
      readings.set(rule, prior)
      continue
    }
    if (
      prior && now - prior.fetched <= maxGap && sample.at > prior.at &&
      sample.coverage === prior.coverage &&
      (rule.up
        ? prior.value < rule.level && sample.value >= rule.level
        : prior.value > rule.level && sample.value <= rule.level)
    ) {
      if (next === rules) next = rules.slice()
      next[index] = { ...rule, hit: { value: sample.value, time: sample.fetched, unread: true } }
    } else {
      readings.set(rule, sample)
    }
  }
  return { rules: next, readings }
}
