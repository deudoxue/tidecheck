import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { X, ImageDown, Calculator } from 'lucide-preact'
import { pct, stamp, usd } from './analytics.js'
import { calculation, shareOf } from './verification.js'
import './proof.css'

function Evidence({ finding, result, sol, close, fetched, publicMode }) {
  const dialog = useRef(null)
  useLayoutEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  const { stats, scan } = result
  const pool = finding.basis === 'liquidity'
  const basket = !pool && finding.basis !== 'rotation' && (!('proof' in finding) || finding.factors)
  return (
    <dialog ref={dialog} className="proof-dialog" onCancel={close} aria-labelledby="proof-title"
      onClick={event => { if (event.target === dialog.current) close() }}>
      <div className="modal-content">
        <div className="between">
          <h2 id="proof-title">Verify calculation</h2>
          <button className="icon" aria-label="Close" onClick={close}><X /></button>
        </div>
        <h3>{finding.title}</h3>
        <small>{result.title} · Fetched {stamp(fetched)} · {finding.quality}</small>
        <p>{finding.body}</p>
        <ol>{calculation(finding, result, sol).map((step, i) => <li key={i}>{step}</li>)}</ol>
        {(basket || pool) && <>
          <p>Inputs are rounded for display. Calculations use unrounded values.</p>
          <div className="scroll" tabIndex="0" role="region" aria-label="Calculation inputs">
            <table>
              <thead><tr>{(pool ? ['Token', 'Open', 'Close', 'TVL start', 'TVL end'] : ['Token', 'Return', 'Reserves', 'Weight', 'Contribution']).map(t => <th key={t}>{t}</th>)}</tr></thead>
              <tbody>{pool ? scan.rows.map(({ token, open, close, before, after }) => (
                <tr key={token.id}><th scope="row">{token.symbol}</th><td>{usd(open)}</td><td>{usd(close)}</td><td>{usd(before)}</td><td>{usd(after)}</td></tr>
              )) : stats.rows.map(row => {
                const share = shareOf(row, stats)
                return <tr key={row.id}><th scope="row">{row.symbol}</th><td>{pct(row.change)}</td><td>{usd(row.reserve)}</td><td>{(share * 100).toFixed(3)}%</td><td>{(row.change * share).toFixed(4)} pp</td></tr>
              })}</tbody>
            </table>
          </div>
        </>}
        <p><a href="https://www.coingecko.com/en/api/" target="_blank" rel="noreferrer">Powered by CoinGecko API</a>
          {publicMode && !pool && <> · <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">On-chain data provided by GeckoTerminal</a></>}
          {pool && <> · <a href="https://raydium.io" target="_blank" rel="noreferrer">Pool TVL: Raydium</a></>}
        </p>
      </div>
    </dialog>
  )
}

export function Proof({ finding, source }) {
  const [snapshot, setSnapshot] = useState(null)
  const [status, setStatus] = useState('')
  async function save() {
    setStatus('saving')
    try {
      const { saveInsight } = await import('./insightCard.js')
      await saveInsight(finding, source)
      setStatus('')
    } catch {
      setStatus('error')
    }
  }
  return (
    <div className="proof-tools">
      <button onClick={() => setSnapshot({ ...source, finding })} aria-haspopup="dialog" aria-label={`Verify calculation: ${finding.title}`}><Calculator />Verify calculation</button>
      <button onClick={save} disabled={source.cached || finding.quality === 'Stale data' || status === 'saving'} aria-label={`Save PNG: ${finding.title}`}><ImageDown />Save PNG</button>
      {status === 'error' && <small role="alert">PNG unavailable. Try again.</small>}
      {snapshot && createPortal(<Evidence {...snapshot} close={() => setSnapshot(null)} />, document.body)}
    </div>
  )
}

export function Fragility({ result, actions }) {
  const finding = result.fragility
  return (
    <section className="rally-study">
      <div>
        <h3>{finding.title}</h3>
        {finding.score != null && <strong className="rally-score">{finding.score}<small> / 100</small></strong>}
        <p>{finding.score == null ? finding.body : `Most pressure comes from ${finding.driver.label.toLowerCase()}. Dropping any one factor gives ${finding.low}–${finding.high}. Higher means more fragile, not a probability of loss.`}</p>
        {finding.score != null && <><small>{finding.quality} · {finding.detail}</small>{actions(finding)}</>}
      </div>
      {finding.factors && <div className="rally-parts">{finding.factors.map(part => (
        <div key={part.label}><span>{part.label}</span><i aria-hidden="true"><i style={{ width: `${part.value * 100}%` }} /></i><b>{(part.value * 100).toFixed(1)}%</b></div>
      ))}</div>}
    </section>
  )
}
