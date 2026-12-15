import { pct, stamp } from './analytics.js'
import { comparisons, pp } from './intelligence.js'
import { qualityLabel } from './quality.js'
import RegimeHistory from './regimeHistory.jsx'
import { Fragility, Proof } from './Proof.jsx'
import ContextPanel from './ContextPanel.jsx'
import './regime.css'

function Findings({ result, stale, scanning, actions }) {
  const { stats, regime, insights, scan, model, selected, reserves, basketSize } = result
  const invested = stats.useReserves
    ? stats.rows.reduce((n, row) => n + (row.reserve > 0 ? 1 : 0), 0)
    : stats.all.total
  const hourly = model.rotation.reduce((n, group) => n + group.count, 0)
  const bases = {
    basket: {
      quality: stale ? 'Stale data' : result.quality,
      detail: `${invested}/${selected} with positive weight · ${stats.useReserves ? 'current reserves' : 'equal weight'}`,
    },
    cohorts: {
      quality: qualityLabel(reserves, selected, stale),
      detail: `${reserves}/${selected} with returns and current reserves`,
    },
    rotation: {
      quality: qualityLabel(hourly, basketSize, stale),
      detail: `${hourly}/${basketSize} hourly histories · all sectors`,
    },
    liquidity: {
      quality: scanning ? 'Retrieving data' : qualityLabel(scan.rows.length, selected, stale),
      detail: scanning
        ? 'Raydium · daily snapshots'
        : `${scan.rows.length}/${scan.total} eligible tokens matched · ${selected} selected`,
    },
  }
  function finding(item) {
    const { title, body, basis = 'basket', sample, usesReserves } = item
    const { detail, quality } = bases[usesReserves && !stats.useReserves ? 'cohorts' : basis]
    const status = sample < 5 ? qualityLabel(sample, selected, stale) : quality
    return (
      <article key={title}>
        <h3>{title}</h3>
        <p>{body}</p>
        <small className="finding-basis" data-warning={status !== 'Complete coverage' || undefined}>
          <strong>{status}</strong> · {detail}{sample != null && ` · smallest group shown n=${sample}`}
        </small>
        {(basis !== 'liquidity' || (!scanning && scan.rows.length > 0)) && actions({ ...item, quality: status, detail })}
      </article>
    )
  }
  return (
    <div className="findings">
      {finding(regime)}
      {insights.map(finding)}
      {!scan.up && finding({
        title: 'Price vs liquidity',
        basis: 'liquidity',
        body: scanning ? 'Checking daily Raydium observations…' : scan.summary,
      })}
    </div>
  )
}

export default function Intelligence({
  result,
  sol,
  period,
  fetched,
  cached,
  loading,
  error,
  retry,
  scanning,
  publicMode,
  openGuide,
  children,
}) {
  const { stats, universe, selected } = result
  const stale = cached || result.quality === 'Stale data'
  const source = { result, sol, fetched, publicMode, cached: stale }
  const actions = finding => <Proof finding={finding} source={source} />
  return (
    <section className="intel panel">
      <div className="between">
        <h2>Market intelligence</h2>
        <small>{result.title}</small>
      </div>
      <p className="retrieval" data-warning={stale || undefined}>
        Market retrieved {stamp(fetched)}{cached ? ' · cached, may be stale' : stale ? ' · stale' : ''}.
        {' '}{stats.approximate ? 'Quoted returns.' : `UTC returns through ${stamp(sol.dailyEnd)}.`}
        {' '}Coverage describes available inputs, not confidence. Samples and compared groups with fewer than 5 observations are limited.
      </p>
      <Fragility result={result} actions={actions} />
      {children}
      <ContextPanel result={result} sol={sol} period={period} publicMode={publicMode}
        loading={loading} cached={stale} actions={actions} />
      <Findings result={result} stale={stale} scanning={scanning} actions={actions} />
      <h2>Historical regime analysis</h2>
      {publicMode ? (
        <p>
          Daily closes need Analyst access on the server.{' '}
          <button onClick={() => openGuide('history')}>See historical example</button>
        </p>
      ) : sol.daily ? (
        <>
          <RegimeHistory universe={universe} sol={sol} selected={selected} period={period} />
          <h2>Previous vs latest window</h2>
          <p>
            Consecutive windows ending {stamp(sol.dailyEnd)}. Daily closes, not live quotes. Same
            constituents and current weights within each pair.
          </p>
          <div className="scroll" tabIndex="0" role="region" aria-label="Previous vs latest window">
            <table>
              <thead>
                <tr>
                  {['Period', 'Tokens', 'Previous', 'Latest', 'SOL', 'vs SOL', 'Daily volatility'].map(
                    (name) => (
                      <th key={name}>{name}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {comparisons(stats, sol).map((r) => (
                  <tr key={r.period}>
                    <th>{r.period}</th>
                    {r.count ? (
                      <>
                        <td>
                          {r.count}/{stats.all.total}
                        </td>
                        <td>{pct(r.prior)}</td>
                        <td>{pct(r.current)}</td>
                        <td>{pct(r.benchmark)}</td>
                        <td
                          className={
                            r.current > r.benchmark ? 'green' : r.current < r.benchmark ? 'red' : ''
                          }
                        >
                          {pp(r.current - r.benchmark)}
                        </td>
                        <td>{r.volatility == null ? '—' : r.volatility.toFixed(2) + '%'}</td>
                      </>
                    ) : (
                      <td colSpan="6">No matched observations</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Only positive weights with complete daily prices in both windows count. Volatility is the
            sample standard deviation of daily log returns, not annualized. One day is insufficient.
          </p>
        </>
      ) : (
        <p role="status">
          {error ? (
            <>
              Daily history unavailable. <button onClick={retry}>Retry</button>
            </>
          ) : loading ? (
            'Loading aligned daily closes…'
          ) : (
            'No matched daily prices.'
          )}
        </p>
      )}
    </section>
  )
}
