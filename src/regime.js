import { day, windowDays } from '../lib/calendar.js'
import { classifyRegime, regimeRules } from './intelligence.js'

const positive = (n) => Number.isFinite(n) && n > 0
const change = (prices, end, days) => (prices[end] / prices[end - days] - 1) * 100

// Each variant changes just one rule on exactly the same set of observed days.
const variants = [
  ['move', 0.25, 1],
  ['participation', 0.5, 0.7],
  ['concentration', 0.4, 0.6],
].map(([key, low, high]) => ({
  key,
  low: { ...regimeRules, [key]: low },
  high: { ...regimeRules, [key]: high },
}))

// Use the selection before filtering for *today's* return. Only the observed
// prefix can affect a label. A gap restarts the consecutive-close count.
export function regimeStudy(universe, sol, period) {
  const days = windowDays(period)
  const length = sol.daily.length
  const series = []
  for (const { daily, dailyEnd } of universe) {
    if (daily && dailyEnd === sol.dailyEnd)
      series.push({ daily, offset: daily.length - length, streak: 0 })
  }
  const timeline = []
  const frequency = {}
  for (const label of ['rally', 'concentrated', 'decline', 'mixed'])
    frequency[label] = { days: 0, runs: 0, longest: 0 }
  const sensitivity = variants.map(({ key, low, high }) => ({ key, low, high, lowerChanges: 0, higherChanges: 0 }))
  let solStreak = 0, classified = 0, switches = 0, paired = 0, before = 0, after = 0

  for (let i = 0; i < length; i++) {
    solStreak = positive(sol.daily[i]) ? solStreak + 1 : 0
    const benchmark = solStreak > days ? change(sol.daily, i, days) : null
    const previous = timeline.at(-1)
    const followUp = previous?.from && benchmark != null
    let sum = 0, count = 0, up = 0, down = 0, wins = 0, gross = 0, biggest = 0
    let common = 0, beforeWins = 0, afterWins = 0
    for (const token of series) {
      const end = i + token.offset
      token.streak = positive(token.daily[end]) ? token.streak + 1 : 0
      if (benchmark == null || token.streak <= days) continue
      const value = change(token.daily, end, days)
      count++
      sum += value
      if (value > 0) {
        up++
        gross += value
        biggest = Math.max(biggest, value)
      } else if (value < 0) down++
      if (value > benchmark) wins++

      // Only after t+1 has closed: match the same tokens across the trailing
      // windows at t-1, t (switch) and t+1. Never feed this subset into labels.
      if (followUp && token.streak >= days + 3) {
        common++
        if (change(token.daily, end - 2, days) > timeline.at(-2).benchmark) beforeWins++
        if (value > benchmark) afterWins++
      }
    }
    if (i < days) continue
    if (common >= 5) {
      previous.pair = { count: common, before: 100 * beforeWins / common, after: 100 * afterWins / common }
      before += previous.pair.before
      after += previous.pair.after
      paired++
    }
    const point = {
      time: sol.dailyEnd - (length - 1 - i) * day,
      count, up, down, wins, benchmark,
      basket: count ? sum / count : null,
      leaderShare: gross ? biggest / gross : 0,
    }
    const label = classifyRegime(point)
    point.label = label
    timeline.push(point)
    if (!label) continue

    classified++
    const row = frequency[label]
    row.days++
    if (label === previous?.label) point.run = previous.run + 1
    else {
      point.run = 1
      row.runs++
      if (previous?.label) {
        point.from = previous.label
        switches++
      }
    }
    row.longest = Math.max(row.longest, point.run)
    for (const variant of sensitivity) {
      if (classifyRegime(point, variant.low) !== label) variant.lowerChanges++
      if (classifyRegime(point, variant.high) !== label) variant.higherChanges++
    }
  }
  return {
    timeline, classified, frequency, sensitivity, switches, paired,
    before: paired ? before / paired : null,
    after: paired ? after / paired : null,
  }
}
