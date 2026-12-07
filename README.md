# CONTOUR — Structured Non-Linear Perps & Volatility Strips on Solana `pm-AMM`

> **Zero wick-liquidation non-linear perpetuals, volatility straddles, range condors, direct-manipulation payoff sculpting with Pyth probability density backdrops, 72-hour historical wick backtesting, and live multi-outcome Dutch-Book coherence arbitrage — executed atomically on Solana via Paradigm's dynamic `pm-AMM`, routed over Dual OrbitFlare + Helius hedged RPC infrastructure, and streamed directly from on-chain Pyth `PriceUpdateV2` oracles.**

Built for the **Solana Foundation Perps & Prediction Markets Hackathon** (Main Track + **PREDICT Spark `pm-AMM` Bounty**).

- **GitHub Repository:** https://github.com/arshiaxbt/contour
- **GitHub Pages (Zero-Secret OIDC Auto-Deploy):** https://arshiaxbt.github.io/contour/ *(deployed via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) on every push to `main`; requires GitHub repo Settings → Pages → Source: GitHub Actions)*

---

## Why CONTOUR Exists (And What Sets CONTOUR v3 Apart)

1. **Linear Perps Punish Volatility Wicks:** Traditional perp DEXs restrict traders to 1D direction (`Long` / `Short`). During macro catalysts, intra-candle whipsaws liquidate **both** sides (`-9.2%` on `10x` isolated leverage) even when the thesis finishes right at expiry. CONTOUR quantifies that exact gap live via the **Brownian Reflection Principle** (`10x wick liq: XX% vs 0%`) and proves it bar-by-bar in the **72-Hour Historical Wick Liquidation Backtester**.
2. **On-Chain Options Failed Because of Liquidity Fragmentation & LVR:** Order-book options require institutional market makers across dozens of strikes; constant-product AMMs (`x · y = k`) bleed LPs to catastrophic Loss-Versus-Rebalancing (LVR) as binary payouts converge to `0` or `1`.
3. **The Dynamic `pm-AMM` Breakthrough:** Paradigm's dynamic Prediction Market AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) scales effective depth via $L_{\text{eff}}(t) = L_0 \sqrt{T - t}$ along a Gaussian invariant, holding LP LVR strictly **uniform** from launch to expiry with passive collateral liquidity.

### CONTOUR v3 Institutional Workbench Capabilities
- **Locked `100dvh` Resizable Split-Pane Workbench + `vaul` Mobile Order Drawer:**
  - Desktop (`>= 1024px`) runs a zero-page-scroll `100dvh` resizable split-pane terminal (`react-resizable-panels` v4 `Group` / `Panel` / `Separator` with `1px` structural hairlines, pixel-preserved `368px` right Execution Dock, and above-the-fold `Positions` blotter that auto-expands to `44%` for rich analytical views).
  - Mobile (`< 1024px`) flows naturally with a sticky execution bar and a physics-driven **`vaul` slide-up Order Drawer**.
- **Reversible `Express` Thesis Desk (`?desk=express`) & `Pro` Workbench:**
  - Toggle instantly between the full **Pro** split-pane terminal and **Express Thesis Mode** — 4 live on-chain thesis cards (*Volatility breakout*, *Range chop yield*, *Convex bull surge*, and cross-strip *Dutch-book arbitrage*) with exact-step payoff silhouettes, `<NumberFlow>` peak multiples, 1-tap stake sizing, and *Open in Pro Desk*.
- **Direct-Manipulation Payoff Sculptor v3 (Pyth Log-Normal PDF + `pm-AMM` Implied Density):**
  - Renders the continuous Pyth-anchored risk-neutral Log-Normal terminal PDF bell (split-shaded Jade inside profitable intervals via SVG `<clipPath>`) over discrete `pm-AMM` implied band density columns so oracle-vs-AMM mispricing is immediately visible.
  - Razor-sharp exact-step **Expiry** curve, smooth `T+0` **Early exit now** and **Mid-life** dynamic `pm-AMM` MTM curves, dashed **10x Perp liquidation** curve, hollow `$0` `BE` nodes, direct on-canvas `ns-resize` draggable band pillars & grip pills, a compact single-row fluid `role="slider"` allocation strip, `@number-flow/react` Greeks/payout readouts, and an interactive **2D `Price × Time` `<canvas>` Heatmap** (`H` hotkey).
