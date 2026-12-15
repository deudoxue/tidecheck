# Tidecheck

**Solana market breadth, fragility analysis & research studio.**

When a basket of Solana tokens outperforms SOL, is the rally broad or driven by a single illiquid outlier? Tidecheck helps Solana writers and analysts verify the headline, inspect underlying onchain pools, and publish dated, CoinGecko-attributed briefs and X cards.

Built from scratch for **Long Tail: Analytics, Data & Media** (December 2026). Read-only — no wallet connection or trading permissions required.

**Live App:** [tidecheck-production.up.railway.app](https://tidecheck-production.up.railway.app/) · **Demo Video:** [Watch on X](https://x.com/pseudoxue/status/2132766170260574275) · **Guided Tour:** [`/?tour=1`](https://tidecheck-production.up.railway.app/?tour=1) · **Live Embed:** [`/?embed=1`](https://tidecheck-production.up.railway.app/?embed=1)

![Tidecheck overview — seven-day Solana basket vs SOL, market breadth by reserves, and single-token influence](screenshots/overview.webp)

---

## Highlights

- **Breadth & influence test** — Compare equal-weight vs. reserve-weight baskets and measure how removing the #1 mover changes the verdict.
- **Rally Fragility Index** — Score rallies (0–100) across five concentration stresses, check historical UTC percentiles, and inspect arithmetic via **Verify calculation**.
- **Onchain Solana verification** — Compare global spot against Solana DEX prices, OHLCV candles, top holders, recent swaps, and Raydium TVL divergence.
- **Research Studio & CLI** — Export attributed 1200 × 630 X PNG cards, live chart embeds (`?embed=1`), offline HTML snapshots, X threads, newsletter drafts, or automated CLI briefs.

| Solana DEX candles & reserves (Jupiter) | Research Studio & attributed X card |
| :---: | :---: |
| ![Jupiter detail with Solana DEX candles, trading volume and token reserves](screenshots/pool.webp) | ![Research Studio with source attribution and X card](screenshots/report.webp) |

---

## Quick start

Requires **Node.js 22.13+** and internet access. No external database is needed.

```sh
npm ci
npm run judge
```

`npm run judge` builds the app and opens the guided reviewer tour at `/?tour=1` with **no API key or sign-in required**.

| Mode | Command | Notes |
| :--- | :--- | :--- |
| **Guided review** | `npm run judge` | Local build + interactive tour (`/?tour=1`) |
| **Development** | `npm run dev` | Hot reload; open **Today’s story** for a 24H walkthrough |
| **Production server** | `npm run build && npm start` | Serves `http://127.0.0.1:3000/`, `/api/*`, `/share.png`, and `/api/stream` |
| **Headless brief CLI** | `npm run --silent report -- '<url>' > brief.txt` | Generates attributed text briefs for scheduled newsletters |

**Optional CoinGecko Analyst access:** Copy [`.env.example`](.env.example) to `.env.local` and set `COINGECKO_PRO_API_KEY` (Pro/Analyst key, server-side only — never prefix with `VITE_` or commit). This unlocks 30D/90D daily history, Discover, Solana OHLCV, top holders, swaps, and live WebSocket quotes. Public mode works out of the box without a key.

---

## How CoinGecko API is used

- **Market & daily history** — [`/coins/markets`](https://docs.coingecko.com/reference/coins-markets) supplies USD quotes, 24H/7D changes, and sparklines; [`/coins/{id}/market_chart`](https://docs.coingecko.com/reference/coins-id-market-chart) supplies aligned UTC daily closes for 30D/90D views and correlations.
- **Solana reserves & pool discovery** — [`/onchain/networks/solana/tokens/multi/{mints}`](https://docs.coingecko.com/reference/tokens-data-contract-addresses) supplies Solana token-side reserves and 24H DEX volume (with GeckoTerminal `/api/v2` fallback in public mode); `/onchain/pools/megafilter` powers **Discover**.
- **Token depth & live quotes** — `/onchain/networks/solana/tokens/{mint}/ohlcv`, `top_holders`, and `trades` power token inspection, paired with the [G1 WebSocket](https://docs.coingecko.com/websocket/onchainsimpletokenprice) relayed over a shared server-side SSE stream.
- **Data hygiene** — API keys stay server-side; requests are batched, cached, and rate-limited. No simulated prices or reserves.

## How Solana is used

- **Mint-level mapping** — [`lib/universe.js`](lib/universe.js) maps 60 CoinGecko IDs across DeFi, Memes, DePIN, AI, Gaming, and Infra directly to canonical **Solana mint addresses** (not tickers).
- **Onchain cohorts & DEX checks** — Token-side Solana pool reserves drive the $1M breadth cohorts and reserve weighting; token drawers show Solana DEX OHLCV, top holders, recent swaps, and **Solscan** / **GeckoTerminal** links.
- **Raydium TVL divergence** — Independently queries [Raydium daily pool TVL history](https://docs.raydium.io/api-reference/api-v3-endpoints/pools/get-pool-liquidity-history) to flag price vs. TVL divergence (without sending CoinGecko credentials to Raydium).

---

## Documentation & checks

- **Methodology & formulas:** [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md)
- **Production ops, Railway deploy & rate limits:** [`docs/OPERATIONS.md`](docs/OPERATIONS.md)
- **Local checks:** `npm test` · `npm run build` · `npm run audit:secrets` · `npm run test:browser`

---

Screenshots show historical snapshots, not current quotes. Not investment advice.

Powered by [CoinGecko API](https://www.coingecko.com/en/api/) · Public onchain fallback: [GeckoTerminal](https://www.geckoterminal.com) · Pool TVL: [Raydium](https://raydium.io).
