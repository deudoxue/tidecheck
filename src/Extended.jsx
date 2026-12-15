import { useEffect, useRef, useState } from 'preact/compat'
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-preact'
import { day } from '../lib/calendar.js'
import { extendedScreen } from '../lib/chain.js'
import { compact, pct, stamp, usd } from './analytics.js'
import { ages, capRanges, defaultScreen, extendedBasket, membershipKey, observeMembership, retention, tier } from './extended.js'
import './extended.css'

const pageSize = 20
const shortMint = (mint) => `${mint.slice(0, 5)}…${mint.slice(-4)}`
const points = (n) => n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)} pp`
const change = (n) => n == null ? '—' : pct(n)
const color = (n) => n > 0 ? 'green' : n < 0 ? 'red' : ''

function Filter({ label, value, choices, update, format = String }) {
  return <label className="select">
    {label}: {format(value)} <ChevronDown aria-hidden="true" />
    <select aria-label={label} value={value} onChange={(e) => update(e.target.value)}>
      {choices.map((choice) => <option key={choice} value={choice}>{format(choice)}</option>)}
    </select>
  </label>
}

function MintLink({ mint, children }) {
  return <a href={`https://solscan.io/token/${mint}`} target="_blank" rel="noreferrer" title={`${mint} on Solscan`}>
    {children ?? shortMint(mint)} <ArrowUpRight aria-hidden="true" />
  </a>
}

function MintList({ label, mints }) {
  return <div className="extended-mints">
    <b>{label}</b>{mints.map((mint) => <MintLink key={mint} mint={mint} />)}
  </div>
}

function Membership({ log, scan, verified }) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState('')
  if (!verified || !scan.complete) return <p className="extended-note">Incomplete or stale scan · membership log paused.</p>
  if (!log) return <p className="extended-note">Membership log unavailable. A complete scan and writable browser storage are required.</p>
  const { records, previous, added, left } = log
  const entry = records.find((r) => String(r.at) === at) ?? records.at(-1)
  return <details className="extended-note" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>Membership · before filters · {previous ? `${added.size} joined / ${left.length} left since ${stamp(previous.at)}` : 'First observation on this device'}</summary>
    {open && <>
      <p>Last {retention} complete scans viewed here. “First seen” is the earliest retained observation of a mint, not its launch. Rank changes can move it out of the sample without a delisting.</p>
      {added.size > 0 && <MintList label="Joined" mints={[...added]} />}
      {left.length > 0 && <MintList label="Left" mints={left} />}
      <Filter label="Snapshot" choices={records.map((r) => r.at)} value={entry.at} format={stamp} update={setAt} />
      <MintList label={`${entry.mints.length} members`} mints={entry.mints} />
    </>}
  </details>
}

function Method({ scan }) {
  return <details className="extended-note">
    <summary>Selection, coverage & limits · {scan.scanned} pools → {scan.members.length} mints</summary>
    <p><a href="https://docs.coingecko.com/reference/pools-megafilter" target="_blank" rel="noreferrer">CoinGecko Megafilter <ArrowUpRight /></a> · First {extendedScreen.pages} Solana pages by 24h volume, up to {extendedScreen.pages * 20} pools. Positive base price, pool ≥1 day old, ≥{compact(extendedScreen.reserve)} two-sided liquidity and ≥{compact(extendedScreen.volume)} 24h volume. Excludes wrapped SOL, not other wrappers or stablecoins.</p>
    <p>{scan.invalid} invalid · {scan.excluded} outside rules · {scan.scanned - scan.invalid - scan.excluded - scan.members.length} duplicate base mints. Prices, volume, liquidity and cap come from each mint’s largest qualifying pool by reserve. No FDV substitution for unknown caps.</p>
    <p>The age floor is the time since the oldest qualifying pool for this mint opened in this scan, not the token’s launch date. A low floor can include older tokens. Pool links open the selected pool, which can be younger.</p>
    <p>Equal-weight mean of valid base-token 24h changes; contribution is change divided by quoted count. Breadth counts strictly higher returns than global SOL. Retrieval and SOL quote must be within 15 minutes. Rolling windows may differ; pool quote times are unavailable.</p>
    <p>Confidence is limited if the scan or comparison is incomplete, fewer than 10 mints are quoted, or coverage is below 80%. These are visibility checks, not statistical confidence. Selection favors active pools and current survivors, not historical membership or an investable backtest.</p>
  </details>
}

