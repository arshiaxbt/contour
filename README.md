# CONTOUR — Structured Non-Linear Perps & Volatility Strips on Solana `pm-AMM`

> **Zero wick-liquidation non-linear perpetuals, closed-form `Equalize` & `Kelly EV` payoff sculpting with Pyth probability density backdrops, cross-asset IV & Pyth statistical alpha scanning across 27 live markets, 300-bar `5x/10x/20x` historical wick backtesting, and multi-outcome Dutch-Book coherence arbitrage — executed atomically on Solana via Paradigm's dynamic `pm-AMM`, routed over Dual OrbitFlare + Helius hedged RPC infrastructure, and streamed directly from on-chain Pyth `PriceUpdateV2` oracles.**

Built for the **Solana Foundation Perps & Prediction Markets Hackathon** (Main Track + **PREDICT Spark `pm-AMM` Bounty**).

- **GitHub Repository:** https://github.com/arshiaxbt/contour
- **GitHub Pages (Zero-Secret OIDC Auto-Deploy):** https://arshiaxbt.github.io/contour/ *(deployed via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) on every push to `main`; requires GitHub repo Settings → Pages → Source: GitHub Actions)*
- **Machine-Readable + Editorial Design System:** [`DESIGN.md`](DESIGN.md) (`@google/design.md lint` `0` errors / `0` warnings) & [`docs/ENHANCED_PROMPT.md`](docs/ENHANCED_PROMPT.md) (`stitch-skills` `extract-design-md` + `enhance-prompt`)

---

## Why CONTOUR Exists (And What Sets CONTOUR v5 Apart)

1. **Linear Perps Punish Volatility Wicks:** Traditional perp DEXs restrict traders to 1D direction (`Long` / `Short`). During macro catalysts, intra-candle whipsaws liquidate **both** sides (`-18.4%` at `5x`, `-9.2%` at `10x`, `-4.6%` at `20x`) even when the thesis finishes right at expiry. CONTOUR quantifies that exact gap live via the **Brownian Reflection Principle** (`10x wick liq: XX% vs 0%`) and proves it bar-by-bar over 300 real historical candles in the **72-Hour Historical Wick Liquidation Backtester**.
2. **On-Chain Options Failed Because of Liquidity Fragmentation & LVR:** Order-book options require institutional market makers across dozens of strikes; constant-product AMMs (`x · y = k`) bleed LPs to catastrophic Loss-Versus-Rebalancing (LVR) as binary payouts converge to `0` or `1`.
3. **The Dynamic `pm-AMM` Breakthrough:** Paradigm's dynamic Prediction Market AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) scales effective depth via $L_{\text{eff}}(t) = L_0 \sqrt{T - t}$ along a Gaussian invariant, holding LP LVR strictly **uniform** from launch to expiry with passive collateral liquidity.

### CONTOUR v5 Institutional Workbench Capabilities
- **Canonical `DESIGN.md` Specification, Baseline Web Platform (`Modern Web Guidance`) & `100/100` Lighthouse Accessibility:**
  - Formalized in [`DESIGN.md`](DESIGN.md) (`@google/design.md lint DESIGN.md`: `0` errors, `0` warnings across 29 color tokens, 11 typography scales, 7 rounding tiers, 9 spacing tokens, and 21 components) alongside [`docs/ENHANCED_PROMPT.md`](docs/ENHANCED_PROMPT.md).
  - Upgraded with `GoogleChrome/modern-web-guidance` Baseline Web Platform primitives: `@container` inline-size split-pane responsiveness (`.pane-container` / `.pane-container-fill`), perceptual `color-mix(in oklab, ...)` semantic fills, `text-wrap: balance` / `pretty`, `@starting-style` top-layer transitions, `scrollbar-gutter: stable`, `@media (forced-colors: active)` high-contrast fallbacks, and reduced-motion-guarded `document.startViewTransition` (`Pro` <-> `Express` and Blotter tab transitions).
  - Audited via Chrome DevTools MCP (`a11y-debugging`) to **`100/100` (`1.00`) Lighthouse Accessibility on both Desktop and Mobile**: strict `h1 -> h2 -> h3` outline (`0` skipped levels), `.skip-link` (`#main-workbench`), centralized `.sr-only` `role="status" aria-live="polite"` announcer, WAI-ARIA roving `role="tablist"` / `role="tab"` / `role="tabpanel"` keyboard navigation (`ArrowLeft` / `ArrowRight` / `Home` / `End` + non-color `2px` active underline), and cyclic `Tab` / `Shift+Tab` modal focus traps with `Escape` return-focus across all dialogs.
