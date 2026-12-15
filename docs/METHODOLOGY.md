# Tidecheck Methodology & Data Definitions

This document details the exact statistical definitions, coverage rules, and limits behind Tidecheck's market breadth, fragility, and regime calculations.

## Reading the numbers

- The dashboard uses the fixed **Core Universe** (60 curated Solana tokens across DeFi, Memes, DePIN, AI, Gaming, and Infra in [`lib/universe.js`](../lib/universe.js)). **Discover** uses up to eight CoinGecko Megafilter pages per 15-minute scan. Duplicate base mints do not receive extra votes. The 24H comparison is separate from Core and pauses for stale or unaligned SOL readings.
- Market quotes must be no older than 30 minutes at retrieval. A missing sparkline does not disqualify a valid quoted return. A chart labeled **Matched** uses only complete paths and renormalizes their weights. The headline and table still count every eligible return.
- The Raydium comparison uses timestamped CoinGecko UTC closes when available, otherwise clearly marked approximate hourly samples, never both in one scan. Daily history waits for the [provider’s publication window](https://docs.coingecko.com/reference/coins-id-market-chart) and checks SOL before requesting the remaining closes.
- The reserve selector under **Market breadth** lets you compare fixed cuts or P25/P50/P75 (nearest rank, ties on the upper side). This changes only that breakdown. Regime rules, fragility, and reports retain the common $1M reference.
- **Intelligence → Fragility validation** uses the first collected Core snapshot per UTC day, up to 180 days, separated by source. The production server encrypts these alongside other market observations; local Vite sessions keep them in memory. Only actual dated membership and reserves count. Missed days stay empty. Prior rally scores, weight sensitivity, and seven-day outcomes include sample sizes and observed spread, not a forecast. A separate price-only study uses UTC closes and the current list; it cannot reconstruct historical liquidity or eliminate survivorship bias.
- Click the token/reserve counts near the title for **Data coverage**. The denominators are the full selection for returns and tokens with complete returns for reserves and DEX volume. Compare server retrieval, underlying global quote times, and the daily close separately. A missing reserve is not a zero. Select **Market regime** in the top strip for the evidence behind the classification.

## Rally Fragility Index

**Rally Fragility Index** is descriptive, not a loss probability. For a basket up at least 0.5%, it averages five stresses on a 0–100 scale:

1. Combined share of the top three positive contributors out of total gross gains.
2. Share of eligible tokens not beating SOL.
3. Relative return lost without the leading contributor (clipped to 0–100%).
4. Absolute breadth gap across the $1M Solana reserve split.
5. Absolute equal-weight vs. reserve-weight return difference divided by the sum of their absolute values.

It requires five positive reserves and at least three observations per reserve cohort. The sensitivity range drops one factor at a time and reweights the other four.

## Historical percentile & daily changes

- **Historical percentile** counts strictly lower breadth in at least 20 prior, possibly overlapping daily windows. The same five or more current constituents must have uninterrupted closes; ties stay in the denominator. This is subject to survivorship bias.
- **What changed since yesterday** instead compares two adjacent approximate 24h sparkline returns with matched tokens and equal weights.
- Choose **Verify calculation** for exact inputs and arithmetic, or **Save PNG** for a dated, credited finding.

## Market regime

These descriptive thresholds apply to the selected period, not the independent daily liquidity scan. At least five tokens must have positive basket weights. Count each once by **USD direction**, not by whether it beat SOL; unchanged tokens remain in the denominator. Only the basket return and each token’s contribution use the selected weights.

- At or above **+0.5%**, a **broad-based rally** requires at least 60% rising and no token contributing at least half of weighted gross gains. Otherwise it is a **concentrated rally**.
- At or below **−0.5%**, **defensive rotation (proxy)** takes precedence if the mean return at $1M or more of current reserves exceeds the smaller cohort’s mean by at least 2 percentage points (requiring three observed tokens per cohort and excluding unknown reserves). This is not proof of capital flows. Otherwise a **broad-based decline** requires at least 60% falling.
- Other combinations are **mixed**. Fewer than five eligible tokens yield **insufficient sample**, never a directional label. These rules are not a forecast.

## Historical regime study

In **Intelligence**, use the timeline’s arrow keys or jump to a switch. Each UTC close uses a rolling window of the selected length and at least five tokens with uninterrupted prices plus SOL. Only equal weights are used: current reserves cannot establish past liquidity or defensive rotation. Striped gaps break runs and do not count in frequencies.

The study compares the share beating SOL one day before and one day after each switch on the same eligible tokens. The later reading never determines the label. Sensitivity changes just one threshold at a time. Overlapping windows, changing coverage, and survivorship make this descriptive, not a predictive backtest.

Coverage labels refer to the input behind each finding. Fewer than five observations or members of a compared group is a limited sample. Partial means some expected inputs were missing. A stale label overrides those assessments. Complete coverage does not establish accuracy.

## Measures & formulas

- **Breadth:** number of tokens with USD return strictly greater than SOL’s, divided by the count with complete price data. A token can beat SOL while falling. **vs SOL** is the difference in percentage points. Comparisons use unrounded values.
- **Basket:** average return, equally weighted or weighted by current token-side reserve share. The chart starts at zero, uses intermediate hourly samples relative to the implied starting price, and ends at the quoted return. Sample times are approximate because sparklines have no timestamps. Current weights are descriptive, not a historical trading strategy.
- **Influence (Leave-one-out):** for each token with weight `w` and return `r`, recompute the basket return `B` without it as `(B − w × r) / (1 − w)`. Show the largest absolute change if it rounds to at least 0.01 percentage points and a basket remains.
- **Concentration:** the three largest positive weighted returns divided by all positive weighted returns, before losses. A verdict reversal means removing one constituent changes which side of SOL the basket finishes on, not that the asset caused other prices to move.
- **Volatility:** sample standard deviation of consecutive log returns, not annualized. The comparison table uses daily basket observations. Onchain charts use the indicated candle interval and include the latest potentially incomplete bar. Gaps or fewer than three closes preclude an estimate.
- **Rolling breadth:** each of 144 observations compares the previous 24 hours of hourly samples to SOL. The change is measured against 24 samples earlier, not a shift since the start of the week. Latest sampled returns can differ from current quotes.
- **Narrative rotation:** compares the median excess return over SOL for the latest sampled day against the preceding day. The largest upward shift ranks first, not necessarily the strongest return. Sector focus filters the chart; the ranking keeps the whole basket as context. This is price momentum, not capital flows or market share.
- **Liquidity divergence:** compares approximate USD price moves with the change in two-sided USD pool TVL over the same UTC day. Opposite directions can reflect changes in the other asset’s price or pool composition, not necessarily withdrawals or deposits. Only pools with matching observations count. These daily comparisons are independent of the main period selector.
- **Limits:** the fixed list and editorial sectors are not a census of Solana. Missing histories are excluded. Missing reserves do not enter either cohort or reserve weights. The $1M cutoff is descriptive, not a safety threshold. Reserves do not measure executable depth. DEX volume is always 24 hours. Not investment advice.
