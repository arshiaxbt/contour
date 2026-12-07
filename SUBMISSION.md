# Hackathon Submission Kit — `CONTOUR` (v5)

Copy-paste ready fields for [`https://hackathons.solana.com/hackathons/perps-and-prediction-markets`](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).

---

## 1. Project Name & Tagline
- **Repository:** https://github.com/arshiaxbt/contour
- **Live GitHub Pages:** https://arshiaxbt.github.io/contour/
- **Project Name:** `CONTOUR`
- **Tagline (1-liner):** Structured non-linear perps, closed-form `Equalize` & `Kelly EV` volatility payoff sculpting, cross-asset Pyth alpha scanning, 300-bar wick liquidation backtesting, and Dutch-Book arbitrage on Solana `pm-AMM` — with `$0.00` wick-liquidation risk.
- **Tracks / Bounties Targeted:**
  - Solana Foundation Main Track (Perps & Prediction Markets)
  - PREDICT Spark Bounty (*Best use of the `pm-AMM`*)

---

## 2. Project Description (Copy-Paste Ready)

### The Problem
Perp traders on Solana can only express 1D linear direction (`Long` / `Short`) and routinely get wick-liquidated on both sides during volatile macro catalysts (`-9.2%` move wipes out `10x` leverage and `-4.6%` wipes out `20x` even if spot rebounds minutes later). Meanwhile, on-chain options chains suffer from fragmented order-book liquidity, and standard CPMM prediction markets bleed LPs dry via Loss-Versus-Rebalancing (LVR) near expiry.

### What CONTOUR v5 Builds
**CONTOUR v5** is a locked `100dvh` institutional non-linear perpetuals, volatility sculpting, and oracle-alpha workbench built natively on Solana's Paradigm **`pm-AMM`** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), formalized in [`DESIGN.md`](DESIGN.md) (`@google/design.md lint`: `0` errors, `0` warnings) & [`docs/ENHANCED_PROMPT.md`](docs/ENHANCED_PROMPT.md), audited to **`100/100` (`1.00`) Lighthouse Accessibility on both Desktop & Mobile**, routed over Dual OrbitFlare (`14ms` WSS) + Helius hedged RPC infrastructure, and verified live across 27 Solana Devnet markets:

1. **Direct-Manipulation Payoff Sculptor v5 with Closed-Form `Equalize` & Pyth `Kelly EV` Optimizers:**
   - **`Equalize` Wing Balancer (`solveEqualPayoutWeights`)**: Solves the inverse Gaussian `pm-AMM` curve so skewed leg probabilities or unequal `L_eff` depths deliver **identical dollar payouts** across every active target zone.
   - **`Kelly EV` Pyth Fair-Value Optimizer (`solveKellyEdgeWeights`)**: Compares closed-form Pyth log-normal fair probabilities against post-2%-fee `pm-AMM` prices across both `Yes` and `No` sides, sizing fractional-Kelly weights into mispriced bands in 1 click.
   - Overlays the Jade/Cobalt split-shaded Pyth Log-Normal terminal PDF bell over discrete `pm-AMM` implied band density columns, exact-step **Expiry** plateaus, smooth `T+0` **Early exit now** and **Mid-life** MTM curves, dashed **10x Perp liquidation** cliffs, hollow `$0` `BE` nodes, full-height `120Hz` draggable band pillars, single-row fluid `role="slider"` allocation strip, `@number-flow/react` Greeks, and an interactive **2D `Price × Time` `<canvas>` Heatmap** (`H`).
2. **Cross-Asset Implied Volatility & Pyth Statistical Alpha Desk (`AlphaScannerPanel`):**
   - Scans all 7 loaded strips (27 live markets across `cUSDC` and `mUSDC`) simultaneously — surfacing Cross-Asset Implied Volatility (`SOL IV`, `BTC IV`, `ETH IV`), **Dutch-Book Coherence Arbitrage** (locked net-of-2%-fee risk-free profit whenever $\sum P_i \neq 100\%$), and **Best Pyth Fair-Value Leg Edge** (`1-click Load arb` or `Load Pyth edge`).
3. **300-Bar Real Historical `5x / 10x / 20x` Wick Liquidation Backtester & 2x Retina (`1200×630`) Share Card:**
   - Replays 300 real historical `15m` / `1h` Binance US & Kraken OHLC candles (`Max whipsaw` sub-window optimizer, `24h`, `48h`, `72h` pre-warmed post-LCP for `0ms` open), comparing CONTOUR (`$0.00` wick liquidation) against isolated **`5x` (`-18.4%`), `10x` (`-9.2%`), and `20x` (`-4.6%`)** linear perpetuals with an underlying spot & intra-candle wick trace.
   - Exports a razor-sharp `1200×630` 2x Retina PNG strategy or position card (`Download PNG`, `Copy image`, lossless canonical URL).
