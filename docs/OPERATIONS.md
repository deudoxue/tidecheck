# Tidecheck Operations, Security & Verification Guide

This document covers production deployment, caching, TLS/reverse proxy setup, CoinGecko API budget guards, load testing, and verification commands.

## Production server & caching

Run the production server after building:

```sh
npm run build
npm start
```

By default it listens on `http://127.0.0.1:3000/`. Keep the Node process running—a static copy of `dist` cannot serve `/api/*`, dynamic `/share.png` Open Graph previews, or the `/api/stream` SSE quote stream. `vite preview` is for local UI review only.

- **Encrypted snapshot cache:** production snapshots are shared across processes using the same private local directory (`TIDECHECK_CACHE_DIR`, default `~/.cache/tidecheck`, owner-only `0700`, outside this project). Separate Analyst and public market files, daily closes, and pool observations are encrypted with AES-GCM. The key lives alongside them: protect the whole directory, not just the files. This is a single-host design, not a distributed lock service.
- **UTC rollover:** on UTC rollover, daily rows shift by calendar day and only missing tails are requested. Missing prices stay missing. A cold daily-history fetch can require up to 61 requests.
- **Prewarming & health endpoints:** with Analyst access enabled, `npm start` warms shared feeds and checks for upcoming refreshes every 10 seconds, even without visitors. Set `TIDECHECK_PREWARM=0` for demand-only operation. A failed refresh can retain the last market reading for up to one hour and the previous UTC day’s daily feeds, without fabricating a fresh timestamp.
  - `/healthz` reports HTTP liveness and individual source status without credentials or balances (does not require provider freshness).
  - `/readyz` requires fresh or partial market coverage (demand-only mode needs a market request first).
- **Retention & purge:** at the exclusive Analyst access cutoff (`TIDECHECK_ANALYST_UNTIL`, default `2027-01-01`), the running server removes Analyst market and history snapshots; a stopped server checks on startup. To erase all stored snapshots and the encryption key, stop every worker sharing `TIDECHECK_CACHE_DIR` and run:
  ```sh
  npm run cache:purge -- --confirm
  ```
  This does not reset the usage ledger, erase host backups, or delete user downloads. In the browser, **Privacy policy → Clear local data** removes Tidecheck settings, alerts, watchlist, saved overview, layouts, comparisons, and report history, then reloads with defaults.

## HTTPS, reverse proxy & contact configuration

For any non-local origin:

- Configure `TIDECHECK_CONTACT` with the operator’s real public email.
- Set a log and backup retention policy with your host.
- **Direct HTTPS:** set `TIDECHECK_TLS_CERT` and `TIDECHECK_TLS_KEY` to certificate and key paths and `TIDECHECK_ORIGIN` to the canonical HTTPS origin (no trailing slash).
- **Behind a reverse proxy:** set `TIDECHECK_ORIGIN` to the canonical HTTPS origin and `TIDECHECK_PROXY` to one verified proxy IP (for example `127.0.0.1` for local Nginx/Caddy). Restrict access to that proxy, overwrite `X-Forwarded-Proto` and `X-Forwarded-For` with `https` and a single verified address, disable response buffering for `/api/stream`, and allow idle intervals between heartbeats. Other peers cannot assert a forwarded IP.
- **Managed HTTPS PaaS (Railway):** set `TIDECHECK_PROXY=private` (enabled automatically on Railway when `RAILWAY_ENVIRONMENT_ID` and a public domain are present). In this mode only private/CGNAT/ULA peer connections with `X-Forwarded-Proto: https` and a host matching `TIDECHECK_ORIGIN` (or `https://$RAILWAY_PUBLIC_DOMAIN`) are accepted; internal `/healthz` and `/readyz` probes without forwarding headers remain reachable from the private network.
- Only `?embed=1` allows framing (`frame-ancestors`) by HTTPS sites and local development origins.

## Deploying on Railway

The repository includes [`Dockerfile`](../Dockerfile), [`.dockerignore`](../.dockerignore), and [`railway.json`](../railway.json) configured for Node 24, `sharp` SVG-to-PNG fonts (`fontconfig`, `fonts-dejavu-core`, `fonts-liberation`), an isolated `0700` cache directory (`/var/cache/tidecheck`), and `/healthz` healthchecks.

