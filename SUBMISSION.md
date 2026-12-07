# Hackathon Submission Kit — `CONTOUR` (v3)

Copy-paste ready fields for [`https://hackathons.solana.com/hackathons/perps-and-prediction-markets`](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).

---

## 1. Project Name & Tagline
- **Repository:** https://github.com/arshiaxbt/contour
- **Live GitHub Pages:** https://arshiaxbt.github.io/contour/
- **Project Name:** `CONTOUR`
- **Tagline (1-liner):** Structured non-linear perps, direct-manipulation volatility payoff strips, 72h wick liquidation backtesting, and multi-outcome Dutch-Book arbitrage settled via on-chain Pyth oracles on Solana `pm-AMM` — with `$0.00` wick-liquidation risk.
- **Tracks / Bounties Targeted:**
  - Solana Foundation Main Track (Perps & Prediction Markets)
  - PREDICT Spark Bounty (*Best use of the `pm-AMM`*)

---

## 2. Project Description (Copy-Paste Ready)

### The Problem
Perp traders on Solana can only express 1D linear direction (`Long` / `Short`) and routinely get wick-liquidated on both sides during volatile macro catalysts (`-9.2%` move wipes out `10x` leverage even if spot rebounds minutes later). Meanwhile, on-chain options chains suffer from fragmented order-book liquidity, and standard CPMM prediction markets bleed LPs dry via Loss-Versus-Rebalancing (LVR) near expiry.

### What CONTOUR v3 Builds
**CONTOUR v3** is a locked `100dvh` institutional non-linear perpetuals & structured payoff workbench built natively on Solana's Paradigm **`pm-AMM`** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), routed over Dual OrbitFlare + Helius hedged RPC infrastructure and verified live against Solana Devnet:

1. **Locked `100dvh` Resizable Split-Pane Workbench + Reversible `Express` Thesis Mode + `vaul` Mobile Drawer:**
   - Desktop runs a zero-page-scroll `100dvh` resizable split-pane workspace (`react-resizable-panels` v4 `Group`/`Panel`/`Separator`) with an above-the-fold `Positions` & live on-chain trade tape blotter; mobile uses natural scroll with a **`vaul`** physics slide-up order drawer.
   - A 1-click **`Pro` / `Express`** desk switch (`?desk=express`) transforms the top stage into 4 live on-chain thesis cards (*Volatility breakout*, *Range chop yield*, *Convex bull surge*, *Dutch-book arbitrage*) for 3-second comprehension and instant execution.
2. **Direct-Manipulation Payoff Sculptor v3 & 2D-Resizable TradingView v5 Chart:**
   - Overlays the continuous Pyth-anchored Log-Normal terminal PDF bell (split-shaded Jade over profitable intervals) atop discrete `pm-AMM` implied band density columns so Pyth-vs-AMM edge is visible at a glance.
   - Plots exact-step **Expiry** plateaus, smooth `T+0` **Early exit now** and **Mid-life** dynamic `pm-AMM` mark-to-market curves, dashed **10x Perp liquidation** cliffs, hollow `$0` `BE` nodes, on-canvas `ns-resize` draggable band pillars, a compact fluid `role="slider"` allocation strip, `@number-flow/react` Greeks (`Win prob.`, `Pyth EV`, `Δ/1%`, `Γ`, `Θ/d`, Brownian Reflection `10x wick liq % vs 0%`), and an interactive **2D `Price × Time` `<canvas>` Heatmap** (`H`).
   - Paired with a 2D-resizable TradingView `lightweight-charts` v5 candlestick canvas featuring custom `ISeriesPrimitive` shaded profit/loss zones, `±1σ`/`±2σ` volatility cones, and a 4-rung `O(1)` Virtual AMM Depth ladder.
3. **72-Hour Historical Wick Liquidation Backtester & 2x Retina (`1200×630`) PnL Share Card:**
   - Replays 72 hours of real intra-candle `high`/`low` wicks (`Max whipsaw` auto-window, `24h`, `48h`, `72h`), demonstrating bar-by-bar where an isolated `10x` perp permanently liquidates at `-$stake` while CONTOUR survives every intra-window wick (`$0.00` wick liquidation) and recovers on dynamic `pm-AMM` MTM.
   - Exports a razor-sharp `1200×630` 2x Retina PNG strategy/position card (`Download PNG`, `Copy image` via `ClipboardItem`, and lossless canonical URL).
4. **Dual OrbitFlare + Helius Hedged RPC Router, Dynamic Priority Fees, BPF X-Ray & Live On-Chain Tape:**
   - Scores OrbitFlare Developer (WSS `slotSubscribe` & stream health), Helius Developer (CORS JSON-RPC & Enhanced REST), Custom RPC, and Public Devnet via EWMA latency + slot-lag tracking, hedged reads, simultaneous dual-broadcast tx landing, and secret-redacted telemetry overrides.
   - Decodes live global `pm-AMM` on-chain transactions (8-byte Anchor discriminators + inner SPL CPI transfers) into a real-time trade tape, attaches dynamic `getRecentPrioritizationFees` (`ComputeBudgetProgram.setComputeUnitPrice`), and runs live Devnet `VersionedTransaction` `simulateTransaction` inside **Transaction X-Ray (`X`)** (`1,362,475 / 1.4M CU`, packet bytes, priority fee `µL/CU`, 1%/1% DAO/Creator fee split, ATA rent).