4. **Locked `100dvh` Resizable Split-Pane Workbench + Baseline Web Platform (`Modern Web Guidance`) + `vaul` Mobile Drawer:**
   - Desktop runs a zero-page-scroll `100dvh` resizable split-pane workspace (`react-resizable-panels` v4 `Group`/`Panel`/`Separator`) with inner `@container` inline-size responsive panes, perceptual `color-mix(in oklab, ...)` semantic surfaces, `text-wrap: balance/pretty`, `@starting-style` top-layer floating dialogs, `scrollbar-gutter: stable`, `@media (forced-colors: active)` support, and 2D-resizable TradingView v5 `ISeriesPrimitive` charts; mobile frames 42 crisp candles + volatility cone on `390px` viewports with a **`vaul`** slide-up order drawer.
   - Toggle `Pro` <-> **`Express` Thesis Mode** (`?desk=express`) and Blotter views with reduced-motion-guarded `document.startViewTransition` for 4 live 1-tap thesis cards (*Volatility breakout*, *Range chop yield*, *Convex bull surge*, *Dutch-book arbitrage*).
5. **Dual OrbitFlare (`14ms` WSS) + Helius Hedged RPC Router, BPF X-Ray, Live Tape & Full-Stack Seeded Demo Account:**
   - Scores OrbitFlare Developer (`14ms` WSS `slotSubscribe` hedged telemetry) and Helius Developer (CORS JSON-RPC + Enhanced REST) with wall-clock-adjusted slot sync, simultaneous dual-broadcast tx landing, dynamic `getRecentPrioritizationFees`, live Devnet `VersionedTransaction` **Transaction X-Ray (`X`)**, and a real-time decoded **`pm-AMM` On-Chain Trade Tape**.
   - Zero-`DM Sans` bespoke headless `useWallet()` modal + dual-collateral pre-funded Judge Demo Account holding **`24,980 cUSDC + 1,000 mUSDC + 0.30 SOL`**, **2 live open SOL Straddle positions**, a **live `$50 cUSDC` LP position** (`Live LP position: $49.99 (9.4% share)` in `Liquidity & LVR`), a **live `$25 cUSDC` `SOL Duel` commitment**, and pre-initialized `SOL Band` `mUSDC` ATAs.

