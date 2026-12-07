# Hackathon Submission Kit — `CONTOUR`

Copy-paste ready fields for [`https://hackathons.solana.com/hackathons/perps-and-prediction-markets`](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).

---

## 1. Project Name & Tagline
- **Repository:** https://github.com/arshiaxbt/contour
- **Live GitHub Pages:** https://arshiaxbt.github.io/contour/
- **Project Name:** `CONTOUR`
- **Tagline (1-liner):** Structured non-linear perps, volatility straddles, 2D early-exit heatmaps, and multi-outcome Dutch-Book arbitrage settled via on-chain Pyth oracles on Solana `pm-AMM` — with `$0.00` wick-liquidation risk.
- **Tracks / Bounties Targeted:**
  - Solana Foundation Main Track (Perps & Prediction Markets)
  - PREDICT Spark Bounty (*Best use of the `pm-AMM`*)

---

## 2. Project Description (Copy-Paste Ready)

### The Problem
Perp traders on Solana can only express 1D linear direction (`Long` / `Short`) and routinely get wick-liquidated on both sides during volatile macro catalysts. Meanwhile, on-chain options chains suffer from fragmented order-book liquidity, and standard CPMM prediction markets bleed LPs dry via Loss-Versus-Rebalancing (LVR) near expiry.

### What CONTOUR v2 Builds
**CONTOUR** is an institutional non-linear perpetuals & structured payoff workbench built natively on Solana's Paradigm **`pm-AMM`** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), engineered after an empirical audit of 196 public hackathon repositories and verified live against Solana Devnet:

1. **TradingView v5 Chart with Custom `ISeriesPrimitive` Profit Bands & Volatility Cone:** Renders live `1m / 5m / 15m / 1h` candles + translucent volume histogram + HiDPI shaded profit/loss zones (`PayoffPriceBandsPrimitive`), right-axis `BE` breakeven pills, toggleable `±1σ` / `±2σ` log-normal volatility cone (`VolatilityConePrimitive`), closed-form Gaussian `IV%`, clickable probability ladder (`Click` cycles weight, `Shift+Click` flips Yes/No, surfaces Pyth fair-value edge), and an instant 4-rung `O(1)` **Virtual AMM Depth** impact ladder.
2. **Payoff Sculptor 2.0 (Multi-Horizon Curves + Interactive 2D `Price × Time` Heatmap):** Composes contiguous `GroupMarket` price bands into 1-click **Breakout Straddles**, **Range Condors**, **Zero-Liq Bull Turbos**, **Tail Crash Shields**, and **Custom** contours (`1–5` hotkeys). Plots **Expiry** payoff alongside live dynamic `pm-AMM` **Early exit now** and **Mid-life** MTM curves and the dashed **10x Perp liquidation cliff** — or toggle (`H`) to an interactive **2D `Price × Time` Early-Exit `<canvas>` Heatmap**. Paired with 3 plain-English clickable Scenario Cards, a 6-metric Greeks & risk strip (`Win prob.`, `Pyth EV`, `Δ/1%`, `Γ`, `Θ/d`, Brownian Reflection `10x wick liq % vs 0%`), and `O(1)` `requestAnimationFrame` + keyboard scrubbing.
3. **Live Solana Devnet BPF `simulateTransaction` Transaction X-Ray & Atomic Multi-Leg Bundling:** Every strategy packs `ComputeBudget` + idempotent `YES/NO` ATAs + `<= 2` `pm_amm::swap` calls (`<= 1.39M CU`, `<= 1,200B`) into a single atomic Solana transaction (automatically splitting excess legs or ATA setup via `signAllTransactions`). Opening **Transaction X-Ray (`X`)** runs live Devnet `VersionedTransaction` `simulateTransaction({ replaceRecentBlockhash: true, sigVerify: false })` right inside the order dock — displaying exact BPF compute units (`1,362,475 / 1.4M CU`), serialized byte size (`830 / 1232 B`), 1%/1% DAO/Creator fee split, and missing ATA rent before signing.
4. **Live Multi-Outcome Dutch-Book Coherence Arbitrage:** Continuously scans all loaded `GroupMarket` strips across both `cUSDC` and `mUSDC` collateral and computes exact **net-of-2%-fee** risk-free arbitrage bundles whenever $\sum P_i \neq 100\%$ (`Buy All N YES` when under-sum, or `Buy All N NO` guaranteeing $(N-1)\cdot Q$ payout when over-sum).
5. **Direct Solana WebSocket Pyth `PriceUpdateV2` Streaming & Full `pm-AMM` Coverage:** Streams 134-byte on-chain Devnet Pyth Push accounts (`SOL/USD`, `BTC/USD`, `ETH/USD`) via `connection.onAccountChange` with zero API keys (immune to Hermes 401 token walls). Integrates **1-click `Flatten all`** atomic exits, **0%-fee `Redeem pairs`** (`client.ix.redeemPair`), full **Quant Lab LP Deposit + Withdraw + `lpPositionPnl` + `claimLpResiduals`**, **BetVault v2 Duels** (`Commit` / `Launch AMM` / `Claim` / `Refund` + `?vault=<pda>` deep links), **`⌘K` Command Palette** (`0ms` open), lossless shareable strategy URLs, native Wallet Standard (`Solflare` / `Phantom`), pre-funded Devnet Demo Account (`24,980 cUSDC + 0.30 SOL`), and a `390px` mobile sticky drawer.

