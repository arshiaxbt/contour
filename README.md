# CONTOUR — Zero-Liquidation Crypto Price Picks & Volatility Sculpting on Solana `pm-AMM`

> **Consumer-simple on the surface, institutional `pm-AMM` quantitative math underneath.** Pick where **Solana, Bitcoin, or Ethereum** lands in **2 taps** with upfront multipliers, 1-tap early cash-out, and **`$0.00` wick-liquidation risk** — or flip the **`Pro`** switch to unlock closed-form `Equalize` & Pyth `Best odds` (Kelly EV) payoff sculpting, a 2D `Price × Time` heatmap, live TradingView candlesticks, and Solana BPF Compute-Unit X-Ray. Powered by Paradigm's dynamic **`pm-AMM`** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), Dual OrbitFlare (`14ms` WSS) + Helius hedged RPC routing, and direct on-chain Pyth `PriceUpdateV2` oracles.

Built for the **Solana Foundation Perps & Prediction Markets Hackathon** (Main Track + **PREDICT Spark `pm-AMM` Bounty**).

- **Live Production App (Solana Devnet · Vercel Fluid Compute):** https://contour-pm-amm.vercel.app
- **GitHub Repository:** https://github.com/arshiaxbt/contour
- **Mirror Static App (GitHub Pages):** https://arshiaxbt.github.io/contour/ *(CI verified on every push via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml))*
- **Canonical Wise Neo-Consumer Design System:** [`DESIGN.md`](DESIGN.md) (`@google/design.md lint`: `0` errors, `0` warnings)
- **Official X:** https://x.com/contourmarkets
- **Creator X:** https://x.com/0xarshia

---

## CONTOUR v7.0 Visual Tour (Wise Neo-Consumer Light & Forest-Obsidian Dark Edition)

| **1. `Pick` — 2-Tap Price Zones, Live Win Map & Wise Calculator** | **2. `Safety` — 300-Bar Real Crash Replay (`10x` Liq vs `$0` Liq)** |
| :---: | :---: |
| ![CONTOUR Pick View — Wise Neo-Consumer Price Zones & Win Map](docs/screenshots/01-pick-wise.png) | ![CONTOUR Safety View — Dual-Track Crash Replay Motion Graphic](docs/screenshots/02-safety-replay.png) |
| **3. `Deals` — Live Pyth Odds Edge & Guaranteed Bundle Discounts** | **4. `Share my pick` — 2x Retina (`1200×630`) Wise Social Card** |
| ![CONTOUR Deals View — Pyth Fair-Value Edge & Dutch-Book Bundles](docs/screenshots/03-deals.png) | ![CONTOUR 2x Retina Wise Neo-Consumer Share Card](docs/screenshots/04-share-card.png) |

---

## Why CONTOUR Exists (And Why Real People Actually Use It)

1. **Leverage Perps Punish Everyday Users on Mid-Week Wicks:** Traditional perp DEXs force traders into fragile 1D leverage (`Long` / `Short`). During volatile macro swings, intra-candle whipsaws liquidate **both** sides (`-18.4%` at `5x`, `-9.2%` at `10x`, `-4.6%` at `20x`) even when their Friday price view turns out right. CONTOUR eliminates margin calls completely (`$0.00` forced liquidation) and proves it bar-by-bar over **300 real historical candles** in the interactive **`Safety`** crash replay.
2. **Options & DeFi Cockpits Intimidate 99% of Users:** Traditional options desks overwhelm users with fragmented strike chains, 80-button dark-mode cockpits, and catastrophic LP Loss-Versus-Rebalancing (LVR) on standard `x · y = k` pools.
3. **Paradigm's Dynamic `pm-AMM` + Wise Neo-Consumer Progressive Disclosure:**
   - **Under the hood:** Paradigm's dynamic Prediction Market AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) scales effective pool depth via $L_{\text{eff}}(t) = L_0 \sqrt{T - t}$ along a Gaussian invariant, keeping LP LVR strictly **uniform** from launch to expiry while providing 24/7 early cash-out liquidity.
   - **On the surface:** CONTOUR v7.0 translates multi-leg volatility strips into an effortless **Wise Neo-Consumer Light & Forest-Obsidian Dark (`Light · Dark · System`)** experience (`#E8EBE6` Sage Mist / `#0F1410` Forest-Obsidian canvas, `#9FE870` Wise Lime primary CTAs at `10.0:1` AAA contrast, first-time **Welcome Popup with `Simple / Pro`, `Demo account / Connect wallet`, and `Light / Dark / System` pickers**, official full-color vector crypto & infra logos, `>= 14px` text floor, and zero cockpit clutter) — while keeping every ounce of quantitative depth one click away on the high-visibility **`Simple | Pro`** header switch.