5. **Headless Wallet Standard Modal, Dutch-Book Arbitrage & Full `pm-AMM` Coverage:**
   - Zero-`DM Sans` bespoke headless `useWallet()` modal (race-free 1-click Phantom/Solflare/Backpack connect + pre-funded `24,980 cUSDC` Devnet demo account), live cross-strip **Dutch-Book Coherence Arbitrage Scanner**, 1-click `Flatten all`, 0%-fee `Redeem pairs` (`ix.redeemPair`), **Liquidity & LVR** (`Deposit`/`Withdraw`/`lpPositionPnl`/`claimLpResiduals`), **BetVault v2 Duels**, and warm-preloaded `0ms` **`⌘K` Command Palette**.

### Verified Engineering Quality (`QA_STRICT=1`)
- **Tests:** `26/26` Vitest unit + dual-RPC router + live Solana Devnet E2E tests passing across `7` suites.
- **Core Web Vitals (Playwright Chromium on `/` & `/contour/`):** `TTFB 4ms` (`3ms` subpath), `FCP 252ms` (`272ms` subpath), `LCP 252ms` (`272ms` subpath), `CLS 0.0244` (`0.0244` post-13-feature nav), `JS transfer 451.3 KB` (`1,487.3 KB` decoded), `CSS 9.4 KB` (zero `DM Sans`, zero chunk warnings).
- **Accessibility & Strict Gate (`13/13` features, `14/14` surfaces):** `0` console/page/404 errors, `0` leaked secrets, `0` WCAG 2.1 AA contrast violations (`>= 4.5:1`), `0px` horizontal overflow, `0` missing ARIA names, `0` orphaned inputs, and `0` undersized touch targets across desktop (`1440×900@2x`) and mobile (`390×844@2x`).
- **Skills Applied (`17`):** `better-ui`, `emil-design-eng`, `frontend-design`, `helius`, `helius-dflow`, `helius-phantom`, `impeccable`, `orbitflare`, `pm-amm`, `restraint`, `safe-solana-builder`, `solana-dev`, `superpowers-verification`, `svm`, `vercel-composition-patterns`, `vercel-react-best-practices`, and `web-design-guidelines`.

### Why `pm-AMM` Over CPMM / LMSR / CLOB?
Continuous multi-strike structured perps require passive liquidity that survives until settlement. On a constant-product AMM (`x · y = k`), LVR explodes as $1/\sqrt{T - t}$ near expiry; on a CLOB, market makers won't quote 4+ thin strikes on short expiries. `pm-AMM`'s Gaussian invariant with dynamic liquidity decay $L_{\text{eff}}(t) = L_0\sqrt{T-t}$ holds LP LVR strictly uniform from launch to expiry, enabling deep passive multi-leg convexity strips (`L_eff` up to `5,293 mUSDC`) with deterministic accrual-aware pricing and live early-exit mark-to-market liquidity.

### Why Solana?
Atomic multi-leg composability: executing 2 Gaussian AMM swaps + dynamic priority fees + ATA checks in **<400ms for fractions of a cent** in one atomic transaction — while streaming Pyth `PriceUpdateV2` oracle state via Solana WebSockets and verifying BPF compute units via live `simulateTransaction` — unlocks `$5–$100` structured volatility strategies that are economically impossible on Ethereum or fragmented L2 rollups.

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

- **0:00 – 0:20 | The Hook (`100dvh` Pro Desk <-> `Express` Thesis Mode):** Open live `CONTOUR` URL at `1440×900`. Click **`Express`** to show 4 live thesis cards (*Volatility breakout*, *Range chop yield*, *Convex bull surge*, *Dutch-book arbitrage*) in 3 seconds, then switch back to **`Pro`** and open the **Network Telemetry** pill showing live Dual Helius + OrbitFlare RPC latency, slot sync, and on-chain Pyth `PriceUpdateV2` feeds.
- **0:20 – 0:55 | Direct-Manipulation Payoff Sculptor v3, 2D Heatmap & BPF X-Ray:** Drag an on-canvas band pillar vertically (or slide the single-row `role="slider"` allocation strip) to sculpt a custom contour over the Jade-shaded Pyth Log-Normal PDF bell and `pm-AMM` implied histogram. Press `H` for the **2D `Price × Time` early-exit heatmap**, and press `X` for **Transaction X-Ray** (`1,362,475 / 1.4M CU`, `830 / 1232 B`, dynamic priority fee `µL/CU`).
- **0:55 – 1:25 | 72h Wick Liquidation Backtester & Dutch-Book Arbitrage:** Click **`Wick Backtest`** (`W`) and hit **`Max whipsaw`** to show an isolated `10x` perp getting permanently liquidated on an intra-candle wick while CONTOUR survives with `$0.00` wick liquidation. Press `⌘K` (`0ms` open) to jump to `SOL Band` and inspect live net-of-2%-fee **Dutch-Book Arbitrage**.
- **1:25 – 2:00 | Live `pm-AMM` On-Chain Tape, Lifecycle & 2x Retina Share Card:** Show `Positions` + the live decoded **`pm-AMM` On-Chain Tape**, `Flatten all`, `Redeem pairs (0% fee)`, `Duels`, and `Liquidity & LVR`, then click **`Share`** to generate and copy the **2x Retina `1200×630` PNG Strategy Card**.