function Members({ rows, quoted, log, fetched, onToken }) {
  const [page, setPage] = useState(1)
  const group = useRef(null)
  const pages = Math.ceil(rows.length / pageSize)
  const current = Math.min(page, pages)
  function go(next) {
    group.current.focus()
    setPage(next)
  }
  return <div className="chain-results" ref={group} tabIndex={-1} role="group" aria-label={`Extended tokens, page ${current}`}>
    <div className="chain-row chain-columns" aria-hidden="true">
      <span>Token / mint</span><span>Age floor</span><span>Market cap</span><span>Liquidity</span>
      <span>24h volume</span><span>24h return</span><span>Contribution</span>
    </div>
    <ol className="chain-pools" aria-label="Extended tokens by pool volume">
      {rows.slice((current - 1) * pageSize, current * pageSize).map((row) => {
        const { mint, token, symbol, created, cap, move } = row
        const first = log?.first.get(mint)
        return <li className="chain-row" key={mint}>
          <div className="chain-pair">
            <MintLink mint={mint}><bdi>{symbol || shortMint(mint)}</bdi></MintLink>
            {log?.added.has(mint) && <span className="badge">{first === fetched ? 'New' : 'Rejoined'}</span>}
            <div><span>{shortMint(mint)}</span>
              {token && <button onClick={() => onToken(token)} aria-label={`Tracked · Inspect ${token}`} aria-haspopup="dialog">Tracked <ChevronRight /></button>}
            </div>
            {first && <small>First seen {stamp(first)}</small>}
          </div>
          <div><span className="chain-label">Age floor</span>
            <span title={`Oldest qualifying pool: ${stamp(row.oldestPool)}`}>≥{Math.floor((fetched - row.oldestPool) / day)}d</span>
            <small><a href={`https://www.geckoterminal.com/solana/pools/${row.address}`} target="_blank" rel="noreferrer"
              title={`Created ${stamp(created)}`} aria-label={`${symbol || shortMint(mint)} pool, ${Math.floor((fetched - created) / day)} days old, on GeckoTerminal`}>
              Pool <ArrowUpRight />
            </a></small>
          </div>
          <div><span className="chain-label">Market cap</span>{compact(cap)}<small>{tier(cap)}</small></div>
          <div><span className="chain-label">Liquidity</span>{compact(row.reserve)}</div>
          <div><span className="chain-label">24h volume</span>{compact(row.volume)}</div>
          <div className={color(move)}><span className="chain-label">24h return</span>{change(move)}<small>{usd(row.price)}</small></div>
          <div><span className="chain-label">Contribution</span>{points(move == null ? null : move / quoted)}</div>
        </li>
      })}
    </ol>
    <div className="between chain-end">
      <span>Tokens open Solscan · Pools open GeckoTerminal</span>
      {pages > 1 && <div className="controls">
        <button className="secondary" aria-label="Previous token page" disabled={current === 1} onClick={() => go(current - 1)}><ChevronLeft /></button>
        Page {current} of {pages}
        <button className="secondary" aria-label="Next token page" disabled={current === pages} onClick={() => go(current + 1)}><ChevronRight /></button>
      </div>}
    </div>
  </div>
}

export function ExtendedBasket({ scan, onToken, ...market }) {
  const [screen, setScreen] = useState(defaultScreen)
  const [history, setHistory] = useState(null)
  const { verified } = market
  useEffect(() => {
    if (!verified || !scan.complete) return
    try {
      const saved = localStorage.getItem(membershipKey)
      let records
      try { records = JSON.parse(saved) } catch { records = [] }
      const next = observeMembership(records, scan)
      if (next?.save) localStorage.setItem(membershipKey, JSON.stringify(next.records))
      setHistory(next)
    } catch {
      setHistory(null)
    }
  }, [scan, verified])
  const log = history?.records.at(-1).at === scan.fetched ? history : null
  const { rows, move, benchmark, asOf, edge, quoted, unknown, wins, limited } = extendedBasket(scan, screen, market)
  return <div className="extended-basket">
    <div className="between chain-head">
      <div>
        <h2>Extended Universe · 24H</h2>
        <p>CoinGecko Megafilter · {verified ? 'Retrieved' : 'Last scan'} {stamp(scan.fetched)}</p>
      </div>
      <div className="controls">
        <Filter label="Cap" value={screen.cap} choices={Object.keys(capRanges)} format={(cap) => capRanges[cap]} update={(cap) => setScreen({ ...screen, cap })} />
        <Filter label="Token age floor" value={screen.age} choices={Object.keys(ages)} update={(age) => setScreen({ ...screen, age })} />
        <Filter label="Min 24h volume" value={screen.volume} choices={[defaultScreen.volume, 100_000, 500_000, 1e6, 10e6]} format={compact} update={(volume) => setScreen({ ...screen, volume: +volume })} />
        <Filter label="Min liquidity" value={screen.reserve} choices={[defaultScreen.reserve, 100_000, 500_000, 1e6, 10e6]} format={compact} update={(reserve) => setScreen({ ...screen, reserve: +reserve })} />
      </div>
    </div>
    <dl className="extended-summary">
      <div><dt>Equal weight</dt><dd className={color(move)}>{change(move)}</dd></div>
      <div><dt>Global SOL</dt><dd>{change(benchmark)}</dd></div>
      <div><dt>Basket vs SOL</dt><dd className={color(edge)}>{points(edge)}</dd></div>
      <div><dt>Beat SOL</dt><dd>{wins == null ? '—' : `${wins}/${quoted} · ${Math.round(100 * wins / quoted)}%`}</dd></div>
      <div><dt>24h coverage</dt><dd>{rows.length ? `${quoted}/${rows.length}` : '—'}</dd></div>
    </dl>
    <p className="extended-status" role="status">
      <b className={limited ? 'benchmark' : ''}>{limited ? 'Limited confidence' : 'Coverage checks passed'}</b> · {rows.length} of {scan.members.length} tokens · {unknown} unknown caps
      {Number.isFinite(asOf) && ` · SOL quote ${stamp(asOf)}`}
      {benchmark == null && ' · Comparison paused: need fresh, aligned quotes.'}
    </p>
    <Method scan={scan} />
    <Membership log={log} scan={scan} verified={verified} />
    {rows.length ? <Members key={`${screen.cap}:${screen.age}:${screen.volume}:${screen.reserve}`}
      rows={rows} quoted={quoted} log={log} fetched={scan.fetched} onToken={onToken} /> :
      <p className="chain-error">No qualifying tokens in this scan. {scan.members.length > 0 && <button onClick={() => setScreen(defaultScreen)}>Reset filters</button>}</p>}
  </div>
}