- **72-Hour Historical Wick Liquidation Backtester (`W` hotkey / `Wick Backtest` tab):**
  - Simulates the active CONTOUR strategy against an isolated `10x` linear perpetual over 72 hours of real intra-candle `high`/`low` extremes (`Max whipsaw` auto-detector, `24h`, `48h`, `72h`), locking `10x Perp` equity permanently at `-$stake` upon a `-9.2%` intra-candle wick while CONTOUR marks smoothly via `evalEarlyExitPnl` with `$0.00` wick liquidation.
- **2x Retina (`1200×630`) Strategy & Position PnL Share Card Modal:**
  - Renders a crisp `1200×630` dark architectural `<canvas>` card with payoff curve silhouette, max payout / multiple, PoP, `$0.00` wick-liquidation badge, and verified Solana Devnet `GroupMarket` PDA — supporting 1-click `Download PNG`, `Copy image` (`ClipboardItem`), and lossless canonical URL copy.
- **Dual OrbitFlare + Helius Hedged RPC Router, Dynamic Priority Fees & Live On-Chain Tape:**
  - `src/lib/rpc-router.ts` scores **OrbitFlare Developer** (WebSocket `slotSubscribe` + WSS streaming), **Helius Developer** (CORS JSON-RPC + Enhanced Transactions REST), Custom RPC, and Public Devnet via EWMA latency + slot-lag tracking, staggered hedged reads, simultaneous dual-broadcast `sendRawTransaction`, and secret-redacted runtime overrides in the **Network Telemetry Popover**.
  - Decodes live global `pm-AMM` on-chain activity (`swap`, `redeem_pair`, `bet_commit`, `deposit_liquidity`, `withdraw_liquidity`, `claim_winnings`, `resolve_market` via 8-byte Anchor discriminators + inner SPL CPI transfers) directly in the `Positions` blotter.
  - Attaches dynamic `ComputeBudgetProgram.setComputeUnitPrice` (`getRecentPrioritizationFees`, clamped `[1_000, 250_000]` µL/CU) and surfaces live BPF compute units, packet byte budgets, and priority fees inside **Transaction X-Ray (`X` hotkey)**.
- **Headless Wallet Standard Modal & Full `pm-AMM` Lifecycle Coverage:**
  - Bespoke **Headless Wallet & Collateral Modal** (`useWallet()` + race-free `pendingWalletNameRef` connect for Phantom/Solflare/Backpack, pre-funded `24,980 cUSDC` Devnet demo account, `mUSDC` faucet, zero `@solana/wallet-adapter-react-ui` / zero render-blocking `DM Sans`).
  - Atomic `ix.swap` bundling (`<= 2` swaps / `<= 1.39M CU` / `<= 1,200B`), 1-click `Flatten all`, 0%-fee `Redeem pairs` (`ix.redeemPair`), **Dutch-Book Coherence Arbitrage Scanner**, **Liquidity & LVR** (`Deposit`/`Withdraw`/`lpPositionPnl`/`claimLpResiduals`), **BetVault v2 Duels**, and warm-preloaded `0ms` **`⌘K` Command Palette**.

---

## Measured Engineering & Performance Benchmarks (`QA_STRICT=1`)

Verified via automated headless Chromium Playwright harness (`QA_STRICT=1 node scripts/visual-qa.mjs`) across desktop (`1440×900@2x`) and mobile (`390×844@2x`) — both on root `/` and simulated GitHub Pages `/contour/` subpath:

| Metric | Measured (`/`) | Measured (`/contour/`) | Strict Budget | Status |
|---|---:|---:|---:|---|
| **TTFB** | `4 ms` | `3 ms` | `<= 800 ms` | PASS |
| **FCP** | `252 ms` | `272 ms` | `<= 1,800 ms` | PASS |
| **LCP** | `252 ms` | `272 ms` | `<= 2,500 ms` | PASS |
| **CLS (Cold Load)** | `0.0244` | `0.0261` | `<= 0.10` | PASS |
| **CLS (Post-13-Feature Navigation)** | `0.0244` | `0.0261` | `<= 0.10` | PASS |
| **JS Transfer / Decoded** | `451.3 KB` / `1,487.3 KB` | `451.3 KB` / `1,487.3 KB` | `<= 1,400 / 1,600 KB` | PASS |
| **CSS Transfer** | `9.4 KB` | `9.4 KB` | Zero `DM Sans` | PASS |
| **Console / Page / Asset 404 Errors** | `0 / 0 / 0` | `0 / 0 / 0` | `0 / 0 / 0` | PASS |
| **WCAG 2.1 AA Contrast (14 Surfaces)** | `0` violations (`>= 4.5:1`) | `0` violations (`>= 4.5:1`) | `0` violations | PASS |
| **Overflow / Missing ARIA / Orphaned Inputs / Undersized Targets** | `0px / 0 / 0 / 0` | `0px / 0 / 0 / 0` | `0` | PASS |
| **Interactive Features (13-Point Matrix)** | `13 / 13 passed` | `13 / 13 passed` | `13 / 13` | PASS |
| **Unit + RPC Router + Live Devnet E2E Tests** | `26 / 26 passed` (7 suites) | `26 / 26 passed` | `100%` | PASS |

