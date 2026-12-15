import { useEffect, useRef, useState } from 'preact/compat'
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Radio, RefreshCw } from 'lucide-preact'
import { maxPage, minimums, rankings } from '../lib/chain.js'
import { ExtendedBasket } from './Extended.jsx'
import { compact, pct, stamp, time, usd } from './analytics.js'
import { Skeleton } from './Skeleton.jsx'
import { useSnapshot } from './useSnapshot.js'
import './chain.css'

const flowUrl = (id) => `/api/chain?id=${encodeURIComponent(id)}`
const seconds = (date) => new Date(date).toISOString().slice(11, 19)
const percentage = (value) => `${value.toFixed(2)}%`
const count = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

function age(at, now) {
  if (!at || at > now) return '—'
  const minutes = (now - at) / 60_000
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${Math.floor(minutes)}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 1440)}d`
}

function Ratio({ left, right, holders = false }) {
  if (!(left + right > 0)) return null
  return (
    <div className={holders ? 'chain-ratio chain-supply' : 'chain-ratio'} aria-hidden="true">
      <div style={{ width: `${(100 * left) / (left + right)}%` }} />
    </div>
  )
}

function Metric({ label, children, className }) {
  return <div className={className}><span className="chain-label">{label}</span>{children}</div>
}

function Pool({ pool, fetched, onToken }) {
  const { name, token, dex, address, move, buys, sells, created } = pool
  const createdAt = created && stamp(created)
  const elapsed = age(created, fetched)
  return (
    <li className="chain-row">
      <div className="chain-pair">
        <a href={`https://www.geckoterminal.com/solana/pools/${address}`} target="_blank" rel="noreferrer" title={`${name} · ${address} on GeckoTerminal`}>
          <bdi>{name}</bdi><ArrowUpRight />
        </a>
        <div>
          <span>{dex}</span>
          {token && <button onClick={() => onToken(token)}
            aria-label={`Tracked · Inspect ${token}`} aria-haspopup="dialog">Tracked <ChevronRight /></button>}
        </div>
      </div>
      <Metric label="Age">
        {created ? (
          <details className="chain-age">
            <summary title={createdAt} aria-label={`Pool age ${elapsed}, creation time`}>
              {elapsed}
            </summary>
            {createdAt}
          </details>
        ) : '—'}
      </Metric>
      <Metric label="Base price">{usd(pool.price)}</Metric>
      <Metric label="24h move" className={move > 0 ? 'green' : move < 0 ? 'red' : ''}>
        {move == null ? '—' : pct(move)}
      </Metric>
      <Metric label="Liquidity">{compact(pool.reserve)}</Metric>
      <Metric label="24h volume">{compact(pool.volume)}</Metric>
      <Metric label="24h buys / sells" className="chain-counts">
        {buys == null || sells == null ? '—' : <>
          <div className="between"><span className="green">{count.format(buys)}</span><span className="red">{count.format(sells)}</span></div>
          <Ratio left={buys} right={sells} />
        </>}
      </Metric>
    </li>
  )
}

function Unavailable({ loading, refresh, compact }) {
  if (loading) return <Skeleton compact={compact}>Fetching onchain data…</Skeleton>
  return (
    <div className="chain-error" role="status">
      Onchain data unavailable. Check the connection and CoinGecko Analyst access.
      <button onClick={refresh}><RefreshCw /> Retry</button>
    </div>
  )
}

function Retry({ loading, refresh }) {
  return <button className="chain-retry" disabled={loading} onClick={refresh}>
    {loading ? 'Retrying…' : 'Retry'}
  </button>
}

function Results({ url, page, setPage, onToken }) {
  const { data, loading, error, refresh } = useSnapshot(url)
  if (!data) return <Unavailable loading={loading} refresh={refresh} />
  const { pools, more, fetched } = data
  return (
    <>
      <div className="chain-row chain-columns" aria-hidden="true">
        <span>Pool / DEX</span><span>Age</span><span>Base price</span><span>24h move</span>
        <span>Liquidity</span><span>24h volume</span><span>24h buys / sells</span>
      </div>
      {pools.length ? <ol aria-label="Ranked pools" className="chain-pools">
        {pools.map((pool) => <Pool key={pool.address} pool={pool} fetched={fetched} onToken={onToken} />)}
      </ol> : <p className="chain-error" role="status">No pools on this page. Try a lower minimum or an earlier page.</p>}
      <div className="between chain-end">
        <span role="status">{error && <b className="benchmark">Refresh failed · </b>}
          {pools.length} pools · {time(fetched)} · CoinGecko Megafilter
          {error && <Retry loading={loading} refresh={refresh} />}
        </span>
        <div className="controls">
          <button className="secondary" aria-label="Previous pool page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft /></button>
          Page {page}
          <button className="secondary" aria-label="Next pool page" disabled={!more || page >= maxPage} onClick={() => setPage(page + 1)}><ChevronRight /></button>
        </div>
      </div>
    </>
  )
}