### Verified Engineering Quality (`QA_STRICT=1` & Lighthouse `100/100`)
- **Design System Specification:** Canonical [`DESIGN.md`](DESIGN.md) (`@google/design.md lint DESIGN.md`: `0` errors, `0` warnings across 29 colors, 11 typography scales, 7 rounding levels, 9 spacing tokens, and 21 components) + [`docs/ENHANCED_PROMPT.md`](docs/ENHANCED_PROMPT.md) (`stitch-skills` `extract-design-md` + `enhance-prompt`).
- **Chrome DevTools MCP (`a11y-debugging`) Lighthouse Accessibility:** **`100/100` (`1.00`) on both Desktop and Mobile** (`0` failing a11y audits, `0` browser issues), strict `h1 -> h2 -> h3` heading outline, `.skip-link` (`#main-workbench`), `.sr-only` `aria-live="polite"` status announcer, WAI-ARIA roving `tablist`/`tab`/`tabpanel` keyboard navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End`), and cyclic `Tab`/`Shift+Tab` modal focus traps with `Escape` focus restoration.
- **Tests:** `29/29` Vitest unit + `quant-v4` + dual-RPC router + live Solana Devnet E2E tests passing across `8` suites.
- **Core Web Vitals (Playwright Chromium on `/` & `/contour/`):** `TTFB 4ms` (`3ms` subpath), `FCP 272ms` (`268ms` subpath), `LCP 272ms` (`268ms` subpath), `CLS 0.0256` (`0.0245` subpath; `0.0897` post-16-feature nav), `JS transfer 464.3 KB` (`1,526.3 KB` decoded), `CSS 10.9 KB` (zero `DM Sans`, zero chunk warnings).
- **Strict Gate (`16/16` features, `17/17` WCAG 2.1 AA surfaces):** `0` console/page/404 errors, `0` leaked secrets, `0` WCAG 2.1 AA contrast violations (`>= 4.5:1`), `0px` horizontal overflow, `0` missing ARIA names, `0` orphaned inputs, `0` broken `aria-controls`/`aria-labelledby` references, `0` positive `tabindex`, and `0` undersized touch targets across desktop (`1440×900@2x`) and mobile (`390×844@2x`).
- **Skills Applied (`23`):** `a11y-debugging`, `better-ui`, `design-md`, `emil-design-eng`, `enhance-prompt`, `extract-design-md`, `frontend-design`, `gemini-frontend-design`, `helius`, `helius-dflow`, `helius-phantom`, `impeccable`, `modern-web-guidance`, `orbitflare`, `pm-amm`, `restraint`, `safe-solana-builder`, `solana-dev`, `superpowers-verification`, `svm`, `vercel-composition-patterns`, `vercel-react-best-practices`, and `web-design-guidelines`.

### Why `pm-AMM` Over CPMM / LMSR / CLOB?
Continuous multi-strike structured perps require passive liquidity that survives until settlement. On a constant-product AMM (`x · y = k`), LVR explodes as $1/\sqrt{T - t}$ near expiry; on a CLOB, market makers won't quote 4+ thin strikes on short expiries. `pm-AMM`'s Gaussian invariant with dynamic liquidity decay $L_{\text{eff}}(t) = L_0\sqrt{T-t}$ holds LP LVR strictly uniform from launch to expiry, enabling deep passive multi-leg convexity strips (`L_eff` up to `5,293 mUSDC`) with deterministic accrual-aware pricing and live early-exit mark-to-market liquidity.

### Why Solana?
Atomic multi-leg composability: executing 2 Gaussian AMM swaps + dynamic priority fees + ATA checks in **<400ms for fractions of a cent** in one atomic transaction — while streaming Pyth `PriceUpdateV2` oracle state via Solana WebSockets and verifying BPF compute units via live `simulateTransaction` — unlocks `$5–$100` structured volatility strategies that are economically impossible on Ethereum or fragmented L2 rollups.

---

## 3. Live On-Chain Devnet Deployment Proof (Authoritative)
All transactions below were deployed and confirmed on Solana Devnet under `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`):
- **CONTOUR Collateral (`cUSDC`):** [`Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`](https://solscan.io/account/Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7?cluster=devnet)
- **Evergreen 9-Day 4-Leg `CTR|SOL` Strip:** [`6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ`](https://solscan.io/account/6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ?cluster=devnet)
- **Rebalanced Coherent 4-Leg `CTR|BTC` Strip (`ΣP = 100.4%`, `$581–$1,054` depth):** [`9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo`](https://solscan.io/account/9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo?cluster=devnet)
- **Rebalanced Coherent 4-Leg `CTR|ETH` Strip (`ΣP = 100.4%`, `$581–$963` depth):** [`7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH`](https://solscan.io/account/7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH?cluster=devnet)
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
- **Live `BetVault v2` Duels:** [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL, live `$25 cUSDC` Demo Yes commit [`5XgrzE6N…`](https://solscan.io/tx/5XgrzE6NLt8HTjDrhoBHP9DjS1ceip4XFL2rGUmKqW5dAQsab8vb2DLiM8hZBGroZtbGBQH9QvaXXmVjc5haye7h?cluster=devnet)) & [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC)
- **Pre-Funded Full-Stack Judge Demo Wallet:** `HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR` (`24,980 cUSDC + 1,000 mUSDC + 0.30 SOL`, 30 pre-initialized YES/NO ATAs across `cUSDC` & `SOL Band` `mUSDC`, 2 live SOL Straddle legs, `$50 cUSDC` live LP position [`2NqRWs6q…`](https://solscan.io/tx/2NqRWs6qjZZ5NALs4Z5LFjAQA6rqv3LPaAWpgmVfiVHSmMQc9cZvyLDccBRU76eg2Gz8ffEtcUTVUMVvsvBbgTCq?cluster=devnet), and `$25 cUSDC` live SOL Duel position)

---

## 4. 2-Minute Demo Video Script (Shot-by-Shot)

- **0:00 – 0:20 | The Hook (`100dvh` Pro Desk, `Express` Mode & Dual-RPC Telemetry):** Open live `CONTOUR` URL at `1440×900`. Click **`Express`** to preview 4 live thesis cards in 3 seconds, switch back to **`Pro`**, and open **Network Telemetry** showing **`OrbitFlare Developer 14ms`** WSS hedged latency, Helius primary slot sync, and live on-chain Pyth `PriceUpdateV2` feeds.
- **0:20 – 0:55 | Payoff Sculptor v5 (`Equalize` + `Kelly EV`), 2D Heatmap & BPF X-Ray:** Drag a band pillar vertically across the Jade-shaded Pyth Log-Normal PDF bell, then click **`Equalize`** to balance wing dollar payouts and **`Kelly EV`** to allocate into Pyth-underpriced bands (`+$8.83` EV). Press `H` for the **2D `Price × Time` heatmap** and `X` for **Transaction X-Ray** (`1,362,475 / 1.4M CU`, dynamic priority fee `µL/CU`).
- **0:55 – 1:25 | Cross-Asset Pyth Alpha Scanner & 300-Bar `5x/10x/20x` Wick Backtester:** Open **`Arbitrage`** to show Cross-Asset IV (`SOL/BTC/ETH IV`), live Dutch-Book arbitrage on `SOL Band` (backed by **`1,000 mUSDC`** ready to execute), and 1-click `Load Pyth edge`. Switch to **`Wick Backtest`** (`W`) on real 300-bar Binance `15m` candles and toggle `5x / 10x / 20x` leverage to watch levered perps liquidate on historical wicks while CONTOUR survives at `$0.00` wick liquidation.
- **1:25 – 2:00 | Live LP Position, On-Chain Tape & 2x Retina Share Card:** Open **`Liquidity & LVR`** to highlight the live **`$49.99 (9.4% share)`** seeded LP badge, inspect **`Positions`** + the live decoded **`pm-AMM` On-Chain Tape**, and click **`Share`** to copy the **2x Retina `1200×630` PNG Strategy Card**.
