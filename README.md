# Tidecheck — Solana Market Breadth & Research Studio

When a basket of Solana tokens beats SOL, is the move broad or carried by one illiquid outlier? **Tidecheck** lets Solana writers and analysts test the headline, inspect the underlying pools, and export a dated, CoinGecko-attributed brief or X card.

Built from scratch for **Long Tail: Analytics, Data & Media** (Dec 2026). Read-only — no wallet or trading permissions.

> **Live App:** `<!-- TODO -->` · **Guided Tour (`/?tour=1`):** `<!-- TODO -->` · **Demo Video (2m 38s):** `<!-- TODO -->`

![Seven-day Solana basket vs SOL, market breadth by reserves, and single-token influence](screenshots/overview.png)

## What it does

- **Breadth & influence test:** Compare equal-weight vs. reserve-weight baskets and measure how removing the #1 mover changes the verdict.
- **Rally Fragility Index:** Score rallies (0–100) across five concentration stresses, check historical UTC percentiles, and audit inputs via **Verify calculation**.
- **Onchain Solana inspection:** Compare global spot vs. Solana DEX prices, OHLCV candles, top holders, recent swaps, and Raydium TVL divergence.
- **Research Studio & CLI:** Export attributed **1200 × 630 X PNGs**, live embeds (`?embed=1`), offline HTML snapshots, X threads, newsletter drafts, or automated CLI briefs.

## Quick start

Requires **Node.js 22.13+** and internet access (no external database).

```sh
npm ci
npm run judge   # Builds and opens the guided reviewer tour at /?tour=1 (no API key needed)
```

- **Local dev:** `npm run dev` (click **Today’s story** for a 24H walkthrough).
- **Optional Analyst access:** Copy [`.env.example`](.env.example) to `.env.local` and set `COINGECKO_PRO_API_KEY` (Pro/Analyst key, server-side only — never prefix with `VITE_` or commit). Unlocks 30D/90D daily history, Discover, OHLCV, top holders, swaps, and live WebSocket quotes. Public mode works out of the box without a key.
- **Production server:** `npm run build && npm start` (`http://127.0.0.1:3000/`, required for `/api/*`, `/share.png`, and `/api/stream`).

## How CoinGecko API is used

- **Market & daily history:** [`/coins/markets`](https://docs.coingecko.com/reference/coins-markets) (USD quotes, 24H/7D changes, sparklines) and [`/coins/{id}/market_chart`](https://docs.coingecko.com/reference/coins-id-market-chart) (aligned UTC closes for 30D/90D views and correlations).
- **Solana onchain reserves & discovery:** [`/onchain/networks/solana/tokens/multi/{mints}`](https://docs.coingecko.com/reference/tokens-data-contract-addresses) (GeckoTerminal `/api/v2` fallback in public mode) and `/onchain/pools/megafilter` for **Discover**.
- **Token depth & live quotes:** `/onchain/networks/solana/tokens/{mint}/ohlcv`, `top_holders`, `trades`, plus the [G1 WebSocket](https://docs.coingecko.com/websocket/onchainsimpletokenprice) relayed via a shared server-side SSE stream.
- **Safeguards:** Keys stay strictly server-side; requests are batched, cached, and rate-limited. No simulated prices or reserves.

## How Solana is used

- **Mint-level universe:** [`lib/universe.js`](lib/universe.js) maps 60 CoinGecko IDs across DeFi, Memes, DePIN, AI, Gaming, and Infra to canonical **Solana mint addresses** (not tickers).
- **Solana liquidity & DEX checks:** Token-side Solana pool reserves power the $1M breadth cohorts and reserve weighting; token drawers show Solana DEX OHLCV, top holders, recent swaps, and **Solscan** / **GeckoTerminal** links.
- **Raydium TVL scanner:** Independently fetches [Raydium daily pool TVL history](https://docs.raydium.io/api-reference/api-v3-endpoints/pools/get-pool-liquidity-history) to flag price vs. TVL divergence (without sending CoinGecko keys to Raydium).

## Product views & CLI export

**Rally fragility, historical breadth percentile, and daily movers:**

![Rally fragility, historical breadth and changes over two matched 24-hour windows](screenshots/research.png)

**Solana DEX OHLCV, global vs. DEX spread, and pool reserves (Jupiter):**

![Jupiter detail with Solana DEX candles, trading volume and token reserves](screenshots/pool.png)

**Research Studio — X card (1200 × 630), live embed, and newsletter drafts:**

![Research Studio with source attribution and X card](screenshots/report.png)

Generate the same brief headlessly for scheduled newsletters:

```sh
npm run --silent report -- 'http://127.0.0.1:3000/?period=24H&sector=DeFi&weight=reserve' > defi.txt
```

## Docs & checks

- **Formulas & methodology:** [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md)
- **Production ops, Railway deploy & rate limits:** [`docs/OPERATIONS.md`](docs/OPERATIONS.md)
- **Verify locally:** `npm test` · `npm run build` · `npm run audit:secrets` · `npm run test:browser`

---

Screenshots show historical snapshots, not current quotes. Not investment advice.  
Powered by [CoinGecko API](https://www.coingecko.com/en/api/) · Public onchain fallback: [GeckoTerminal](https://www.geckoterminal.com) · Pool TVL: [Raydium](https://raydium.io).