---

## Product Walkthrough (`Pick · Deals · 1v1 · Safety · My Picks · Guide` + `Pro` Switch)

- **`Pick` (2-Tap Price Zones + 60fps `LiveWinMapMotion` + Wise Conversion Ticket):**
  - Asks one human question (*"Where will Solana land by Dec 16?"*) with official **Solana, Bitcoin, and Ethereum** coin pills, 1-tap starter thesis pills (`Big move · 2.18x`, `Stays calm`, `Goes up`, `Drops`), and four clean 3-element tappable Price-Zone Cards (`Under $59.12`, `$59.12–$60.95`, `$60.95–$62.78`, `Over $62.78`).
  - **Interactive `LiveWinMapMotion` Canvas:** Streams live Pyth spot into a smooth fanning trajectory map across winning lime zones vs capped-risk zones (complete with WCAG 2.2.2 `Pause` control and `prefers-reduced-motion` static fallback).
  - **Wise *"You put in → You get back"* Calculator Ticket:** Shows exact dollar payout (`$25 → $54.43`, `+$29.43`, `55%` win chance, `2.18x` multiplier, `✓ No liquidation`, `✓ Cash out anytime`) with `<NumberFlow>` rolling numerals and one unmistakable **`Lock in $25`** CTA that bundles multi-zone `pm_amm::swap` legs into a single atomic Solana transaction.
- **Reversible `Pro` Switch (`role="switch"`):**
  - Smoothly expands the full **Direct-Manipulation Payoff Sculptor** (`Equalize` closed-form inverse-Gaussian wing balancer `solveEqualPayoutWeights` + `Best odds` Pyth fractional-Kelly EV optimizer `solveKellyEdgeWeights`), interactive **2D `Price × Time` `<canvas>` Heatmap**, live **TradingView v5 candlesticks + volatility cone**, custom `role="slider"` leg weights, and live **`simulateTransaction` Solana BPF Compute-Unit X-Ray** (`<= 1.39M CU`, `<= 1,200 B` packet budget, dynamic priority fee `[1_000, 250_000]` µL/CU).
- **`Deals` (Live Pyth Fair-Value Edge & Dutch-Book Bundle Scanner Across 27 Markets):**
  - Scans all 7 strips (**27 live on-chain Devnet markets** across `cUSDC` and `mUSDC`) in real time, surfacing guaranteed **Dutch-Book bundle discounts** ($\sum P_i < 100\%$ net of the 2% fee, e.g., `+$1.41 locked`) and **Pyth Log-Normal Fair-Value Deals** (`Live odds 42% vs Market price 21% -> +20.6% edge`) with 1-tap **`Pick deal`** loading and an expandable `All markets (27)` ledger.
- **`Safety` (300-Bar Real Historical Crash Replay Motion Graphic):**
  - Pre-warms 300 real `15m` and `1h` Binance US / Kraken OHLC candles (`Worst dip`, `24h`, `48h`, `72h`) and animates a dual-track comparison (`SafetyReplayMotion` + interactive scrubber) proving how **`5x / 10x / 20x` leverage perps** hit `$0.00` forced liquidation mid-week while the **Contour Pick** survives every intra-week crash with zero forced liquidation.
