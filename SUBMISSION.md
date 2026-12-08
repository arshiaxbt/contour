# Hackathon Submission Kit — `CONTOUR` (v7.0 Wise Neo-Consumer Light & Dark Edition)

Copy-paste ready fields for [`https://hackathons.solana.com/hackathons/perps-and-prediction-markets`](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).

---

## 1. Project Name & Tagline
- **Live Production URL (Solana Devnet · Vercel Fluid Compute):** https://contour-pm-amm.vercel.app
- **Repository:** https://github.com/arshiaxbt/contour
- **Mirror GitHub Pages:** https://arshiaxbt.github.io/contour/
- **Official X:** https://x.com/contourmarkets
- **Creator X:** https://x.com/0xarshia
- **Project Name:** `CONTOUR`
- **Tagline (1-liner):** Consumer-simple zero-liquidation crypto price picks on the surface, institutional `pm-AMM` payoff sculpting (`Equalize` + Pyth `Best odds` Kelly EV), 300-bar crash replay, and 27-market arbitrage underneath — live on Solana.
- **Tracks / Bounties Targeted:**
  - Solana Foundation Main Track (Perps & Prediction Markets — *"Products people would actually use"*)
  - PREDICT Spark Bounty (*Best use of the `pm-AMM`*)

---

## 2. Project Description (Copy-Paste Ready)

### The Problem
Retail crypto users want simple ways to express a view on where **Solana, Bitcoin, or Ethereum** is heading — *"Big move this week"*, *"Stays calm"*, *"Rallies above $63"* — without getting margin-called out of their position at 3 AM. Yet leverage perp DEXs restrict users to fragile 1D linear exposure where a `-9.2%` intra-week wick wipes out `10x` leverage (`-4.6%` at `20x`) even when their Friday thesis is right. Meanwhile, on-chain options desks intimidate 99% of users with 80-button dark-mode cockpits and fragmented strike liquidity, while standard `x · y = k` prediction markets bleed passive LPs dry via Loss-Versus-Rebalancing (LVR) near expiry.

### The Breakthrough: Consumer-Simple on the Surface, Institutional `pm-AMM` Math Underneath
**CONTOUR (v6.1 — Wise Neo-Consumer Edition)** pairs **Paradigm's dynamic `pm-AMM`** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) and direct on-chain **Pyth `PriceUpdateV2`** streaming with a calm, beginner-first **Wise Neo-Consumer** interface formalized in [`DESIGN.md`](DESIGN.md) (`@google/design.md lint`: `0` errors, `0` warnings) and audited to **`100/100` Desktop & Mobile Lighthouse Accessibility**:

1. **2-Tap Price Picks, Live 60fps Win Map & Wise Conversion Calculator (`Pick`):**
   - First-time users answer one clear question (*"Where will Solana land by Dec 16?"*) using official **Solana, Bitcoin, and Ethereum** coin pills, 1-tap starter pills (`Big move · 2.18x`, `Stays calm`, `Goes up`, `Drops`), or four 3-element tappable Price-Zone Cards (`Under $59.12`, `$59.12–$60.95`, `$60.95–$62.78`, `Over $62.78`).
   - **`LiveWinMapMotion`** streams live Pyth spot into a smooth 60fps fanning trajectory map across winning lime zones vs capped-risk zones (with WCAG 2.2.2 `Pause` control and `prefers-reduced-motion` fallback), paired with a focused Wise *"You put in → You get back"* ticket (`$25 → $54.43`, `+$29.43`, `55%` win chance, `✓ No liquidation`, `✓ Cash out anytime`, **`Lock in $25`** single atomic Solana transaction).
2. **Reversible `Pro` Switch — Full Quantitative Payoff Sculptor & Solana BPF X-Ray:**
   - Flipping **`Pro`** (`role="switch"`) smoothly expands the direct-manipulation **Payoff Curve & 2D `Price × Time` Heatmap**, closed-form **`Equalize`** wing balancer (`solveEqualPayoutWeights` solving the inverse Gaussian `pm-AMM` curve for equal dollar payouts across skewed legs), **`Best odds`** Pyth fractional-Kelly EV optimizer (`solveKellyEdgeWeights`), live TradingView v5 candlesticks + volatility cone, and live `simulateTransaction` **Solana BPF Compute-Unit X-Ray** (`<= 1.39M CU`, `<= 1,200 B` legacy packet budget, dynamic `[1_000, 250_000]` µL/CU priority fees).
3. **`Safety` — Dual-Track 300-Bar Real Historical Crash Replay (`SafetyReplayMotion`):**
   - Pre-warms 300 real `15m` / `1h` Binance US & Kraken OHLC candles (`Worst dip`, `24h`, `48h`, `72h`) and animates how **`5x / 10x / 20x` leverage perps** hit `$0.00` forced liquidation mid-crash while the **Contour Pick** survives every dip (`$0` forced liquidation) and recovers automatically.