- **Locked `100dvh` Resizable Split-Pane Workbench + `vaul` Mobile Order Drawer:**
  - Desktop (`>= 1024px`) runs a zero-page-scroll `100dvh` resizable split-pane terminal (`react-resizable-panels` v4 `Group` / `Panel` / `Separator` with `1px` structural hairlines, pixel-preserved `368px` right Execution Dock, and above-the-fold `Positions` blotter that auto-expands to `44%` for `Arbitrage`, `Wick Backtest`, `Duels`, and `Liquidity & LVR`).
  - Mobile (`< 1024px`) frames 42 crisp candlesticks + right-hand volatility cone on `390px` screens with a sticky execution bar and a physics-driven **`vaul` slide-up Order Drawer**.
- **Direct-Manipulation Payoff Sculptor v5 with Closed-Form `Equalize` & `Kelly EV` Optimizers:**
  - **Closed-Form `Equalize` Wing Balancer (`solveEqualPayoutWeights`)**: Solves the inverse Gaussian `pm-AMM` reserve curve via binary search on target outcome shares so skewed leg odds or unequal `L_eff` pool depths yield **identical dollar payouts** across every active winning zone.
  - **Pyth `Kelly EV` Fair-Value Optimizer (`solveKellyEdgeWeights`)**: Compares closed-form Pyth log-normal fair probabilities against post-2%-fee `pm-AMM` marginal prices across both `Yes` and `No` sides, sizing fractional-Kelly weights into the highest positive-EV bands in 1 click.
  - Renders the Jade/Cobalt split-shaded Pyth Log-Normal terminal PDF bell over discrete `pm-AMM` implied band density columns, exact-step **Expiry** curve, smooth `T+0` **Early exit now** and **Mid-life** MTM curves, dashed **10x Perp liquidation** curve, hollow `$0` `BE` nodes, full-height `120Hz` draggable band pillars, single-row fluid `role="slider"` strip, `@number-flow/react` Greeks, and an interactive **2D `Price × Time` `<canvas>` Heatmap** (`H` hotkey).
- **Cross-Asset IV & Pyth Statistical Alpha Scanner Desk (`Arbitrage` tab / `AlphaScannerPanel`):**
  - Ranks all 7 strips (27 live on-chain markets across `cUSDC` and `mUSDC`) simultaneously by **Cross-Asset Implied Volatility** (`SOL IV`, `BTC IV`, `ETH IV`), **Dutch-Book Coherence** ($\sum P_i \neq 100\%$ risk-free net-of-2%-fee locked profit), and **Best Pyth Fair-Value Leg Edge** (`1-click Load arb` or `Load Pyth edge` straight into the execution ticket).
- **300-Bar Real Historical `5x / 10x / 20x` Wick Liquidation Backtester (`W` hotkey / `Wick Backtest` tab):**
  - Post-LCP `prefetchBacktestCandles` warms 300 real `15m` and `1h` Binance US / Kraken OHLC bars in memory (`45s` TTL cache) so `Wick Backtest` renders in `0ms` with zero synthetic data.
  - Compares CONTOUR (`$0.00` wick liquidation via `evalEarlyExitPnl`) against isolated **`5x` (`-18.4%`), `10x` (`-9.2%`), and `20x` (`-4.6%`)** linear perpetuals (`Max whipsaw` sub-window optimizer, `24h`, `48h`, `72h`) with an underlying spot & intra-candle high/low wick trace.
- **Reversible `Express` Thesis Desk (`?desk=express`) & 2x Retina (`1200×630`) PnL Share Card:**
  - Toggle instantly between **Pro** and **Express Thesis Mode** (4 live thesis cards: *Volatility breakout*, *Range chop yield*, *Convex bull surge*, *Dutch-book arbitrage*), and export a `1200×630` 2x Retina PNG strategy or position card (`Download PNG`, `Copy image`, canonical URL).