Built adhering to all **17** workspace engineering, Solana infrastructure, and UI craft skills under `.agents/skills/`: `better-ui`, `emil-design-eng`, `frontend-design`, `helius`, `helius-dflow`, `helius-phantom`, `impeccable`, `orbitflare`, `pm-amm`, `restraint`, `safe-solana-builder`, `solana-dev`, `superpowers-verification`, `svm`, `vercel-composition-patterns`, `vercel-react-best-practices`, and `web-design-guidelines`.

---

## System Architecture

```mermaid
flowchart LR
    Pyth["Solana Devnet Pyth Push\nPriceUpdateV2 Accounts\n(SOL / BTC / ETH)"] -->|"WebSocket onAccountChange\n+ Batched Account Reads"| Router
    Helius["Helius Developer RPC\n+ Enhanced Tx REST"] <-->|"Hedged Fetch + Dual Broadcast\n+ Priority Fees + Tape"| Router["Dual-RPC Hedged Router\n(EWMA Latency + Slot Sync\n+ Secret Redaction)"]
    Orbit["OrbitFlare Developer\nWSS Slot & Stream Probe"] <--> Router

    subgraph Terminal["CONTOUR v3 100dvh Workbench (React 19 + Vite + @pm-amm/sdk@0.2.0)"]
        Modes["Pro Resizable Split-Pane\n<-> Express Thesis 2x2 Desk\n+ Vaul Mobile Drawer"]
        Chart["2D-Resizable TradingView v5\n+ ISeriesPrimitive Bands & Vol Cone\n+ Virtual AMM Depth Ladder"]
        Sculptor["Payoff Sculptor v3\nPyth PDF + pm-AMM Histogram\n+ 2D Heatmap + 72h Wick Backtester"]
        Bundler["Atomic Multi-Leg Bundler\n+ Dynamic Priority Fee & BPF X-Ray\n+ 0%-Fee Redeem Pairs + 2x Share Card"]
    end

    Router --> Terminal
    Wallet["Headless Wallet Standard\n(Phantom / Solflare / 24,980 cUSDC Demo)"] --> Bundler
    Bundler -->|"Single Atomic Solana Tx\n(<=2 swaps, <=1.39M CU, <=1,200B)"| Program["Solana Devnet pm-AMM\nGV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"]
```

---

## Live Verified Solana Devnet Accounts