4. **`Deals`, `1v1` Friend Challenges, `My Picks` & Pool Fee Rewards, `Guide` & 2x Retina Share Card:**
   - **`Deals`**: Scans all **27 live Devnet markets** across `cUSDC` and `mUSDC` simultaneously for guaranteed **Dutch-Book bundle discounts** (`+$1.41 locked`) and **Pyth Fair-Value Odds Deals** (`+20.6% edge`, 1-tap `Pick deal`).
   - **`1v1`**: Commit-reveal friend challenges backed by live Solana Devnet `BetVault v2` PDAs (`50%` crowd pool + `50%` automatic `pm-AMM` LP seeding).
   - **`My Picks` & Pool Fees**: 1-tap early cash-out, `0%`-fee matched-pair `redeemPair` settlement, live decoded **`pm-AMM` Solana On-Chain Activity Tape**, Pyth oracle proofs, and uniform-LVR **`Earn pool fees`** LP vaults (seeded with a live **`$50 cUSDC` Demo LP position**).
   - **`Guide` & `Share my pick`**: Built-in visual 3-step guide + production Web3 footer (`X`, `GitHub`, `Docs`, `Solscan`) + instant **2x Retina (`1200×630`) Wise PNG Share Card** (`Download image`, `Copy image`, `Copy link`).
   - **Dual OrbitFlare (`14ms` WSS) + Helius Hedged RPC & Pre-Funded Demo Wallet:** Simultaneous dual-broadcast transaction landing, wall-clock-discounted slot sync, headless Wallet Standard modal (Phantom / Solflare / Backpack), and a pre-funded Judge Demo Wallet holding **`24,980 cUSDC + 1,000 mUSDC + 0.30 SOL`**, live open SOL Straddle picks, `$50 cUSDC` LP shares, and a `$25 cUSDC` 1v1 challenge commit.

### Verified Engineering Quality (`QA_STRICT=1` & Lighthouse `100/100`)
- **Design System Lint:** Canonical [`DESIGN.md`](DESIGN.md) (`@google/design.md lint DESIGN.md`: **`0` errors, `0` warnings** across `24` colors, `9` typography scales, `7` rounding levels, `8` spacing tokens, and `18` components).
- **Lighthouse Accessibility (Chrome DevTools MCP `a11y-debugging`):** **`100/100` (`1.00`) on both Desktop and Mobile** (`0` failed audits, `0` browser issues), strict `h1 → h2 → h3` heading outline, `minFontPx = 14px` across every audited surface, WAI-ARIA roving keyboard controls, WCAG 2.2.2 motion pause controls, and portaled cyclic `Tab`/`Shift+Tab` modal focus traps with `Escape` focus restoration.
- **Core Web Vitals & Cold-Load Bundle:** `TTFB 3ms`, `FCP 204ms`, `LCP 204ms`, `CLS 0.024` (`0.033` post-nav, budget `<= 0.10`), `JS transfer 389.6 KB` (`1,267.0 KB` decoded), `CSS 11.5 KB` (`0` `DM Sans`, `0` chunk warnings).
- **Automated Test & QA Suites:** **`29/29`** Vitest unit + quant + Dual-RPC + live Solana Devnet E2E tests (`8` suites) and **`20/20`** strict Playwright visual QA features passing across Desktop (`1440×900@2x`) and Mobile (`390×844@2x`) on both `/` and `/contour/` (`0` contrast failures, `0px` horizontal overflow, `0` console/page/404 errors, `0` leaked secrets).

### Why `pm-AMM` Over Order Books (CLOB), CPMM (`x · y = k`), LMSR, and Parimutuel Pools?

| Mechanism | Failure Mode for Multi-Zone Crypto Price Picks | How CONTOUR + Paradigm `pm-AMM` Solves It |
|---|---|---|
| **Order Books (CLOB)** | Market makers pull quotes during macro volatility spikes and refuse to quote 4+ short-dated retail price zones simultaneously. | **24/7 Passive Multi-Zone Depth**: Always-on Gaussian reserve curves across all 4 zones (`$363–$1,054` per leg) with atomic 1-tx multi-zone execution. |
| **Constant-Product AMM (`x · y = k` CPMM)** | Loss-Versus-Rebalancing (LVR) explodes as $1/\sqrt{T - t}$ near expiry as binary outcomes pin to `0` or `$1`, wiping out passive LPs. | **Uniform Time-Tapered LVR**: Dynamic decay $L_{\text{eff}}(t) = L_0\sqrt{T - t}$ holds LP LVR strictly uniform from launch right up to settlement. |
| **LMSR (Logarithmic Market Scoring Rule)** | Bounded house loss scales with $b \ln N$ and requires a subsidized central operator rather than permissionless fee-earning LPs. | **Self-Sustaining Permissionless LP Vaults**: Retail LPs deposit/withdraw per zone (`My Picks → Earn pool fees`), earning a `2%` collateral-leg swap fee. |
| **Parimutuel Pools** | Final payout multiple is unknown at entry (diluted by late whales), and capital is locked until expiry with **zero early cash-out**. | **Fixed Entry Shares + Instant 1-Tap Early Exit**: Exact shares & payout locked at trade time, plus continuous mark-to-market early cash-out anytime before close. |