1. Create a new Railway project from the public GitHub repository.
2. In **Settings → Networking**, click **Generate Domain** to assign an HTTPS domain (`RAILWAY_PUBLIC_DOMAIN` is picked up automatically, or set `TIDECHECK_ORIGIN` for a custom domain).
3. In **Variables**, configure:
   - `TIDECHECK_CONTACT` — operator public contact email (required for non-local origins).
   - `COINGECKO_PRO_API_KEY` — optional CoinGecko Analyst/Pro key (server-side only; omit for public mode).
4. Verify `https://<your-domain>/healthz`, `https://<your-domain>/readyz`, `https://<your-domain>/?tour=1`, and `https://<your-domain>/share.png` in a signed-out browser.

## Rate limits, budget ledger & WebSocket caps

- **Endpoint validation:** market APIs permit same-origin browser reads and direct CLI `GET` requests only on fixed paths, tracked tokens, periods, and pool filters. Upstream redirects are not followed.
- **Client & process limits:** requests share **60 per client IP and 360 per process per rolling minute**. Upstream minute/day budgets are tracked separately:
  - Market: `6 / min`, `900 / day`
  - Daily histories: `61 / min`, `244 / day`
  - Onchain detail & discovery: `40 / min`, `1,200 / day`
  - Raydium TVL history: `60 / min`, `600 / day`
  - Local limits return HTTP `429` with `Retry-After`.
- **Live quote streams (`/api/stream`):** capped at **3 concurrent streams per IP** and **24 per process** (`TIDECHECK_STREAM_LIMIT`, range `1–128`) for up to 10 minutes each. A single shared upstream CoinGecko WebSocket enforces **12 connections / 1,200 frames per minute** and **240 connections / 60,000 frames per day**. Route `/api/stream` to a single worker to keep one shared upstream subscription across readers.
- **Persistent Analyst budget ledger:** in production, a separate SQLite ledger persists the Analyst REST budget (`TIDECHECK_DAILY_CALLS`, default `2,400` attempts per UTC day; `0` disables paid calls). Workers sharing the cache volume coordinate provider pauses and `/key` balance polls (at most every 15 minutes, subject to budget).
  - Check remaining budget locally without spending an API call:
    ```sh
    npm run budget
    ```
    Exit codes: `0` = OK or disabled, `1` = warning or blocked, `2` = no usable ledger. Do not expose the ledger or operator logs publicly.
  - `TIDECHECK_CREDIT_FLOOR` reserves `100` estimated monthly credits by default after the first successful account check (including an estimate of 1 credit per 10 upstream WebSocket messages, rounded up per connection). This is an estimate, not a billing statement; use a dedicated key and monitor provider usage directly.
  - At expiry (`TIDECHECK_ANALYST_UNTIL`), exhausted budget, or provider cooldown, market reads automatically fall back to public mode (subject to public availability). Only extend the cutoff if your CoinGecko access is renewed.

## Security, privacy & load testing

- **Credential scan:** run `npm run audit:secrets` after building. It scans the working tree and browser bundle for configured CoinGecko credentials and common token patterns, verifies `.env.example` and `.gitignore` rules, and never prints matching secrets. Root `.env*` files, `node_modules`, and `.git` metadata are excluded (this is not a Git history scan—never commit real secrets, even temporarily).
- **Privacy & telemetry:** the footer explains storage, financial risk, source ownership, and privacy. Performance reporting includes numeric timings, layout shift, and error counts only; Do Not Track and Global Privacy Control opt out automatically. Do not expose Vite dev server or `TIDECHECK_CACHE_DIR`. Review the operator’s privacy terms, retention policy, and CoinGecko license before external release.
- **Load test:** after building and installing Chromium, `npm run load` exercises a private loopback server with real Analyst feeds and the shared ledger (this can spend API credits on startup, cache misses, and live updates). Each 10/50/100-reader wave combines two Chromium sessions with concurrent HTTP clients and one streaming request per reader. Run a single wave across the default cap with:
  ```sh
  npm run load -- 25
  ```
  Success P95 excludes rejected requests; expect stream throttling above `TIDECHECK_STREAM_LIMIT`.

## Verification commands

```sh
npm test
npm run build
npm run audit:secrets
npm audit
```

For local cross-browser and accessibility checks:

```sh
npx playwright install --only-shell chromium firefox webkit
npm run test:browser
```

The CI workflow checks builds and unit tests. WebKit is not a substitute for testing Safari on real hardware, and the virtual screen reader is not VoiceOver.