| Component | Devnet Address (Solscan) | Live Role |
|---|---|---|
| **pm-AMM Program** | [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet) | Core Paradigm dynamic pm-AMM |
| **CONTOUR Collateral (`cUSDC`)** | [`Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`](https://solscan.io/account/Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7?cluster=devnet) | 6-decimal Devnet SPL collateral (auto-funded 24,980 cUSDC demo wallet) |
| **Ecosystem Collateral (`mUSDC`)** | [`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`](https://solscan.io/account/3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ?cluster=devnet) | 6-decimal pm-AMM Devnet mock USDC |
| **CONTOUR `CTR\|SOL` 4-Leg Strip** | [`6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ`](https://solscan.io/account/6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ?cluster=devnet) | Evergreen SOL ±3.0% strip (`$363–$563` leg depth, balanced odds, live atomic Straddle) |
| **CONTOUR `CTR\|BTC` 4-Leg Strip** | [`9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo`](https://solscan.io/account/9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo?cluster=devnet) | Evergreen BTC ±3.5% strip (live atomic Range Condor swap) |
| **CONTOUR `CTR\|ETH` 4-Leg Strip** | [`7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH`](https://solscan.io/account/7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH?cluster=devnet) | Evergreen ETH ±3.5% strip (live atomic Bull Turbo swap) |
| **CONTOUR BetVault v2 Duels** | [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL), [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC) | Live crowd-bootstrapped duels with 50% AMM LP seeding |
| **Atomic Multi-Leg Swap Txs** | [`4d7pnUeY…`](https://solscan.io/tx/4d7pnUeYZgYHJnBfDwny6X6gsVsmwwEaHM5LS52Np3X6NV9NEuQzvESuCeTMZtsM9WB7QcdfrUfUwp2xKvckdR6L?cluster=devnet) (Demo Player), [`4rmavtmd…`](https://solscan.io/tx/4rmavtmdUYRRrwGH2AKTfFKnncMatH5QsMvsABsPGBNp5S8K7o8vtYg9dUst7RiL5329DGGhBE1TnZCVjjrEhbPK?cluster=devnet), [`5zt2UfCh…`](https://solscan.io/tx/5zt2UfChKQfpyapN2x5NRT1jibjQpunyU32wGGoaBGAYDT8t2EDY18iZ3ZNgKtYE1xxpxoMgnaKTd6ZaXjh2KDTE?cluster=devnet), [`3mMCTins…`](https://solscan.io/tx/3mMCTins7upi7BvWSFnj4hvEhRmGXuLpmaMtsxDj488NtDyf6BmbMyFqXT9GEZS1cDi1x4dS9fqMgjSXae9xuUd?cluster=devnet) | Real single-tx 2-leg `pm_amm::swap` bundles confirmed on Solana Devnet |
| **5m Pyth Settlement & Claim Proof** | Market [`EYPnpJdq…`](https://solscan.io/account/EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j?cluster=devnet), Resolve [`4hGktMzX…`](https://solscan.io/tx/4hGktMzXTgNrY6PWGeZAhPLbcRZiQK1WxH9RahNVN4E5rzCN4v34Jay4gQcLPDgcjP4H5Aa2mkafrrhPQyMRg1Lh?cluster=devnet), Claim [`6UNYEvum…`](https://solscan.io/tx/6UNYEvum6FTbuz2v17nNMbLTRtV674VHHiHB5nAEHy8eVsRrawrttvZ3K63bUwBsb4CXJzZXdSDTNXFAUxaotTH?cluster=devnet) | Live end-to-end Pyth `PriceUpdateV2` (`SOL = $60.9052`) resolution + winning payout claim |
| **Pyth `SOL/USD` On-Chain** | [`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`](https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Pyth `BTC/USD` On-Chain** | [`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Pyth `ETH/USD` On-Chain** | [`42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`](https://solscan.io/account/42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Ecosystem SOL Band (Dec 19)** | [`GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3`](https://solscan.io/account/GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3?cluster=devnet) | 3-leg exhaustive strip (`L_eff ≈ 168`, live Dutch-Book arb) |
| **Ecosystem Basket (Dec 25)** | [`9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn`](https://solscan.io/account/9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn?cluster=devnet) | 4-leg `SOL/ETH/BTC/HYPE` strip (live Dutch-Book arb) |

---

## Quickstart & Commands

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Run all unit tests + dual-RPC router tests + live Solana Devnet E2E suite (26/26 across 7 suites)
npm test

# 3. Start local terminal (supports gitignored .env.local for local Helius / OrbitFlare keys)
npm run dev

# 4. Production build (code-split static SPA with relative ./assets/ & zero DM Sans)
npm run build

# 5. Run strict 13-feature / 14-surface Playwright CWV + WCAG 2.1 AA visual QA against preview server
npm run preview -- --port 4173 --host 0.0.0.0
npm run qa:strict

# 6. Optional: Seed custom CTR| GroupMarkets or run Pyth oracle keeper
#    (requires Devnet SOL in gitignored ./devnet-wallet.json)
npm run seed:devnet
npm run keeper:pyth
```

### Deploy in 1 Command
- **GitHub Pages (Zero-Secret Auto-Deploy on Push):** Included in [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) (`base: "./"` + `public/404.html` SPA redirect + optional domain-restricted `VITE_SOLANA_RPC_URL` fallback; never inlines raw API keys).
- **Vercel:** `npx vercel --prod` (configured via `vercel.json`).
- **Cloudflare Pages:** `npx wrangler pages deploy dist --project-name contour-pm-amm` (configured via `public/_redirects`).
- **Runtime Dual-RPC Overrides (OrbitFlare / Helius / Custom):** Click the top-right **Network Telemetry** pill to inspect live slot height, EWMA latency, and Pyth oracle age or configure local runtime overrides stored exclusively in `localStorage`.

---

## Why Solana?
Packing 2 Gaussian-invariant AMM swaps + dynamic priority fees + idempotent SPL Associated Token Account checks into **a single sub-second (<400ms), sub-cent atomic transaction** — while streaming live Pyth `PriceUpdateV2` accounts via Solana WebSockets, decoding live on-chain `pm-AMM` orderflow, and running live `VersionedTransaction` BPF X-Ray simulation — makes institutional structured volatility perps accessible to `$5–$100` tickets for the first time.