### Measured On-Chain Traction & Standalone Venture Potential
- **Live On-Chain `pm-AMM` Traction (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`):** **`53+` confirmed on-chain transactions** across **`15` CONTOUR-deployed Devnet PDAs** (`12` `GroupMarket` strip legs across `SOL`, `BTC`, `ETH`, `2` `BetVault v2` 1v1 challenge vaults, and `1` end-to-end settled & claimed Pyth `PriceUpdateV2` market) connected alongside `15` ecosystem markets (**`27` live markets across `7` strips**), generating real swap fees, LP fee accrual (`$50` seeded Demo LP position), multi-wallet trades (Builder Authority + Pre-Funded Judge Demo Player), and verified `resolveMarket` + `claimWinnings` payouts.
- **Standalone Post-Hackathon Venture Path (Backable / Mainnet):** Rolling weekly Friday `SOL / BTC / ETH` strips with automated Pyth Push settlement keepers, mobile PWA + Telegram/Blinks 2-tap distribution of the Wise Neo-Consumer `Pick` card, and permissionless `Earn pool fees` vaults taking a protocol share of the `2%` swap fee.

### Why Solana?
Bundling 2 Gaussian-invariant `pm-AMM` swaps (~`678k CU` each = `~1.36M CU`) + dynamic priority fees + SPL ATA checks into **one <400ms, sub-cent atomic transaction** — while streaming on-chain Pyth `PriceUpdateV2` accounts over Solana WebSockets and running live `simulateTransaction` CU preflight — makes `$10–$100` zero-liquidation structured outcomes viable for mainstream users for the first time.

---

## 3. Live On-Chain Devnet Deployment Proof (Authoritative)
All accounts and transactions below are deployed and confirmed on Solana Devnet under `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`):
- **CONTOUR Collateral (`cUSDC`):** [`Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`](https://solscan.io/account/Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7?cluster=devnet)
- **Ecosystem Collateral (`mUSDC`):** [`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`](https://solscan.io/account/3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ?cluster=devnet)
- **Evergreen 9-Day 4-Leg `CTR|SOL` Strip:** [`6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ`](https://solscan.io/account/6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ?cluster=devnet)
- **Rebalanced Coherent 4-Leg `CTR|BTC` Strip (`ΣP = 100.4%`, `$581–$1,054` depth):** [`9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo`](https://solscan.io/account/9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo?cluster=devnet)
- **Rebalanced Coherent 4-Leg `CTR|ETH` Strip (`ΣP = 100.4%`, `$581–$963` depth):** [`7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH`](https://solscan.io/account/7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH?cluster=devnet)
- **Live Atomic 2-Leg Swaps:**
  - Demo Player SOL Big Move / Breakout Straddle (1-tx atomic): [`4d7pnUeY…`](https://solscan.io/tx/4d7pnUeYZgYHJnBfDwny6X6gsVsmwwEaHM5LS52Np3X6NV9NEuQzvESuCeTMZtsM9WB7QcdfrUfUwp2xKvckdR6L?cluster=devnet)
  - Builder SOL Breakout Straddle: [`4rmavtmd…`](https://solscan.io/tx/4rmavtmdUYRRrwGH2AKTfFKnncMatH5QsMvsABsPGBNp5S8K7o8vtYg9dUst7RiL5329DGGhBE1TnZCVjjrEhbPK?cluster=devnet)
  - BTC Stays Calm / Range Condor: [`5zt2UfCh…`](https://solscan.io/tx/5zt2UfChKQfpyapN2x5NRT1jibjQpunyU32wGGoaBGAYDT8t2EDY18iZ3ZNgKtYE1xxpxoMgnaKTd6ZaXjh2KDTE?cluster=devnet)
  - ETH Goes Up / Zero-Liq Bull Turbo: [`3mMCTins…`](https://solscan.io/tx/3mMCTins7upi7BvWSFnj4hvEhRmGXuLpmaMtsxDj488NtDyf6BmbMyFqXT9GEZS1cDi1x4dS9fqMgjSXae9xuUd?cluster=devnet)
- **Live End-to-End 5-Minute Pyth Settlement & Claim Proof (`SOL > $61.04`):**
  - Market PDA: [`EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j`](https://solscan.io/account/EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j?cluster=devnet)
  - On-Chain Pyth `PriceUpdateV2` Snapshot: `SOL = $60.9052 (±$0.0151)` -> `NO` won
  - `resolveMarket` Tx: [`4hGktMzX…`](https://solscan.io/tx/4hGktMzXTgNrY6PWGeZAhPLbcRZiQK1WxH9RahNVN4E5rzCN4v34Jay4gQcLPDgcjP4H5Aa2mkafrrhPQyMRg1Lh?cluster=devnet)
  - `claimWinnings` Tx: [`6UNYEvum…`](https://solscan.io/tx/6UNYEvum6FTbuz2v17nNMbLTRtV674VHHiHB5nAEHy8eVsRrawrttvZ3K63bUwBsb4CXJzZXdSDTNXFAUxaotTH?cluster=devnet)
- **Live `BetVault v2` 1v1 Challenges:** [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL, live `$25 cUSDC` Demo Yes commit [`5XgrzE6N…`](https://solscan.io/tx/5XgrzE6NLt8HTjDrhoBHP9DjS1ceip4XFL2rGUmKqW5dAQsab8vb2DLiM8hZBGroZtbGBQH9QvaXXmVjc5haye7h?cluster=devnet)) & [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC)
- **Pre-Funded Full-Stack Judge Demo Wallet:** `HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR` (`24,980 cUSDC + 1,000 mUSDC + 0.30 SOL`, 30 pre-initialized YES/NO ATAs across `cUSDC` & `SOL Band` `mUSDC`, 2 live SOL Straddle picks, `$50 cUSDC` live LP position [`2NqRWs6q…`](https://solscan.io/tx/2NqRWs6qjZZ5NALs4Z5LFjAQA6rqv3LPaAWpgmVfiVHSmMQc9cZvyLDccBRU76eg2Gz8ffEtcUTVUMVvsvBbgTCq?cluster=devnet), and `$25 cUSDC` live SOL 1v1 challenge commit)

---

## 4. 2-Minute Demo Video Script (Shot-by-Shot — Wise Neo-Consumer Edition)

- **0:00 – 0:25 | `Pick` Stage, 60fps `LiveWinMapMotion` & Wise Conversion Ticket:** Open `CONTOUR` on the calm Wise Neo-Consumer **`Pick`** screen (*"Where will Solana land by Dec 16?"*). Tap **`Big move · 2.18x`** (or toggle the `Under $59.12` and `Over $62.78` zone cards), point out the fanning **`Win map`** motion graphic streaming live Pyth spot, and show the Wise *"You put in $25 → You get back $54.43 (+$29.43)"* calculator ticket before clicking **`Lock in $25`** to execute a single atomic 2-leg Solana `pm-AMM` transaction (and briefly click the **`Fast`** pill showing **`OrbitFlare 14ms`** WSS + Helius hedged telemetry).
- **0:25 – 0:55 | `Safety` Crash Replay & `Deals` 27-Market Scanner:** Click **`Safety`** and press **`Play`** on the 300-bar historical crash replay (`Worst dip`): watch the red `10x Leverage` line hit `$0.00` forced liquidation mid-week while the green **`Contour Pick`** survives (`Zero forced liquidation`). Then click **`Deals`** to show guaranteed multi-zone bundle discounts (`+$1.41 locked`) and live Pyth fair-value edge cards (`+20.6% edge`), tapping **`Pick deal`** in 1 click.
- **0:55 – 1:25 | `1v1` Friend Challenges, `My Picks` & Pool Fee Rewards, and `Guide`:** Visit **`1v1`** to show live Solana `BetVault v2` peer challenges; open **`My Picks`** to highlight 1-tap early cash-out, live decoded Solana `pm-AMM` activity, and the **`Earn pool fees`** uniform-LVR LP card (`$50 cUSDC` live position); briefly tap **`Guide`** to show the visual 3-step onboarding and verified Solscan/Pyth/GitHub footer links.
- **1:25 – 2:00 | Flip `Pro` Switch (`Equalize`, `Best odds` Kelly, 2D Heatmap, CU X-Ray) & 2x Retina Share Card:** Return to **`Pick`** and flip the top-right **`Pro`** switch: drag the payoff curve directly, click **`Equalize`** and **`Best odds`** (Pyth Kelly EV), toggle the **2D `Price × Time` Heatmap** and **Solana CU X-Ray** (`~1.36M / 1.4M CU`), and finish by clicking the **Share** icon on `Your pick` to download/copy the **2x Retina (`1200×630`) Wise Social Share Card**.
