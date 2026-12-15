import positions from './coins.json'

// The 8 × 8 sheet is keyed by CoinGecko ID, not response order or ticker.
export function Coin({ id }) {
  const position = positions[id]
  const x = ((position % 8) * 100) / 7
  const y = (Math.floor(position / 8) * 100) / 7
  return <span className="coin" aria-hidden="true" style={{ backgroundPosition: `${x}% ${y}%` }} />
}
