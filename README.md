# CONTOUR — Structured Non-Linear Perps & Volatility Strips on Solana `pm-AMM`

> **Zero wick-liquidation non-linear perpetuals, volatility straddles, range condors, 2D early-exit `Price × Time` heatmaps, and live multi-outcome Dutch-Book coherence arbitrage — executed atomically on Solana via Paradigm's dynamic `pm-AMM` and streamed directly from on-chain Pyth `PriceUpdateV2` oracles.**

Built for the **Solana Foundation Perps & Prediction Markets Hackathon** (Main Track + **PREDICT Spark `pm-AMM` Bounty**).

- **GitHub Repository:** https://github.com/arshiaxbt/contour
- **GitHub Pages (Zero-Secret OIDC Auto-Deploy):** https://arshiaxbt.github.io/contour/ *(deployed via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) on every push to `main`; requires GitHub repo Settings → Pages → Source: GitHub Actions)*

---

## Why CONTOUR Exists (And What Sets CONTOUR v2 Apart Across 196+ Hackathon Repos)

1. **Linear Perps Punish Volatility Wicks:** Traditional perp DEXs restrict traders to 1D direction (`Long` / `Short`). During macro catalysts, whipsaws liquidate **both** sides intra-window — even when the directional thesis finishes right at expiry. CONTOUR quantifies that exact gap live via the **Brownian Reflection Principle** (`10x wick liq: XX% vs 0%`).
2. **On-Chain Options Failed Because of Liquidity Fragmentation & LVR:** Order-book options require institutional market makers across dozens of strikes; constant-product AMMs (`x · y = k`) bleed LPs to catastrophic Loss-Versus-Rebalancing (LVR) as binary payouts converge to `0` or `1`.
3. **The Dynamic `pm-AMM` Breakthrough:** Paradigm's dynamic Prediction Market AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) scales effective depth via $L_{\text{eff}}(t) = L_0 \sqrt{T - t}$ along a Gaussian invariant, holding LP LVR strictly **uniform** from launch to expiry with passive collateral liquidity.

### CONTOUR v2 Institutional Workbench Capabilities
- **TradingView `lightweight-charts` v5 Custom `ISeriesPrimitive` Overlays:** HiDPI HTML5 candlestick canvas (`1m / 5m / 15m / 1h`) with translucent bottom volume histogram, live Pyth spot & strike price lines, shaded profit/loss price bands (`PayoffPriceBandsPrimitive`), right-axis `BE` breakeven pills, toggleable `±1σ` / `±2σ` log-normal volatility cone (`VolatilityConePrimitive`), closed-form Gaussian `IV%` badge, clickable outcome probability ladder (`Click` cycles weight, `Shift+Click` flips Yes/No, shows Pyth fair-value edge), and an instant 4-rung `O(1)` **Virtual AMM Depth** impact preview.
- **Payoff Sculptor 2.0 (Multi-Horizon Curves + 2D `Price × Time` Heatmap):**
  - 1-click strategies (`Straddle`, `Condor`, `Bull turbo`, `Crash shield`, `Custom` via `1–5` hotkeys) comparing **Expiry** payoff, **Early exit now** dynamic `pm-AMM` mark-to-market curve, **Mid-life (50% T)** curve, and dashed **10x Perp liquidation cliff**.
  - Interactive **2D `Price × Time` Early-Exit `<canvas>` Heatmap** (`H` hotkey) showing real-time dynamic `pm-AMM` early-exit P&L across price and remaining time to expiry.
  - **3 Clickable Plain-English Scenario Cards** + **6-Metric Institutional Greeks Strip** (`Win prob. (PoP)`, `Pyth EV`, `Delta (Δ/1%)`, `Gamma (Γ)`, `Theta (Θ/d)`, and `10x wick liq % vs 0%`) + `O(1)` zero-re-render `requestAnimationFrame` pointer & keyboard (`ArrowLeft`/`ArrowRight`) scrubbing.
