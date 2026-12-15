# Tidecheck — Solana Market Breadth & Research Studio

When a basket of Solana tokens beats SOL, is the move **broad**, **concentrated in one illiquid outlier**, or **confined to markets with deeper reserves**?

**Tidecheck** helps Solana newsletter writers, researchers, and market analysts test that headline in seconds, inspect the underlying Solana pools and swaps, verify the math, and export a dated, CoinGecko-attributed brief or X card.

Built from scratch for **Long Tail: Analytics, Data & Media with CoinGecko Data** (December 2026). Read-only — no wallet connection, signing, or trading permissions required.

> **Links (update before submission):**
> - **Live App:** `<!-- TODO: add deployed HTTPS URL -->`
> - **Interactive Judge Tour:** `<!-- TODO: add deployed HTTPS URL -->/?tour=1`
> - **3-Minute Demo Video:** `<!-- TODO: add YouTube / Loom / X link -->`

![Seven-day Solana basket versus SOL, market breadth by reserves, and single-token influence](screenshots/overview.png)

---

## Why Tidecheck (Insight Over Raw Numbers)

Most dashboards stop at token price tables. Tidecheck answers **what the move actually means** and produces ready-to-share evidence:

- **Single-token influence test (leave-one-out):** Instantly see whether removing the #1 mover changes the headline — e.g., when a low-liquidity outlier (`STAR`, $719 in Solana reserves) accounts for a large share of equal-weight outperformance.
- **Breadth & Reserve-cohort split:** Compare **Equal weight** vs. **Reserve weight** and check participation above vs. below $1M in Solana token-side reserves.
- **Rally Fragility Index & validation:** Scores rallies (0–100) across five concentration/dispersion stresses, compares breadth against historical UTC percentiles, and lets readers click **Verify calculation** to audit every input.
- **Research Studio & shareable media:** Turn any live view into an attributed **1200 × 630 X card PNG**, standalone offline HTML snapshot, live **iframe embed (`?embed=1`)**, X thread, newsletter draft, CSV/Markdown, or scheduled CLI report (`npm run report`).

---

## Quick Start (for Reviewers & Local Setup)

Requires **Node.js 22.13+**, **npm**, and internet access on macOS or Linux. No external database is needed.

### 1. Fastest way to review (Guided Judge Tour)

```sh
npm ci
npm run judge
```

This builds Tidecheck and opens the local production preview at `/?tour=1` with **no sign-in, wallet, or API key required**. **Guide** pairs five dated reference captures (12 December 2026) with one-click actions that launch the corresponding live analysis on current data — compare the 7D basket, inspect 90D windows, and open Jupiter to compare global spot against Solana DEX candles. Archived guide captures never feed live tables, alerts, or exports.

### 2. Local development server

```sh
npm ci
npm run dev
```

Open the URL printed by Vite and click **Today’s story** for a 24-hour equal-weight case study across all sectors.

### 3. Optional CoinGecko Analyst Access (full features)

Out of the box (no key), the 24H/7D dashboard, Watchlist, Sector Rotation, Raydium Liquidity scanner, and Research Studio work on public endpoints (subject to public rate limits). Analyst-only views display clearly labeled historical examples instead of simulated live data.

To enable **30D/90D daily history, Discover (Extended Universe & Megafilter), Solana OHLCV candles, Top Holders, Recent Swaps, and G1 WebSocket live quotes**:

```sh
cp .env.example .env.local
```

Set `COINGECKO_PRO_API_KEY` in `.env.local` and restart the server.
- Use a CoinGecko **Pro / Analyst** key (not a Demo key).
- Keep the key **server-side only** — never prefix with `VITE_` and never commit `.env.local`.
- To explicitly test public mode with a local build, run `npm run build && npm run preview:public`.

### 4. Local production server (API + `/share.png` + WebSocket SSE)

```sh
npm run build
npm start
```

Visit `http://127.0.0.1:3000/`. Keep the Node server running — a static copy of `dist/` cannot serve `/api/*`, dynamic Open Graph `/share.png` previews, or the `/api/stream` quote stream.

---

## How CoinGecko API is used

CoinGecko API powers every market, historical, onchain, and streaming dataset in Tidecheck:

