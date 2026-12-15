const contact = document.querySelector('meta[name="tidecheck-contact"]')?.content

function clearLocal() {
  if (!confirm('Remove Tidecheck watchlists, alerts, layouts, research history, saved reports and market snapshots, then reload?')) return
  try {
    for (const key of ['tideStars', 'tideDensity', 'theme', 'tideShortcuts', 'tideAlerts', 'tide:market:v2',
      'tide:visit:v1', 'tide:reports:v1', 'tide:extended:v1', 'tideCharts', 'tideExplorer'])
      localStorage.removeItem(key)
    location.replace(location.pathname)
  } catch {
    alert('Storage is blocked. Clear site data through browser settings.')
  }
}

export default function Policies({ privacy, show }) {
  return (
    <div className="method policy">
      {privacy ? <>
        <h3>What stays on this device</h3>
        <p>Tidecheck needs no account, wallet, signature or payment. Your watchlist, alert rules and triggered readings, theme, row density and shortcut preferences use this site’s local storage until you remove them. One cached overview can be displayed for up to an hour; it is replaced on refresh. Clear this site’s data in your browser to remove all of these. Downloads remain wherever you saved them.</p>
        <p>Layout choices, pool membership changes and up to 20 saved research reports stay in this browser. The last verified visit’s prices and returns support matched rank comparisons for up to 30 days. Analyst observations stop being used at the access cutoff. This information may be visible to others using the same browser profile.</p>
        <button className="secondary" onClick={clearLocal}>Clear local data</button>
        <h3>What leaves the browser</h3>
        <p>The server receives your IP address and requested URL to deliver pages, charts and quotes and limit abuse. This can include a selected token, period, basket or sector. Admission records last up to a minute in memory, and open connections are tracked for their lifetime. The app does not log individual visits or use advertising cookies. Network or hosting providers may process requests separately.</p>
        <p>The production server receives numeric page timing, layout shift and error counts when the page is hidden. No stack traces, account IDs, watchlists or URL fields are included in the measurement. Totals are aggregated in memory and written to operator logs. Enable Do Not Track or Global Privacy Control before loading to opt out.</p>
        <h3>Providers and sharing</h3>
        <p>The server requests market identifiers and pool data from CoinGecko, GeckoTerminal and Raydium. It does not forward your client address to those APIs. Providers and infrastructure may operate outside your country. Opening external links sends a request to the chosen site. A shared basket URL lists token IDs and may be read by recipients, link-preview services and their hosting providers. Only share selections you intend to disclose.</p>
        <h3>Retention and contact</h3>
        <p>The app keeps encrypted market snapshots on the server, not user portfolios. Analyst snapshots are removed at the configured access cutoff or when the server starts after it. The operator can purge all snapshots. Aggregate API usage counts persist across restarts; older days are pruned on startup. Operators control log and backup retention separately.</p>
        <p>For privacy requests, {contact ? <>email the operator at <a href={`mailto:${contact}`}>{contact}</a></> : 'contact the operator who provided this local copy'}. See the <a href="https://www.coingecko.com/en/privacy" target="_blank" rel="noreferrer">CoinGecko Privacy Policy</a>.</p>
      </> : <>
        <h3>Research use only</h3>
        <p>By using Tidecheck, you agree to these terms and the privacy policy. If you disagree, stop using the service. Use is subject to applicable laws, eligibility restrictions and the <a href="https://www.coingecko.com/en/api_terms" target="_blank" rel="noreferrer">CoinGecko API Terms</a>. The CoinGecko API belongs to CoinGecko. Tidecheck is independent. Its operator is responsible for this application and how it presents the data.</p>
        <h3>Permitted use</h3>
        <p>Use the interface for research and share attributed analysis. Keep timestamps, limitations and original source credits intact. Do not resell raw data, syndicate API access, harvest or redistribute feeds, evade limits or use the service to identify or harass individuals. Access may be restricted if limits are reached or terms are violated.</p>
        <h3>Financial disclaimer</h3>
        <p>This is not financial advice, an investment recommendation or an offer to trade. Cryptoassets are volatile and may lose all value. Market regimes are descriptive, not forecasts. Prices can be delayed or incomplete. Solana reserves are not executable depth. Verify data independently before relying on it.</p>
        <p>The service is provided as is without warranties of availability, accuracy or fitness for a particular purpose. To the extent permitted by law, CoinGecko bears no liability for use of its API, this application, financial decisions or resulting losses. You remain responsible for your decisions.</p>
      </>}
      <button className="secondary" onClick={() => show(privacy ? 'Terms of use' : 'Privacy policy')}>{privacy ? 'Terms of use' : 'Privacy policy'}</button>
    </div>
  )
}