- **Live Solana Devnet WebSocket `PriceUpdateV2` Streaming:** Subscribes directly to on-chain 134-byte Devnet Pyth Push accounts (`SOL/USD`, `BTC/USD`, `ETH/USD`) via `connection.onAccountChange` with monotonic slot guards and batched `getMultipleAccountsInfo` bootstrapping (zero API keys, immune to Hermes 401 token walls).
- **Live Devnet BPF `simulateTransaction` Transaction X-Ray (`X` hotkey):** Compiles real `VersionedTransaction` (`v0`) packets and runs live Solana Devnet `simulateTransaction({ replaceRecentBlockhash: true, sigVerify: false })` right inside the order dock — exposing measured BPF compute units (`1,362,475 / 1.4M CU`), serialized byte budget (`830 / 1232 B`), 1% DAO / 1% Creator fee split, and missing ATA rent before signing.
- **Full `pm-AMM` Primitive & Position Lifecycle Coverage:**
  - Atomic `ix.swap` bundling (`<= 2` swaps / `<= 1.39M CU` / `<= 1,200B` per packet, automatic multi-tx `signAllTransactions` splitting).
  - **1-Click `Flatten all`** atomic exit and **0%-Fee `Redeem pairs`** (`client.ix.redeemPair`, up to 6 matched YES+NO pairs/tx).
  - **Live Multi-Outcome Dutch-Book Coherence Arbitrage Scanner** detecting net-of-2%-fee risk-free arbitrage whenever $\sum P_i \neq 100\%$.
  - **`Quant Lab & LP`**: Full `Deposit` + `Withdraw` (`withdrawLiquidity`), live on-chain `fetchLpPosition` + `lpPositionPnl`, `claimLpResiduals`, and Uniform-LVR vs. CPMM divergence visualization.
  - **`BetVault v2` Duels**: Batched `betVault.fetchMultiple` + `betPosition.fetchMultiple`, `?vault=<pda>` deep links, `betKeptCollateral` floor display, UTF-8 byte guard, and full `Commit` / `Launch AMM` / `Claim payout` / `Refund stake` lifecycle.
- **120Hz Keyboard Power-User & Mobile UX:** Instant `0ms` **`⌘K` Command Palette** (`cmdk`), lossless bidirectional shareable strategy URLs (`?strip=&preset=&stake=&slip=&w=&view=&mode=&tab=`), native Wallet Standard (`Solflare` / `Phantom`, `-243 MB` dependency bloat removed), pre-funded Devnet Demo Account (`24,980 cUSDC + 0.30 SOL`), and a `390px` mobile sticky bottom bar + slide-up execution drawer.

---

## Measured Engineering & Performance Benchmarks (`QA_STRICT=1`)

Verified via automated headless Chromium Playwright harness (`QA_STRICT=1 node scripts/visual-qa.mjs`) across desktop (`1440×900`) and mobile (`390×844`) — both on root `/` and simulated GitHub Pages `/contour/` subpath:

| Metric | Measured (`/`) | Measured (`/contour/`) | Strict Budget | Status |
|---|---|---|---|---|
| **TTFB** | `9 ms` | `5 ms` | `<= 800 ms` | PASS |
| **FCP** | `296 ms` | `184 ms` | `<= 1800 ms` | PASS |
| **LCP** | `296 ms` | `184 ms` | `<= 2500 ms` | PASS |
| **CLS (Load & Post-Interaction)** | `0.0646` (`0.0000` post-nav) | `0.0626` (`0.0000` post-nav) | `<= 0.10` | PASS |
| **JS Transfer / Decoded** | `399.7 KB` / `1318 KB` | `1320.4 KB` / `1318 KB` | `<= 1400 / 1600 KB` | PASS |
| **Largest JS Chunk** | `362 kB` (`108 kB` gzip) | `362 kB` (`108 kB` gzip) | `< 500 kB` (0 warnings) | PASS |
| **WCAG 2.1 AA Contrast (6 Surfaces)** | `0` violations (`>= 4.5:1`) | `0` violations (`>= 4.5:1`) | `0` violations | PASS |
| **Horizontal Overflow / ARIA / Labels** | `0px` / `0` / `0` | `0px` / `0` / `0` | `0` | PASS |
| **Interactive Features (9-Point Matrix)** | `9 / 9 passed` | `9 / 9 passed` | `9 / 9` | PASS |
| **Unit + Live Devnet E2E Tests** | `16 / 16 passed` (`1.29s`) | `16 / 16 passed` | `100%` | PASS |