- **`1v1` (Friend Challenges on Solana `BetVault v2`):**
  - Commit-reveal peer-to-peer challenges on live Solana Devnet `BetVault` PDAs (`50%` crowd pool + `50%` automatic `pm-AMM` LP seeding so every challenge has instant secondary market pricing).
- **`My Picks` (1-Tap Cash-Out, `0%`-Fee Pair Redeem, Live Solana Tape & Pool Fee Rewards):**
  - Manage active zone picks, cash out early in 1 tap, execute `0%`-fee matched-pair `redeemPair` settlements, inspect the live decoded **`pm-AMM` Solana On-Chain Activity Tape** and on-chain Pyth settlement proofs, or deposit into **`Earn pool fees`** (`QuantLabPanel` uniform-LVR liquidity pools, pre-seeded with a live **`$50 cUSDC` Demo LP position**).
- **`Guide`, `2x Retina` Social Share Card & Production Web3 Footer:**
  - Built-in visual **`Guide`** tab (*Tap price zones · Never get liquidated · Cash out anytime*, `Contour vs Leverage Perps` table, quick answers, and verified on-chain links), `1200×630` 2x Retina Wise share card (`Download image`, `Copy image`, `Copy link`), `⌘K` command palette, headless Wallet Standard modal (Phantom / Solflare / Backpack + pre-funded **`24,980 cUSDC + 1,000 mUSDC`** Demo Wallet), and Dual OrbitFlare (`14ms` WSS) + Helius hedged RPC telemetry.

---

## Verified Engineering, Lighthouse `100/100` & CWV Benchmarks (`QA_STRICT=1`)

Audited via Chrome DevTools MCP (`a11y-debugging` `lighthouse_audit` + Accessibility Tree & cyclic modal focus-trap verification), `@google/design.md lint DESIGN.md`, Vitest (`29/29` including live Solana Devnet E2E), and automated Playwright visual QA (`QA_STRICT=1 node scripts/visual-qa.mjs`) across Desktop (`1440×900@2x`) and Mobile (`390×844@2x`) on both `/` and `/contour/`:

| Benchmark / Gate | Verified Result | Strict Budget | Status |
| --- | ---: | ---: | --- |
| **Lighthouse Accessibility (Desktop & Mobile)** | **`100 / 100` (`1.00`)** | `100 / 100` (`0` failed audits) | PASS |
| **`@google/design.md lint DESIGN.md`** | `0` errors, `0` warnings | `0` errors / `0` warnings (`24` colors, `18` components) | PASS |
| **TTFB / FCP / LCP** | `3 ms` / `204 ms` / `204 ms` | `<= 800 ms` / `<= 1,800 ms` / `<= 2,500 ms` | PASS |
| **CLS (Cold Load / Post-Navigation)** | `0.024` / `0.033` | `<= 0.10` | PASS |
| **Cold-Load JS Transfer / Decoded** | `389.6 KB` / `1,267.0 KB` | `<= 1,400 KB` / `<= 1,600 KB` | PASS |
| **CSS Transfer & Font Hygiene** | `11.5 KB` (`minFontPx = 14px`) | Zero `< 14px` text, zero `DM Sans` | PASS |
| **WCAG 2.1 AA Light-Surface Audit** | `0` violations (`>= 4.5:1`, `h1 → h2 → h3`) | `0` contrast, ARIA, or focus-trap defects | PASS |
| **Console / Browser Issues / Page / Asset 404s** | `0 / 0 / 0 / 0` | `0` (`0` leaked secrets in DOM/repo/bundle) | PASS |
| **Playwright `QA_STRICT=1` Feature Matrix** | **`22 / 22` passed** (Light + Dark + Mobile) | `100%` interactive E2E feature pass | PASS |
| **Vitest Unit + Quant + RPC + Live Devnet E2E** | **`29 / 29` passed** (`8` suites) | `100%` pass | PASS |