- **Dual OrbitFlare (`14ms` WSS) + Helius Hedged RPC Router, Dynamic Priority Fees & Live On-Chain Tape:**
  - Scores **OrbitFlare Developer** (`14ms` WSS `slotSubscribe` hedged telemetry) and **Helius Developer** (CORS JSON-RPC + Enhanced REST) with wall-clock-discounted slot-lag tracking, simultaneous dual-broadcast `sendRawTransaction`, dynamic `ComputeBudgetProgram.setComputeUnitPrice` (`[1_000, 250_000]` µL/CU), live BPF **Transaction X-Ray (`X`)**, and a real-time decoded **`pm-AMM` On-Chain Trade Tape**.
- **Dual-Collateral Pre-Funded Judge Demo Account & Headless Wallet Standard Modal:**
  - Zero-`DM Sans` bespoke headless `useWallet()` modal (1-click Phantom/Solflare/Backpack connect) + pre-funded Demo Account holding **`24,980 cUSDC` + `1,000 mUSDC` + `0.30 SOL`**, **2 live open SOL Straddle legs**, a **live `$50 cUSDC` LP position** (`Live LP position: $49.99 (9.4% share)` badge in `Liquidity & LVR`), a **live `$25 cUSDC` `SOL Duel` commitment**, and pre-initialized `SOL Band` `mUSDC` ATAs for 1-click multi-collateral execution.

---

## Measured Engineering, Lighthouse `100/100` & Performance Benchmarks (`QA_STRICT=1`)

Verified via Chrome DevTools MCP (`a11y-debugging` `lighthouse_audit` + Accessibility Tree & keyboard focus-trap verification), `@google/design.md lint DESIGN.md`, and automated headless Chromium Playwright harness (`QA_STRICT=1 node scripts/visual-qa.mjs`) across desktop (`1440×900@2x`) and mobile (`390×844@2x`) — both on root `/` and simulated GitHub Pages `/contour/` subpath:

| Metric | Measured (`/`) | Measured (`/contour/`) | Strict Budget | Status |
|---|---:|---:|---:|---|
| **Lighthouse Accessibility (Desktop & Mobile)** | **`100 / 100` (`1.00`)** | **`100 / 100` (`1.00`)** | `100 / 100` (`0` failed audits) | PASS |
| **`@google/design.md lint DESIGN.md`** | `0` errors, `0` warnings | `0` errors, `0` warnings | `0` errors / warnings | PASS |
| **TTFB** | `4 ms` | `3 ms` | `<= 800 ms` | PASS |
| **FCP** | `272 ms` | `268 ms` | `<= 1,800 ms` | PASS |
| **LCP** | `272 ms` | `268 ms` | `<= 2,500 ms` | PASS |
| **CLS (Cold Load)** | `0.0256` | `0.0245` | `<= 0.10` | PASS |
| **CLS (Post-16-Feature Navigation)** | `0.0897` | `0.0898` | `<= 0.10` | PASS |
| **JS Transfer / Decoded** | `464.3 KB` / `1,526.3 KB` | `464.3 KB` / `1,526.3 KB` | `<= 1,400 / 1,600 KB` | PASS |
| **CSS Transfer** | `10.9 KB` | `10.9 KB` | Zero `DM Sans` | PASS |
| **Console / Browser Issues / Page / Asset 404 Errors** | `0 / 0 / 0 / 0` | `0 / 0 / 0 / 0` | `0` | PASS |
| **WCAG 2.1 AA Contrast & Outline (17 Surfaces)** | `0` violations (`>= 4.5:1`, `h1->h2->h3`) | `0` violations (`>= 4.5:1`, `h1->h2->h3`) | `0` violations | PASS |
| **Overflow / Missing ARIA / Orphaned Inputs / Broken Refs** | `0px / 0 / 0 / 0` | `0px / 0 / 0 / 0` | `0` | PASS |
| **Interactive Features (16-Point Matrix)** | `16 / 16 passed` | `16 / 16 passed` | `16 / 16` | PASS |
| **Unit + Quant v4 + RPC Router + Live Devnet E2E Tests** | `29 / 29 passed` (8 suites) | `29 / 29 passed` | `100%` | PASS |