Built adhering to 12 workspace engineering & craft skills under `.agents/skills/`: `frontend-design`, `web-design-guidelines`, `vercel-react-best-practices`, `vercel-composition-patterns`, `emil-design-eng`, `better-ui`, `restraint`, `impeccable`, `solana-dev`, `safe-solana-builder`, `pm-amm`, and `superpowers-verification`.

---

## System Architecture

```mermaid
flowchart LR
    Pyth["Solana Devnet Pyth Push\nPriceUpdateV2 Accounts\n(SOL / BTC / ETH)"] -->|"WebSocket onAccountChange\n+ 1x getMultipleAccountsInfo"| Terminal
    CEX["Binance US / Kraken\nPublic OHLC Feeds (1m/5m/15m/1h)"] --> Terminal

    subgraph Terminal["CONTOUR v2 Workbench (React 19 + Vite + @pm-amm/sdk@0.2.0)"]
        Chart["TradingView v5 Chart\n+ ISeriesPrimitive Bands & Vol Cone\n+ Virtual AMM Depth Ladder"]
        Solver["Safeguarded Newton pm-AMM Engine\n+ Multi-Horizon Curves & 2D Heatmap\n+ PoP / EV / Greeks / Dutch-Book Arb"]
        Bundler["Atomic Multi-Leg Bundler\n+ Live Devnet v0 BPF X-Ray Sim\n+ 0%-Fee Redeem Pairs"]
        Quant["Quant Lab (Deposit/Withdraw LP)\n+ BetVault v2 Duels + Cmd+K Palette"]
    end

    Wallet["Pre-Funded Devnet Demo\nOR Wallet Standard (Solflare/Phantom)"] --> Bundler
    Bundler -->|"Single Atomic Solana Tx\n(<=2 swaps, <=1.39M CU, <=1,200B)"| Program["Solana Devnet pm-AMM\nGV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"]
    Program -->|"Single-Wave Batched RPC"| Terminal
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

# 2. Run all unit tests + live Solana Devnet E2E integration suite (16/16)
npm test

# 3. Start local terminal
npm run dev

# 4. Production build (code-split static SPA with relative ./assets/ for GitHub Pages / Vercel / Cloudflare)
npm run build

# 5. Run strict 11-view Playwright CWV + WCAG 2.1 AA visual QA against preview server
npm run preview -- --port 4173 --host 0.0.0.0
npm run qa:strict

# 6. Optional: Seed custom CTR| GroupMarkets or run Pyth oracle keeper
#    (requires Devnet SOL in gitignored ./devnet-wallet.json)
npm run seed:devnet
npm run keeper:pyth
```

### Deploy in 1 Command
- **GitHub Pages (Auto-Deploy on Push):** Included in [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) (`base: "./"` + `public/404.html` SPA redirect).
- **Vercel:** `npx vercel --prod` (configured via `vercel.json`).
- **Cloudflare Pages:** `npx wrangler pages deploy dist --project-name contour-pm-amm` (configured via `public/_redirects`).
- **Custom RPC (OrbitFlare / Helius):** Set `VITE_SOLANA_RPC_URL` or paste directly in the top-right **RPC Settings** modal at runtime.

---

## Why Solana?
Packing 2 Gaussian-invariant AMM swaps + idempotent SPL Associated Token Account checks + Compute Budget into **a single sub-second (<400ms), sub-cent atomic transaction** — while streaming live Pyth `PriceUpdateV2` accounts directly from the same chain via Solana WebSockets and running live `VersionedTransaction` BPF X-Ray simulation — makes institutional structured volatility perps accessible to `$5–$100` tickets for the first time.