Built applying all **23** installed workspace skills under `.agents/skills/`: `a11y-debugging`, `better-ui`, `design-md`, `emil-design-eng`, `enhance-prompt`, `extract-design-md`, `frontend-design`, `gemini-frontend-design`, `helius`, `helius-dflow`, `helius-phantom`, `impeccable`, `modern-web-guidance`, `orbitflare`, `pm-amm`, `restraint`, `safe-solana-builder`, `solana-dev`, `superpowers-verification`, `svm`, `vercel-composition-patterns`, `vercel-react-best-practices`, and `web-design-guidelines`.

---

## System Architecture

```mermaid
flowchart LR
    Pyth["Solana Devnet Pyth Push\nPriceUpdateV2 Accounts\n(SOL / BTC / ETH)"] -->|"WebSocket onAccountChange\n+ Batched Account Reads"| Router
    Helius["Helius Developer RPC\n+ Enhanced Tx REST"] <-->|"Hedged Fetch + Dual Broadcast\n+ Priority Fees + Tape"| Router["Dual-RPC Hedged Router\n(EWMA Latency + Slot Sync\n+ Secret Redaction)"]
    Orbit["OrbitFlare Developer\n14ms WSS Slot & Stream Probe"] <--> Router

    subgraph App["CONTOUR v6.1 Wise Neo-Consumer App (React 19 + Vite + @pm-amm/sdk@0.2.0)"]
        Consumer["Beginner Pick Stage + LiveWinMapMotion\n+ Wise Conversion Calculator\n+ Deals + 1v1 + Safety Replay + Guide"]
        Pro["Optional Pro Switch Expansion\nPayoff Sculptor (Equalize + Best Odds Kelly)\n+ 2D Heatmap + TradingView + BPF CU X-Ray"]
        Picks["My Picks 1-Tap Cash-Out + 0%-Fee Redeem\n+ Uniform-LVR Pool Fee Rewards\n+ 2x Retina Wise Share Card"]
    end

    Router --> App
    Wallet["Headless Wallet Standard\n(Phantom / Solflare / 24,980 cUSDC + 1,000 mUSDC Demo)"] --> Consumer
    Consumer -->|"Single Atomic Solana Tx\n(<=2 swaps, <=1.39M CU, <=1,200B)"| Program["Solana Devnet pm-AMM\nGV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"]
```

---

## Live Verified Solana Devnet Accounts