| CoinGecko Endpoint / Stream | Role in Tidecheck | Access Mode |
| :--- | :--- | :--- |
| [`/coins/markets`](https://docs.coingecko.com/reference/coins-markets) | Global USD prices, 24H & 7D changes, and hourly sparklines for SOL + 60 tracked tokens | Public & Analyst |
| [`/coins/{id}/market_chart`](https://docs.coingecko.com/reference/coins-id-market-chart) | Aligned daily UTC closes for 30D/90D views, period comparisons, breadth calendar & correlations | Analyst |
| [`/onchain/networks/solana/tokens/multi/{mints}`](https://docs.coingecko.com/reference/tokens-data-contract-addresses) | Batched Solana token-side reserves (`total_reserve_in_usd`), 24H DEX volume & top pools | Analyst (GeckoTerminal `/api/v2` fallback in public mode) |
| `/onchain/pools/megafilter` | **Discover → Extended Universe** (up to 8 volume-ranked Solana pages) & independent pool browser | Analyst |
| `/onchain/networks/solana/tokens/{mint}/ohlcv/{unit}` | Solana DEX candlestick charts & candle-interval volatility inside token details | Analyst |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Top-10 holder concentration breakdown (explicitly noting custodians/pools/vaults) | Analyst |
| `/onchain/networks/solana/tokens/{mint}/trades` | Up to 100 recent priced swaps over 24H with net buy/sell USD direction from the token’s side | Analyst |
| [G1 WebSocket (`wss://stream.coingecko.com/v1`)](https://docs.coingecko.com/websocket/onchainsimpletokenprice) | Real-time top-pool Solana quotes bridged to browsers via a shared server-side SSE stream | Analyst |

**Data hygiene & server safeguards:**
- No API key is ever sent to the browser.
- The server batches requests by coin ID and Solana mint, deduplicates in-flight calls, caches 5-minute market snapshots, and pauses polling in background tabs.
- Missing prices stay missing; 30D/90D comparisons exclude missing days on matched UTC windows instead of interpolating. **No simulated prices or reserves.**

---

## How Solana is used

Tidecheck is built around **Solana onchain market structure** rather than ticker strings:

- **Mint-level mapping:** [`lib/universe.js`](lib/universe.js) maps 60 curated CoinGecko IDs across **DeFi, Memes, DePIN, AI, Gaming, and Infra** directly to canonical **Solana mint addresses**, avoiding symbol collisions.
- **Solana reserve cohorts & weighting:** `/networks/solana/tokens/multi/{mints}?include=top_pools` (batched 30 per request public / 50 Analyst) supplies token-side reserves across indexed Solana DEX pools to drive the $1M reserve breadth split and optional reserve-weighted basket.
- **Global vs. Solana DEX verification:** Opening any token compares global CoinGecko USD spot against live Solana DEX pool pricing, Solana OHLCV candles, two-sided top-pool reserves, top holders, recent swaps, and direct links to **Solscan** and **GeckoTerminal**.
- **Pool discovery & Raydium TVL divergence:** **Discover** screens the broader Solana DEX universe via Megafilter, while **Liquidity** independently fetches [Raydium daily pool TVL history](https://docs.raydium.io/api-reference/api-v3-endpoints/pools/get-pool-liquidity-history) to flag price vs. two-sided TVL divergence (without sending CoinGecko credentials to Raydium).

---

## Core Workflows & Media Output

### 1. Market Breadth, Fragility & Intelligence
Compare equal-weight vs. reserve-weight baskets, inspect **Rally Fragility Index** + sensitivity ranges, audit historical breadth percentiles, and check **What changed since yesterday** across consecutive matched 24H windows.

![Rally fragility, historical breadth and changes over two matched 24-hour windows](screenshots/research.png)

### 2. Token-Level Solana Onchain Verification
Click any token (e.g., **Jupiter / JUP**) to compare global USD spot vs. Solana DEX price, inspect Solana OHLCV candles and volatility, review top holders and recent swap flow, and verify the mint on Solscan.

![Jupiter detail with Solana DEX candles, trading volume and token reserves](screenshots/pool.png)

### 3. Research Studio, Embeds & Automated Newsletter CLI
Open **Research Studio** (`R`) to generate a **Full report**, **Daily recap**, **Weekly note**, **X thread**, or **Newsletter** draft — customize text inline, save local report history (up to 20 drafts), export **1200 × 630 X PNG** cards, CSV, Markdown, offline HTML snapshots, or copy a live **chart iframe embed (`?embed=1`)**. Production permalinks dynamically render Open Graph & X `/share.png` cards with current data.

![Research Studio with source attribution and X card](screenshots/report.png)

Run the same research engine headless from any scheduler for a daily newsletter (no browser, wallet, or extra key needed):

```sh
npm run --silent report -- 'http://127.0.0.1:3000/?period=24H&sector=DeFi&weight=reserve' > defi.txt
```

Check for exit status `0` before publishing — empty selections, failed market requests, or snapshots older than 10 minutes automatically halt publication.

<details>
<summary><strong>Full dashboard walkthrough & keyboard shortcuts</strong></summary>

1. **Overview & Market brief:** Compare the blue basket line to SOL in gold, inspect samples with pointer or arrow keys, toggle **Charts** to focus on the table, and read **Market brief** to see single-token omission impact.
2. **Equal weight vs. Reserve weight:** Only the basket return changes; breadth is always one vote per token. Compare participation across the $1M reserve split (or P25/P50/P75).
3. **Sector rotation:** Inspect 144-sample rolling breadth and click any **Narrative rotation** sector row to see shifts in median excess return over SOL.
4. **Liquidity:** Compare daily price moves against Raydium two-sided pool TVL history.
5. **Tokens explorer:** Filter by **Gainers**, **Losers**, **Beat SOL**, reserve cohorts, search, custom columns, card view, quick preview, or fullscreen explorer.
6. **Watchlist:** Star tokens for a custom basket with shareable permalinks (recipients keep their own watchlist).
7. **Intelligence:** Inspect Rally Fragility Index, fragility validation archive, historical regime switches, and consecutive-period comparisons.
8. **Discover:** Screen the **Extended Universe** (filter by market cap band, minimum observed pool age, volume, and liquidity) or browse Solana pools independently.
9. **Maps:** Explore the sector heatmap, token treemap, liquidity scatter, weighted contributions, UTC breadth calendar, and paired daily return correlations.
10. **Chart comparisons & exports:** Compare up to three constituents, zoom/pan, and export visible ranges as SVG or PNG.
11. **Shortcuts & live alerts:** Press `Ctrl/⌘ K` for the command palette, `/` search, `1–4` periods, `W`/`O` Watchlist/Overview, `D` density, `T` theme, `A` alerts, `R` Research Studio, `M` methodology. Live browser alerts trigger on price, 24H change, or breadth crossings while open.

</details>

---

## Architecture

```mermaid
flowchart LR
  Browser[Preact dashboard] -->|HTML, assets, JSON| Server[Node HTTP or HTTPS]
  Reader[Social reader] -->|Permalink and PNG| Server
  Server -->|Validated requests| API[Market, history, pools]
  Server -->|Shared research model| PNG[SVG to PNG via sharp]
  API --> Cache[Memory + encrypted snapshots]
  API --> Guard[UTC ledger + rolling limits]
  Guard --> CG[CoinGecko / GeckoTerminal]
  Guard --> Ray[Raydium]
  CG -->|G1 WebSocket| Stream[Shared quote subscription]
  Stream -->|SSE via Node| Browser
```

- **Methodology & exact formulas:** see [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) (Rally Fragility Index, Market Regime rules, Historical Regime Study, coverage labels, and statistical limits).
- **Production ops, TLS/proxy, budget ledger & load testing:** see [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Verification & Safety Checks

```sh
npm test                 # Unit & API/guard/analytics test suite
npm run build            # Production Vite bundle
npm run audit:secrets    # Scans source tree & bundle for leaked keys/tokens
npm audit                # Dependency audit
```

Browser E2E & accessibility tests (after `npx playwright install --only-shell chromium firefox webkit`): `npm run test:browser`.

---

## Attribution & Disclaimer

Screenshots show historical snapshots, not current quotes. Not investment advice.

- Powered by [CoinGecko API](https://www.coingecko.com/en/api/).
- Public-mode onchain data provided by [GeckoTerminal](https://www.geckoterminal.com).
- Pool TVL history provided by [Raydium](https://raydium.io).