function ExtendedResults(props) {
  const { data, verified, error, loading, refresh } = useSnapshot('/api/chain?view=extended')
  if (!data) return <Unavailable loading={loading} refresh={refresh} />
  return <>
    {error && <p className="chain-error benchmark" role="status">
      Refresh failed · showing the last scan <Retry loading={loading} refresh={refresh} />
    </p>}
    <ExtendedBasket {...props} scan={data} verified={verified} />
  </>
}

export function Discovery({ onToken, sol, fetched, cached }) {
  const [extended, setExtended] = useState(true)
  const [min, setMin] = useState(100_000)
  const [sort, setSort] = useState('h6_trending')
  const [page, setPage] = useState(1)
  const url = `/api/chain?min=${min}&sort=${sort}&page=${page}`
  const results = useRef(null)
  function changePage(next) {
    // The feed remounts on a new URL. Keep focus at the start of its results.
    results.current.focus()
    setPage(next)
  }
  return (
    <section className="panel chain-discovery" aria-label="Solana discovery">
      <div className="between chain-head">
        <div className="switch discovery-switch" role="group" aria-label="Discovery view">
          <button aria-pressed={extended} onClick={() => setExtended(true)}>Extended Universe</button>
          <button aria-pressed={!extended} onClick={() => setExtended(false)}>Pools</button>
        </div>
        <span>Solana · Separate from Core Universe</span>
      </div>
      {extended ? <ExtendedResults onToken={onToken} sol={sol} fetched={fetched} cached={cached} /> : <>
      <div className="between chain-head">
        <div>
          <h2>Solana pool discovery</h2>
          <p>Pool names open GeckoTerminal. Tracked opens the matching base token by mint.</p>
        </div>
        <div className="controls">
          <label className="select">
            Min liquidity: {min ? compact(min) : 'Any'} <ChevronDown />
            <select aria-label="Minimum pool liquidity" value={min} onChange={(e) => { setMin(+e.target.value); setPage(1) }}>
              {minimums.map((value) => <option key={value} value={value}>{value ? compact(value) : 'Any'}</option>)}
            </select>
          </label>
          <label className="select">
            {rankings[sort]} <ChevronDown />
            <select aria-label="Rank pools by" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1) }}>
              {Object.entries(rankings).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
      </div>
      <div ref={results} className="chain-results" tabIndex={-1} role="group" aria-label={`Pool results, page ${page}`}>
        <Results key={url} url={url} page={page} setPage={changePage} onToken={onToken} />
      </div>
      </>}
    </section>
  )
}

const messages = {
  connecting: 'Connecting',
  waiting: 'Awaiting a trade',
  retrying: 'Reconnecting',
  denied: 'Stream unavailable',
  disabled: 'Stream offline',
}

function Quote({ token: { id, onchainPrice }, fetched }) {
  const [quote, setQuote] = useState({ state: 'connecting' })
  useEffect(() => {
    let source, stale
    function stop() {
      if (source) {
        source.onmessage = source.onerror = null
        source.close()
      }
      clearTimeout(stale)
    }
    function start() {
      stop()
      if (document.hidden) return
      if (typeof EventSource !== 'function') return setQuote({ state: 'disabled' })
      setQuote({ state: 'connecting' })
      source = new EventSource(`/api/stream?id=${encodeURIComponent(id)}`)
      source.onmessage = ({ data }) => {
        const next = JSON.parse(data)
        clearTimeout(stale)
        if (next.state === 'denied' || next.state === 'disabled') stop()
        if (next.state) return setQuote(next)
        const remaining = next.updated + 60_000 - Date.now()
        if (remaining > 0) stale = setTimeout(() => setQuote({ ...next, stale: true }), remaining)
        setQuote({ ...next, stale: remaining <= 0 })
      }
      source.onerror = () => {
        clearTimeout(stale)
        setQuote({ state: source.readyState === EventSource.CLOSED ? 'denied' : 'retrying' })
      }
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      document.removeEventListener('visibilitychange', start)
      stop()
    }
  }, [id])
  const snapshot = Boolean(quote.state && onchainPrice && fetched)
  const updated = snapshot ? fetched : quote.updated
  const live = !quote.state && !quote.stale
  return (
    <div className="between chain-quote">
      <span><Radio /> {snapshot ? 'DEX snapshot' : 'Top pool'} · USD</span>
      <span>
        <span role="status" className={live ? 'green' : ''}>
          {quote.state ? messages[quote.state] : live ? 'Live' : 'Last quote'}
        </span>
        {updated && <>
          <strong>{usd(snapshot ? onchainPrice : quote.price)}</strong>
          <time dateTime={new Date(updated).toISOString()}>{live ? `${seconds(updated)} UTC` : stamp(updated)}</time>
        </>}
      </span>
    </div>
  )
}