Built adhering to all **23** workspace engineering, Google design system, Baseline web platform, accessibility, Solana infrastructure, and UI craft skills under `.agents/skills/`: `a11y-debugging`, `better-ui`, `design-md`, `emil-design-eng`, `enhance-prompt`, `extract-design-md`, `frontend-design`, `gemini-frontend-design`, `helius`, `helius-dflow`, `helius-phantom`, `impeccable`, `modern-web-guidance`, `orbitflare`, `pm-amm`, `restraint`, `safe-solana-builder`, `solana-dev`, `superpowers-verification`, `svm`, `vercel-composition-patterns`, `vercel-react-best-practices`, and `web-design-guidelines`.

---

## System Architecture

```mermaid
flowchart LR
    Pyth["Solana Devnet Pyth Push\nPriceUpdateV2 Accounts\n(SOL / BTC / ETH)"] -->|"WebSocket onAccountChange\n+ Batched Account Reads"| Router
    Helius["Helius Developer RPC\n+ Enhanced Tx REST"] <-->|"Hedged Fetch + Dual Broadcast\n+ Priority Fees + Tape"| Router["Dual-RPC Hedged Router\n(EWMA Latency + Slot Sync\n+ Secret Redaction)"]
    Orbit["OrbitFlare Developer\n14ms WSS Slot & Stream Probe"] <--> Router

    subgraph Terminal["CONTOUR v5 100dvh Workbench (React 19 + Vite + @pm-amm/sdk@0.2.0)"]
        Modes["Pro Resizable Split-Pane (@container)\n<-> Express Thesis Desk (View Transitions)\n+ Vaul Mobile Drawer"]
        Chart["2D-Resizable TradingView v5\n+ ISeriesPrimitive Bands & Vol Cone\n+ Virtual AMM Depth Ladder"]
        Sculptor["Payoff Sculptor v5\nEqualize + Kelly EV Optimizers\n+ 2D Heatmap + 300-Bar Wick Backtest"]
        Scanner["Cross-Asset IV & Pyth Alpha Desk\n+ Atomic Bundler & BPF X-Ray\n+ 0%-Fee Redeem + 2x Share Card"]
    end

    Router --> Terminal
    Wallet["Headless Wallet Standard\n(Phantom / Solflare / 24,980 cUSDC + 1,000 mUSDC Demo)"] --> Scanner
    Scanner -->|"Single Atomic Solana Tx\n(<=2 swaps, <=1.39M CU, <=1,200B)"| Program["Solana Devnet pm-AMM\nGV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"]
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
| **CONTOUR BetVault v2 Duels** | [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL, live `$25` Demo Yes commit), [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC) | Live crowd-bootstrapped duels with 50% AMM LP seeding |
| **Live Demo LP & Duel Seeding Txs** | LP [`2NqRWs6q…`](https://solscan.io/tx/2NqRWs6qjZZ5NALs4Z5LFjAQA6rqv3LPaAWpgmVfiVHSmMQc9cZvyLDccBRU76eg2Gz8ffEtcUTVUMVvsvBbgTCq?cluster=devnet), Duel [`5XgrzE6N…`](https://solscan.io/tx/5XgrzE6NLt8HTjDrhoBHP9DjS1ceip4XFL2rGUmKqW5dAQsab8vb2DLiM8hZBGroZtbGBQH9QvaXXmVjc5haye7h?cluster=devnet), mUSDC [`5jtimwoZ…`](https://solscan.io/tx/5jtimwoZTSJtBUpTRg4SXdi3pnHf24UzkBh1bjAuusUis97dedvML3YhhJKQS5xnjU5LcQyf8t1Mw8S5cfsa7ZZE?cluster=devnet) | Verified on-chain Demo Player LP deposit, BetVault commit, and `1,000 mUSDC` funding |
| **Atomic Multi-Leg Swap Txs** | [`4d7pnUeY…`](https://solscan.io/tx/4d7pnUeYZgYHJnBfDwny6X6gsVsmwwEaHM5LS52Np3X6NV9NEuQzvESuCeTMZtsM9WB7QcdfrUfUwp2xKvckdR6L?cluster=devnet) (Demo Player), [`4rmavtmd…`](https://solscan.io/tx/4rmavtmdUYRRrwGH2AKTfFKnncMatH5QsMvsABsPGBNp5S8K7o8vtYg9dUst7RiL5329DGGhBE1TnZCVjjrEhbPK?cluster=devnet), [`5zt2UfCh…`](https://solscan.io/tx/5zt2UfChKQfpyapN2x5NRT1jibjQpunyU32wGGoaBGAYDT8t2EDY18iZ3ZNgKtYE1xxpxoMgnaKTd6ZaXjh2KDTE?cluster=devnet), [`3mMCTins…`](https://solscan.io/tx/3mMCTins7upi7BvWSFnj4hvEhRmGXuLpmaMtsxDj488NtDyf6BmbMyFqXT9GEZS1cDi1x4dS9fqMgjSXae9xuUd?cluster=devnet) | Real single-tx 2-leg `pm_amm::swap` bundles confirmed on Solana Devnet |
| **5m Pyth Settlement & Claim Proof** | Market [`EYPnpJdq…`](https://solscan.io/account/EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j?cluster=devnet), Resolve [`4hGktMzX…`](https://solscan.io/tx/4hGktMzXTgNrY6PWGeZAhPLbcRZiQK1WxH9RahNVN4E5rzCN4v34Jay4gQcLPDgcjP4H5Aa2mkafrrhPQyMRg1Lh?cluster=devnet), Claim [`6UNYEvum…`](https://solscan.io/tx/6UNYEvum6FTbuz2v17nNMbLTRtV674VHHiHB5nAEHy8eVsRrawrttvZ3K63bUwBsb4CXJzZXdSDTNXFAUxaotTH?cluster=devnet) | Live end-to-end Pyth `PriceUpdateV2` (`SOL = $60.9052`) resolution + winning payout claim |
| **Pyth `SOL/USD` On-Chain** | [`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`](https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Pyth `BTC/USD` On-Chain** | [`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Pyth `ETH/USD` On-Chain** | [`42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`](https://solscan.io/account/42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle (WebSocket streamed) |
| **Ecosystem SOL Band (Dec 19)** | [`GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3`](https://solscan.io/account/GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3?cluster=devnet) | 3-leg exhaustive strip (`L_eff ≈ 168`, live Dutch-Book arb, pre-initialized Demo `mUSDC` ATAs) |
| **Ecosystem Basket (Dec 25)** | [`9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn`](https://solscan.io/account/9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn?cluster=devnet) | 4-leg `SOL/ETH/BTC/HYPE` strip (live Dutch-Book arb) |

---

## Quickstart & Commands

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Run all unit + quant v4 + dual-RPC router + live Solana Devnet E2E tests (29/29 across 8 suites)
npm test

# 3. Start local terminal (supports gitignored .env.local for local Helius / OrbitFlare keys)
npm run dev

# 4. Production build (code-split static SPA with relative ./assets/ & zero DM Sans)
npm run build

# 5. Lint canonical DESIGN.md & run strict 16-feature / 17-surface Playwright CWV + WCAG 2.1 AA visual QA
npx -y @google/design.md lint DESIGN.md
npm run preview -- --port 4173 --host 0.0.0.0
npm run qa:strict

# 6. Optional: Seed / rebalance Devnet pools or run Pyth oracle keeper
#    (requires Devnet SOL in gitignored ./devnet-wallet.json)
node scripts/upgrade-devnet-v4.mjs
npm run keeper:pyth
```

### Deploy in 1 Command
- **GitHub Pages (Zero-Secret Auto-Deploy on Push):** Included in [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) (`base: "./"` + `public/404.html` SPA redirect + optional domain-restricted `VITE_SOLANA_RPC_URL` fallback; never inlines raw API keys).
- **Vercel:** `npx vercel --prod` (configured via `vercel.json`).
- **Cloudflare Pages:** `npx wrangler pages deploy dist --project-name contour-pm-amm` (configured via `public/_redirects`).
- **Runtime Dual-RPC Overrides (OrbitFlare / Helius / Custom):** Click the top-right **Network Telemetry** pill to inspect live slot height, OrbitFlare WSS + Helius HTTP latency, and Pyth oracle age or configure local runtime overrides stored exclusively in `localStorage`.

---

## Why Solana?
Packing 2 Gaussian-invariant AMM swaps + dynamic priority fees + idempotent SPL Associated Token Account checks into **a single sub-second (<400ms), sub-cent atomic transaction** — while streaming live Pyth `PriceUpdateV2` accounts via Solana WebSockets, decoding live on-chain `pm-AMM` orderflow, and running live `VersionedTransaction` BPF X-Ray simulation — makes institutional structured volatility perps accessible to `$5–$100` tickets for the first time.
