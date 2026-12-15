export const day = 86_400_000
export const periods = ['24H', '7D', '30D', '90D']
export const longWindow = (period) => period === '30D' || period === '90D'
export const windowDays = (period) => (period === '24H' ? 1 : Number.parseInt(period, 10))

// Ignore the floating last price returned after the final UTC sample.
export function calendarPrices(points, end) {
  const prices = Array(181).fill(null)
  for (const [time, price] of points) {
    const index = 180 - (end - time) / day
    if (Number.isInteger(index) && index >= 0 && index <= 180 && Number.isFinite(price) && price > 0)
      prices[index] = price
  }
  return prices
}

export function joinHistory(data, history) {
  if (!history) return data
  function attach(t, id) {
    const daily = history.prices[id]
    const row = { ...t, daily, dailyEnd: history.end }
    for (const period of ['30D', '90D']) {
      const days = windowDays(period)
      if (daily?.length > days && daily.slice(-days - 1).every((n) => n > 0))
        row[period] = (daily.at(-1) / daily.at(-1 - days) - 1) * 100
    }
    return row
  }
  return { ...data, sol: attach(data.sol, 'solana'), tokens: data.tokens.map((t) => attach(t, t.id)) }
}