function Holders({ data }) {
  if (!data) return <div><h4>Holder concentration</h4><p>Holder ranking unavailable.</p></div>
  const { total, top, updated } = data
  return (
    <div>
      <h4>Top {top.length} {top.length === 1 ? 'holder' : 'holders'}</h4>
      <strong>{percentage(total)} <small>of supply</small></strong>
      <Ratio left={total} right={100 - total} holders />
      <div className="between chain-stat"><span>Largest address</span><b>{percentage(top[0].share)}</b></div>
      <p>{updated ? `Updated ${stamp(updated)}` : 'Update time unavailable'}</p>
      <details>
        <summary>Ranked addresses</summary>
        {top.map(({ address, share }, i) => <div key={address} className="between">
          <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer" title={address}
            aria-description={`Holder address on Solscan: ${address}`}>
            {i + 1}. {address.slice(0, 4)}…{address.slice(-4)} <ArrowUpRight />
          </a>{percentage(share)}
        </div>)}
        <p>Addresses may include exchanges, pools and vaults.</p>
      </details>
    </div>
  )
}

const flowAmount = value => value > 0 && value < 0.01 ? '<$0.01' : value >= 1 && value < 1000 ? usd(value) : compact(value)
const tradeDate = at => new Date(at).toISOString().slice(0, 10)

function Trades({ data }) {
  if (!data || !data.first) return <div><h4>Trade flow</h4><p>{data ? 'No priced swaps found in the last 24h.' : 'Trade data unavailable.'}</p></div>
  const { buys, sells, bought, sold, recent, first, last } = data
  const net = bought - sold
  const count = buys + sells
  const overnight = tradeDate(first) !== tradeDate(last)
  const clock = at => overnight ? `${tradeDate(at)} ${seconds(at)}` : seconds(at)
  return (
    <div>
      <h4>Trade flow · {count} {count === 1 ? 'swap' : 'swaps'}</h4>
      <strong className={net > 0 ? 'green' : net < 0 ? 'red' : ''}>
        {flowAmount(Math.abs(net))} <small>{net > 0 ? 'net buys' : net < 0 ? 'net sells' : 'balanced'}</small>
      </strong>
      <Ratio left={bought} right={sold} />
      <div className="between chain-stat">
        <span><b className="green">{buys} {buys === 1 ? 'buy' : 'buys'}</b> · {flowAmount(bought)}</span>
        <span><b className="red">{sells} {sells === 1 ? 'sell' : 'sells'}</b> · {flowAmount(sold)}</span>
      </div>
      <p>{!overnight && `${tradeDate(first)} `}{clock(first)}{first !== last && ` – ${clock(last)}`} UTC</p>
      {recent.length > 0 && <details>
        <summary>Recent swaps</summary>
        {recent.map(({ buy, hash, volume, at }, i) => (
          <div key={`${hash}-${i}`} className="between">
            <a href={`https://solscan.io/tx/${hash}`} target="_blank" rel="noreferrer" title={hash}
              aria-label={`${clock(at)} UTC: transaction ${hash} on Solscan`}>
              {clock(at)} <ArrowUpRight />
            </a>
            <span className={buy ? 'green' : 'red'}>{buy ? 'Buy' : 'Sell'} {usd(volume)}</span>
          </div>
        ))}
      </details>}
    </div>
  )
}

function Flow({ token, fetched }) {
  const { data, loading, error, refresh } = useSnapshot(flowUrl(token.id))
  return (
    <section className="chain-flow" aria-label="Onchain activity">
      <div className="between">
        <h3>Onchain activity</h3>
        <span>CoinGecko{data && ` · ${error ? 'Cached' : 'Fetched'} ${time(data.fetched)}`}</span>
      </div>
      <Quote token={token} fetched={fetched} />
      {error && data && <p role="status" className="benchmark">
        Refresh failed · showing the last snapshot <Retry loading={loading} refresh={refresh} />
      </p>}
      {data ? <>
        <div className="chain-grid">
          <Holders data={data.holders} />
          <Trades data={data.trades} />
        </div>
        {data.trades?.first && <p className="chain-sample">Sample of up to 100 priced swaps in the last 24h, not total DEX volume.</p>}
      </> : <Unavailable compact loading={loading} refresh={refresh} />}
    </section>
  )
}

export function TokenFlow({ token, fetched }) {
  return <Flow key={token.id} token={token} fetched={fetched} />
}
