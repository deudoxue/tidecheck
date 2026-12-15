import { useState } from 'preact/compat'
import { ArrowUpRight, ChevronRight } from 'lucide-preact'
import overview from './examples/overview.png'
import history from './examples/history.png'
import discovery from './examples/discover.png'
import pool from './examples/pool.png'
import report from './examples/report.png'
import './guide.css'

// Real past editions, never inputs to a calculation, alert, export or price feed.
const cases = {
  breadth: {
    label: 'Breadth', image: overview, action: 'Compare 7D returns',
    question: 'Did one token carry the week?',
    finding: '37 of 60 tokens beat SOL. Even without STAR, the equal-weight basket returned -7.10% versus -8.53% for SOL. The lead survived its most influential omission.',
  },
  history: {
    label: 'History', image: history, action: 'Inspect 90D history', analyst: true,
    question: 'Can outperformance still mean a loss?',
    finding: 'Over 90 days the reserve-weighted basket lost 38.29%, while SOL lost 42.35% (+4.06 pp). Compare consecutive windows at the same UTC close. The Raydium check covers a separate 24 hours.',
  },
  discover: {
    label: 'Discover', image: discovery, action: 'Explore pools', analyst: true,
    question: 'Which pools deserve a closer look?',
    finding: 'The $500K liquidity filter surfaced tracked pools across Raydium and Meteora — ACT/SOL, TRUMP/USDC and USELESS/SOL. Discovery goes beyond the basket. A tracked match uses the mint, not just the ticker.',
  },
  pool: {
    label: 'Onchain', image: pool, action: 'Inspect Jupiter', analyst: true,
    question: 'Is the global price a Solana execution price?',
    finding: 'JUP’s global price and Solana DEX pool quoted $0.1819 (-0.02% gap at separate instants), backed by $3.05M in Solana token reserves. Compare 4H candles, top addresses and 100 sampled swaps. This is not an executable spread.',
  },
  report: {
    label: 'Studio', image: report, action: 'Open Research Studio',
    question: 'What could a writer publish?',
    finding: 'Two of fourteen DeFi tokens beat SOL over 30 days (-24.38% reserve-weighted vs -20.49% for SOL). This card preserves its original close and source. In Studio, choose a daily recap, weekly note or thread for your current selection.',
  },
}

export default function ResearchGuide({ initial, available, pro, hasJupiter, hasStudy, run }) {
  const [id, setId] = useState(initial)
  const example = cases[id]
  const restricted = example.analyst && !pro
  const ready = available && (id !== 'pool' || hasJupiter) && (id !== 'report' || hasStudy)
  return (
    <div className="research-guide">
      <p>Start with breadth, test the result against history, inspect a pool, then turn the evidence into a report. Open a current view or browse all five examples.</p>
      <div role="group" aria-label="Research examples">
        {Object.entries(cases).map(([key, item]) => (
          <button key={key} aria-pressed={id === key} onClick={() => setId(key)}>{item.label}</button>
        ))}
      </div>
      <article aria-live="polite">
        <small>Historical example · 15 Dec 2026 · Not live</small>
        <h3>{example.question}</h3>
        <p>{example.finding}</p>
      </article>
      <div className="between">
        <a href={example.image} target="_blank" rel="noreferrer">Full size <ArrowUpRight /></a>
        {ready && !restricted ? (
          <button className="secondary" onClick={() => run(id)}>{example.action} <ChevronRight /></button>
        ) : <span>{restricted ? 'Live view needs Analyst access on the server.' : 'Current data not verified.'}</span>}
      </div>
      <img key={id} src={example.image} alt={`Archived Tidecheck ${example.label} view: ${example.question}`} />
      <small>Powered by <a href="https://www.coingecko.com/en/api/" target="_blank" rel="noreferrer">CoinGecko API</a>
        {id === 'history' && <> · Pool TVL: <a href="https://raydium.io" target="_blank" rel="noreferrer">Raydium</a></>}
      </small>
    </div>
  )
}