### Verified Engineering Quality (`QA_STRICT=1`)
- **Tests:** `16/16` Vitest unit + live Devnet E2E tests passing in `1.29s`.
- **Core Web Vitals (Playwright Chromium):** `TTFB 9ms`, `FCP 296ms`, `LCP 296ms` (`184ms` on `/contour/` subpath), `CLS 0.0646` (`0.0000` post-interaction), `JS transfer 399.7 KB`, max chunk `362 kB` (`108 kB` gzip, zero chunk warnings).
- **Accessibility:** `0` WCAG 2.1 AA contrast violations (`>= 4.5:1`), `0px` horizontal overflow, `0` missing ARIA names, and `0` orphaned inputs across all 6 audited desktop and `390px` mobile surfaces.

### Why `pm-AMM` Over CPMM / LMSR / CLOB?
Continuous multi-strike structured perps require passive liquidity that survives until settlement. On a constant-product AMM (`x · y = k`), LVR explodes as $1/\sqrt{T - t}$ near expiry; on a CLOB, market makers won't quote 4+ thin strikes on short expiries. `pm-AMM`'s Gaussian invariant with dynamic liquidity decay $L_{\text{eff}}(t) = L_0\sqrt{T-t}$ holds LP LVR strictly uniform from launch to expiry, enabling deep passive multi-leg convexity strips (`L_eff` up to `5,293 mUSDC`) with deterministic accrual-aware pricing and live early-exit mark-to-market liquidity.

### Why Solana?
Atomic multi-leg composability: executing 2 Gaussian AMM swaps + ATA checks in **<400ms for fractions of a cent** in one atomic transaction — while streaming Pyth `PriceUpdateV2` oracle state via Solana WebSockets and verifying BPF compute units via live `simulateTransaction` — unlocks `$5–$100` structured volatility strategies that are economically impossible on Ethereum or fragmented L2 rollups.

---

