import { useId, useState } from 'preact/compat'
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronDown } from 'lucide-preact'
import { compact, pct, usd } from './analytics.js'
import { Coin } from './Coin.jsx'
import { Skeleton } from './Skeleton.jsx'
import './liquidity.css'

function Move({ value }) {
  return <b className={value > 0 ? 'green' : value < 0 ? 'red' : ''}>{pct(value)}</b>
}

function Asset({ token, onToken }) {
  return (
    <button onClick={() => onToken(token.id)} aria-label={`View ${token.symbol} details`} aria-haspopup="dialog">
      <Coin id={token.id} />
      {token.symbol}
    </button>
  )
}

function Group({ count, example, onToken, children }) {
  return (
    <div className="liq-group">
      <h3>
        {children} <span className="badge">{count}</span>
      </h3>
      {example ? (
        <div className="liq-example">
          <Asset token={example.token} onToken={onToken} />
          <span>Price <Move value={example.price} /></span>
          <span>TVL <Move value={example.tvl} /></span>
        </div>
      ) : (
        <p>No matches</p>
      )}
    </div>
  )
}

function PoolValue({ before, after, tvl }) {
  const amounts = `${usd(before)} → ${usd(after)}`
  return (
    <details>
      <summary title={amounts} aria-description="Expand for full TVL amounts">
        <small>{compact(before)} → {compact(after)}</small> <Move value={tvl} />
      </summary>
      {amounts}
    </details>
  )
}

function Comparisons({ rows, onToken }) {
  return (
    <div className="liq-list" role="table" aria-label="Raydium pool comparisons">
      <div className="liq-row liq-head" role="row">
        <span role="columnheader">Token</span>
        <span role="columnheader">Raydium pool</span>
        <span role="columnheader">Price</span>
        <span role="columnheader">Pool TVL</span>
      </div>
      {rows.map(({ token, pool, open, close, before, after, price, tvl }) => (
        <div key={token.mint} className="liq-row" role="row">
          <div role="rowheader"><Asset token={token} onToken={onToken} /></div>
          <div role="cell">
            <a
              href={`https://www.geckoterminal.com/solana/pools/${pool.address}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`${token.symbol}/${pool.quote} pool on GeckoTerminal`}
            >
              {token.symbol}/{pool.quote} <ArrowUpRight />
            </a>
          </div>
          <span role="cell">
            <small>{usd(open)} → {usd(close)}</small> <Move value={price} />
          </span>
          <div role="cell"><PoolValue before={before} after={after} tvl={tvl} /></div>
        </div>
      ))}
    </div>
  )
}

export function Liquidity({ scan, loading, retry, onToken }) {
  const [expanded, setExpanded] = useState(false)
  const comparisons = useId()
  const { rows, total, up, down } = scan
  const count = rows.length
  const example = (direction) => rows.find((row) => row.direction === direction)
  return (
    <section className="panel liquidity">
      <div className="between liq-title">
        <h2>
          Liquidity divergence
          {count > 0 && <span className="badge">{count}/{total} compared</span>}
        </h2>
        {scan.window}
      </div>
      {!count && loading ? (
        <Skeleton compact>Loading Raydium pool history…</Skeleton>
      ) : !count ? (
        <p role="status">
          {scan.summary}
          {retry && <button onClick={retry}>Retry</button>}
        </p>
      ) : (
        <>
          <div className="liq-groups">
            <Group count={up} example={example(1)} onToken={onToken}>
              Price <ArrowUp className="green" aria-label="up" /> TVL <ArrowDown className="red" aria-label="down" />
            </Group>
            <Group count={down} example={example(-1)} onToken={onToken}>
              Price <ArrowDown className="red" aria-label="down" /> TVL <ArrowUp className="green" aria-label="up" />
            </Group>
            <Group count={count - up - down} example={example(0)} onToken={onToken}>
              Together or flat
            </Group>
          </div>
          <div className="between liq-note">
            <p>
              Largest gap per group. {scan.exact ? 'CoinGecko UTC closes' : 'Approximate hourly CoinGecko prices'} vs. one Raydium pool per token.
              USD TVL includes both assets and does not measure net deposits.
            </p>
            <button aria-expanded={expanded} aria-controls={comparisons} onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Hide comparisons' : 'All comparisons'} <ChevronDown />
            </button>
          </div>
          <div id={comparisons} hidden={!expanded}>
            {expanded && <Comparisons rows={rows} onToken={onToken} />}
          </div>
        </>
      )}
    </section>
  )
}