| Component | Devnet Address (Solscan) | Live Role |
|---|---|---|
| **pm-AMM Program** | [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet) | Core Paradigm dynamic pm-AMM |
| **CONTOUR Collateral (`cUSDC`)** | [`Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`](https://solscan.io/account/Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7?cluster=devnet) | 6-decimal Devnet SPL collateral (pre-funded `24,980 cUSDC` demo wallet) |
| **Ecosystem Collateral (`mUSDC`)** | [`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`](https://solscan.io/account/3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ?cluster=devnet) | 6-decimal pm-AMM Devnet mock USDC (pre-funded `1,000 mUSDC` demo wallet) |
| **CONTOUR `CTR\|SOL` 4-Leg Strip** | [`6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ`](https://solscan.io/account/6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ?cluster=devnet) | Evergreen SOL ±3.0% strip (`$363–$563` leg depth, balanced odds, live `$50` Demo LP + Straddle) |
| **CONTOUR `CTR\|BTC` 4-Leg Strip** | [`9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo`](https://solscan.io/account/9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo?cluster=devnet) | Rebalanced coherent BTC ±3.5% strip (`ΣP = 100.4%`, `$581–$1,054` leg depth) |
| **CONTOUR `CTR\|ETH` 4-Leg Strip** | [`7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH`](https://solscan.io/account/7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH?cluster=devnet) | Rebalanced coherent ETH ±3.5% strip (`ΣP = 100.4%`, `$581–$963` leg depth) |
| **CONTOUR BetVault v2 1v1 Duels** | [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL, live `$25` Demo Yes commit), [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC) | Live crowd-bootstrapped 1v1 challenges with 50% AMM LP seeding |
| **Live Demo LP & Duel Seeding Txs** | LP [`2NqRWs6q…`](https://solscan.io/tx/2NqRWs6qjZZ5NALs4Z5LFjAQA6rqv3LPaAWpgmVfiVHSmMQc9cZvyLDccBRU76eg2Gz8ffEtcUTVUMVvsvBbgTCq?cluster=devnet), Duel [`5XgrzE6N…`](https://solscan.io/tx/5XgrzE6NLt8HTjDrhoBHP9DjS1ceip4XFL2rGUmKqW5dAQsab8vb2DLiM8hZBGroZtbGBQH9QvaXXmVjc5haye7h?cluster=devnet), mUSDC [`5jtimwoZ…`](https://solscan.io/tx/5jtimwoZTSJtBUpTRg4SXdi3pnHf24UzkBh1bjAuusUis97dedvML3YhhJKQS5xnjU5LcQyf8t1Mw8S5cfsa7ZZE?cluster=devnet) | Verified on-chain Demo Player LP deposit, BetVault commit, and `1,000 mUSDC` funding |
| **Atomic Multi-Leg Swap Txs** | [`4d7pnUeY…`](https://solscan.io/tx/4d7pnUeYZgYHJnBfDwny6X6gsVsmwwEaHM5LS52Np3X6NV9NEuQzvESuCeTMZtsM9WB7QcdfrUfUwp2xKvckdR6L?cluster=devnet) (Demo Player), [`4rmavtmd…`](https://solscan.io/tx/4rmavtmdUYRRrwGH2AKTfFKnncMatH5QsMvsABsPGBNp5S8K7o8vtYg9dUst7RiL5329DGGhBE1TnZCVjjrEhbPK?cluster=devnet), [`5zt2UfCh…`](https://solscan.io/tx/5zt2UfChKQfpyapN2x5NRT1jibjQpunyU32wGGoaBGAYDT8t2EDY18iZ3ZNgKtYE1xxpxoMgnaKTd6ZaXjh2KDTE?cluster=devnet), [`3mMCTins…`](https://solscan.io/tx/3mMCTins7upi7BvWSFnj4hvEhRmGXuLpmaMtsxDj488NtDyf6BmbMyFqXT9GEZS1cDi1x4dS9fqMgjSXae9xuUd?cluster=devnet) | Real single-tx 2-leg `pm_amm::swap` bundles confirmed on Solana Devnet |
| **5m Pyth Settlement & Claim Proof** | Market [`EYPnpJdq…`](https://solscan.io/account/EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j?cluster=devnet), Resolve [`4hGktMzX…`](https://solscan.io/tx/4hGktMzXTgNrY6PWGeZAhPLbcRZiQK1WxH9RahNVN4E5rzCN4v34Jay4gQcLPDgcjP4H5Aa2mkafrrhPQyMRg1Lh?cluster=devnet), Claim [`6UNYEvum…`](https://solscan.io/tx/6UNYEvum6FTbuz2v17nNMbLTRtV674VHHiHB5nAEHy8eVsRrawrttvZ3K63bUwBsb4CXJzZXdSDTNXFAUxaotTH?cluster=devnet) | Live end-to-end Pyth `PriceUpdateV2` (`SOL = $60.9052`) resolution + winning payout claim |
| **Pyth `SOL/USD` On-Chain** | [`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`](https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Pyth `BTC/USD` On-Chain** | [`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Pyth `ETH/USD` On-Chain** | [`42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`](https://solscan.io/account/42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Ecosystem SOL Band (Dec 19)** | [`GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3`](https://solscan.io/account/GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3?cluster=devnet) | 3-leg exhaustive strip (`L_eff ≈ 168`, live Dutch-Book bundle deal, pre-initialized Demo `mUSDC` ATAs) |
| **Ecosystem Basket (Dec 25)** | [`9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn`](https://solscan.io/account/9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn?cluster=devnet) | 4-leg `SOL/ETH/BTC/HYPE` strip (live Dutch-Book bundle deal) |

---

## Quickstart & Commands

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Run all unit + quant + dual-RPC router + live Solana Devnet E2E tests (29/29 across 8 suites)
npm test

# 3. Start local app (supports gitignored .env.local for local Helius / OrbitFlare keys)
npm run dev

# 4. Production build (code-split static SPA with relative ./assets/ & zero DM Sans)
npm run build

# 5. Lint canonical DESIGN.md & run strict Playwright CWV + WCAG 2.1 AA visual QA
npx -y @google/design.md lint DESIGN.md
npm run preview -- --port 4173 --host 0.0.0.0
npm run qa:strict

# 6. Optional: Seed / rebalance Devnet pools or run Pyth oracle keeper
#    (requires Devnet SOL in gitignored ./devnet-wallet.json)
node scripts/upgrade-devnet-v4.mjs
npm run keeper:pyth
```

### Deploy in 1 Command
- **GitHub Pages (CI Verified + Auto-Deploy on Push):** Included in [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) (`build_and_test` runs `DESIGN.md` lint, offline unit tests, and production bundle verification on every push/PR; `deploy_pages` auto-publishes `https://arshiaxbt.github.io/contour/` whenever `Settings → Pages → Source: GitHub Actions` is active, never exposing raw API keys).
- **Vercel:** `npx vercel --prod` (configured via `vercel.json`).
- **Cloudflare Pages:** `npx wrangler pages deploy dist --project-name contour-pm-amm` (configured via `public/_redirects`).
- **Runtime Dual-RPC Overrides (OrbitFlare / Helius / Custom):** Click the top-right **`Fast`** network pill to inspect live Solana slot height, OrbitFlare WSS + Helius HTTP latency, and Pyth oracle freshness or configure local runtime overrides stored exclusively in `localStorage`.

---

## Why `pm-AMM` (Over Order Books, CPMM, LMSR & Parimutuel) + Why Solana?

| Alternative | Why It Fails Multi-Zone Consumer Picks | How CONTOUR + Paradigm `pm-AMM` Wins |
|---|---|---|
| **Order Books (CLOB)** | Makers pull liquidity on macro spikes and leave short-dated outer zones empty. | Always-on 4-zone Gaussian pools (`$363–$1,054` depth/leg) with 1-tx atomic bundling. |
| **CPMM (`x · y = k`)** | LP Loss-Versus-Rebalancing (LVR) blows up as $1/\sqrt{T-t}$ near Friday close. | Dynamic decay $L_{\text{eff}}(t) = L_0\sqrt{T-t}$ keeps LP LVR strictly uniform to expiry. |
| **LMSR** | Requires a subsidized house bankroll instead of permissionless LP vaults. | Self-sustaining `Earn pool fees` LP vaults earning `2%` USDC-leg swap fees. |
| **Parimutuel Pools** | Unknown final odds (diluted by late entries) and **zero early cash-out**. | Deterministic shares locked upfront + **1-tap early cash-out** 24/7 before close. |

Packing 2 Gaussian-invariant `pm-AMM` swaps (`~1.36M / 1.4M CU`) + dynamic priority fees + idempotent SPL Associated Token Account checks into **a single sub-second (<400ms), sub-cent atomic Solana transaction** — backed by **`53+` confirmed Devnet transactions across `15` CONTOUR PDAs (`27` live markets total)**, live WebSocket Pyth `PriceUpdateV2` streaming, and `VersionedTransaction` BPF Compute-Unit preflight simulation — turns institutional structured volatility derivatives into a consumer-friendly `$10–$100` product anyone can use.