## 3. Live On-Chain Devnet Deployment Proof (Authoritative)
All transactions below were deployed and confirmed on Solana Devnet under `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`):
- **CONTOUR Collateral (`cUSDC`):** [`Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`](https://solscan.io/account/Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7?cluster=devnet)
- **Evergreen 9-Day 4-Leg `CTR|SOL` Strip:** [`6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ`](https://solscan.io/account/6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ?cluster=devnet)
- **Evergreen 9-Day 4-Leg `CTR|BTC` Strip:** [`9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo`](https://solscan.io/account/9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo?cluster=devnet)
- **Evergreen 9-Day 4-Leg `CTR|ETH` Strip:** [`7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH`](https://solscan.io/account/7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH?cluster=devnet)
- **Live Atomic 2-Leg Swaps:**
  - Demo Player SOL Breakout Straddle (1-tx atomic): [`4d7pnUeY…`](https://solscan.io/tx/4d7pnUeYZgYHJnBfDwny6X6gsVsmwwEaHM5LS52Np3X6NV9NEuQzvESuCeTMZtsM9WB7QcdfrUfUwp2xKvckdR6L?cluster=devnet)
  - Builder SOL Breakout Straddle: [`4rmavtmd…`](https://solscan.io/tx/4rmavtmdUYRRrwGH2AKTfFKnncMatH5QsMvsABsPGBNp5S8K7o8vtYg9dUst7RiL5329DGGhBE1TnZCVjjrEhbPK?cluster=devnet)
  - BTC Range Condor: [`5zt2UfCh…`](https://solscan.io/tx/5zt2UfChKQfpyapN2x5NRT1jibjQpunyU32wGGoaBGAYDT8t2EDY18iZ3ZNgKtYE1xxpxoMgnaKTd6ZaXjh2KDTE?cluster=devnet)
  - ETH Zero-Liq Bull Turbo: [`3mMCTins…`](https://solscan.io/tx/3mMCTins7upi7BvWSFnj4hvEhRmGXuLpmaMtsxDj488NtDyf6BmbMyFqXT9GEZS1cDi1x4dS9fqMgjSXae9xuUd?cluster=devnet)
- **Live End-to-End 5-Minute Pyth Settlement & Claim Proof (`SOL > $61.04`):**
  - Market PDA: [`EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j`](https://solscan.io/account/EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j?cluster=devnet)
  - On-Chain Pyth `PriceUpdateV2` Snapshot: `SOL = $60.9052 (±$0.0151)` -> `NO` won
  - `resolveMarket` Tx: [`4hGktMzX…`](https://solscan.io/tx/4hGktMzXTgNrY6PWGeZAhPLbcRZiQK1WxH9RahNVN4E5rzCN4v34Jay4gQcLPDgcjP4H5Aa2mkafrrhPQyMRg1Lh?cluster=devnet)
  - `claimWinnings` Tx: [`6UNYEvum…`](https://solscan.io/tx/6UNYEvum6FTbuz2v17nNMbLTRtV674VHHiHB5nAEHy8eVsRrawrttvZ3K63bUwBsb4CXJzZXdSDTNXFAUxaotTH?cluster=devnet)
- **Live `BetVault v2` Duels:** [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL) & [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC)
- **Pre-Funded Judge Demo Player Wallet:** `HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR` (`24,980 cUSDC + 0.30 SOL`, 24 YES/NO ATAs pre-initialized, 2 live open SOL Straddle positions on page load)

---

## 4. 2-Minute Demo Video Script (Shot-by-Shot)

- **0:00 – 0:20 | The Hook (Above-the-Fold Terminal):** Open live `CONTOUR` URL on `1440×900`. Point to the live Solana WebSocket Pyth price (`SOL/USD`), the TradingView v5 candlestick canvas overlaid with shaded profit/loss bands, right-axis `BE` badges, `±1σ`/`±2σ` volatility cone, closed-form `IV%`, and clickable probability + virtual AMM depth ladder. *"Linear perps liquidate you on wicks; CONTOUR packs multi-leg `pm-AMM` swaps into 1 atomic Solana tx for zero-liquidation volatility perps."*
- **0:20 – 0:55 | Payoff Sculptor 2.0, 2D Heatmap & BPF Transaction X-Ray:** Press `1–4` (`Straddle`, `Condor`, `Bull turbo`, `Crash shield`) and click a band on the ladder to sculpt custom payoffs. Highlight the green Expiry curve, smooth blue dynamic `pm-AMM` Early-exit curve, dashed red `10x perp liquidated` cliff, 3 plain-English Scenario Cards, and `10x wick liq % vs 0%`. Press `H` to reveal the interactive **2D `Price × Time` early-exit heatmap**, then press `X` to open **Transaction X-Ray** showing live Devnet `simulateTransaction` (`1,362,475 / 1.4M CU`, `830 / 1232 B`).
- **0:55 – 1:25 | `⌘K` Command Palette & Live Dutch-Book Arbitrage:** Press `⌘K` to jump straight to `SOL Band` / `BTC Dec 16`, switch to the **Arbitrage** tab, and show CONTOUR surfacing live net-of-2%-fee risk-free Dutch-Book arbitrages with exact per-leg sizing.
- **1:25 – 1:50 | Full Position & LP Lifecycle (`Flatten all`, `Duels`, `Liquidity & LVR`):** Show the live `Positions (2)` blotter with `Flatten all`, `Redeem pairs (0% fee)`, and on-chain Pyth resolution/claim proofs; switch to **`Duels`** (`BetVault v2` with `?vault=` deep links) and **`Liquidity & LVR`** (`Deposit`/`Withdraw`, live `lpPositionPnl`, and Uniform-LVR vs. CPMM curve).
- **1:50 – 2:00 | Close:** Click `Share` to copy a full lossless strategy URL and sign off: *"CONTOUR: institutional zero-liquidation structured perps and multi-leg coherence arbitrage on Solana `pm-AMM`."*
