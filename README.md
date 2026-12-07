# CONTOUR — Structured Non-Linear Perps & Volatility Strips on Solana `pm-AMM`

> **Zero wick-liquidation non-linear perpetuals, volatility straddles, range condors, and live multi-outcome Dutch-Book coherence arbitrage — executed atomically on Solana via Paradigm's dynamic `pm-AMM` and settled against direct on-chain Pyth `PriceUpdateV2` oracles.**

Built for the **Solana Foundation Perps & Prediction Markets Hackathon** (Main Track + **PREDICT Spark `pm-AMM` Bounty**).

---

## Why CONTOUR Exists (The Real Problem)

1. **Linear Perps Punish Volatility Wicks:** On traditional perpetual DEXs, retail and pro traders can only express 1D linear direction (`Long` or `Short`). During high-volatility macro catalysts (FOMC, CPI, liquidation cascades), whipsaws liquidate **both** longs and shorts intra-window even when the thesis is right at expiry.
2. **On-Chain Options Failed Because of Liquidity Fragmentation & LVR:** Order-book options require institutional market makers across dozens of strikes; constant-product AMMs (`x · y = k`) bleed LPs to catastrophic Loss-Versus-Rebalancing (LVR) as binary payouts approach expiry (`0` or `1`).
3. **The `pm-AMM` Breakthrough:** Paradigm's dynamic Prediction Market AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) decays liquidity dynamically via $L_{\text{eff}}(t) = L_0 \sqrt{T - t}$ along a Gaussian invariant, keeping LP LVR strictly **uniform** through expiry with passive mUSDC liquidity.

**CONTOUR** turns contiguous `pm-AMM` outcome strips (`GroupMarket`s and multi-strike pools) into an institutional **Structured Non-Linear Perp Terminal**:
- **Studio Financial Workbench UI:** Edge-to-edge split-pane terminal powered by **TradingView `lightweight-charts` v5** HTML5 candlesticks with live Pyth spot & strike price lines, cursor-scrubbing interactive Payoff Sculptor, tactile leg allocation controls, `sonner` execution toasts, and Playwright headless Chromium visual QA.
- **1-Click Structured Strategies:** `Straddle` (long volatility either way), `Condor` (chop yield), `Bull turbo` (convex upside with `$0.00` wick-liquidation risk), `Crash shield`, and interactive `Custom` per-leg weights & `Yes`/`No` polarity.
- **BPF Compute-Unit & Packet-Aware Atomic Bundling:** Measured live Devnet `pm_amm::swap` cost (`~678k CU/swap`) — packs up to 2 swaps (`~1.36M CU <= 1.4M CU`) into **one atomic Solana transaction** under Solana's 1,232-byte legacy packet limit, automatically separating missing ATA creation or excess legs via `signAllTransactions`.
- **Live Multi-Outcome Coherence Arbitrage Scanner:** Detects $\sum P_i \neq 100\%$ across live Devnet `GroupMarket` strips and solves exact **net-of-2%-fee** risk-free Dutch-Book bundles (`Buy All N YES` when under-sum, `Buy All N NO` guaranteeing $(N-1)\cdot Q$ payout when over-sum) across both CONTOUR (`cUSDC`) and ecosystem (`mUSDC`) strips.
- **Direct On-Chain Solana Devnet Pyth `PriceUpdateV2` Oracles:** Decodes live 134-byte on-chain Pyth Push accounts in one batched `getMultipleAccountsInfo` RPC call (zero HTTP API keys, immune to Hermes 401 token walls) — backed by a verified live resolved + claimed 5-minute Pyth round on Devnet.
- **Zero-Friction Instant Trading:** Pre-funded Devnet Demo Account (`24,980 cUSDC + 0.30 SOL`, 24 pre-initialized YES/NO ATAs, 2 live open positions on first load) + native **Solflare & Phantom** wallet adapter + **Anchor RPC Preflight Simulator**.
- **Full `pm-AMM` Primitive Coverage:** `GroupMarket`, atomic `ix.swap`, `BetVault v2` (peer-to-peer crowd-bootstrapped duels), passive `depositLiquidity` + `claimLpResiduals` (`dC_t` continuous time-decay yield) + Uniform-LVR Quant Lab (`@pm-amm/sdk/math`), and `createGroup` / `resolveMarket` Pyth oracle keeper scripts.

---

## System Architecture

```mermaid
flowchart LR
    Pyth["Solana Devnet Pyth Push\nPriceUpdateV2 Accounts\n(SOL / BTC / ETH)"] -->|"1x getMultipleAccountsInfo\n(offset 73 LE binary)"| Terminal
    CEX["Binance US / Kraken\nPublic OHLC Feeds"] --> Terminal

    subgraph Terminal["CONTOUR Terminal (React + Vite + @pm-amm/sdk@0.2.0)"]
        Chart["Live Price + Strip Band Overlay"]
        Solver["Non-Linear Payoff Solver\n& Dutch-Book Coherence Engine\n(Accrual-Aware L_eff = L0*sqrt(T-t))"]
        Bundler["Atomic Multi-Leg Bundler\n(<=1,200B Legacy Packet Check\n+ Idempotent YES/NO ATAs)"]
        Quant["pm-AMM Quant Lab\n(Uniform LVR vs CPMM + LP)"]
    end

    Wallet["1-Tap Devnet Burner\nOR Solflare / Phantom"] --> Bundler
    Bundler -->|"Single Atomic Solana Tx\n(N x pm_amm::swap)"| Program["Solana Devnet pm-AMM\nGV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"]
    Program -->|"1x Anchor fetchMultiple"| Terminal
```

---

## Live Verified Solana Devnet Accounts

| Component | Devnet Address (Solscan) | Live Role |
|---|---|---|
| **pm-AMM Program** | [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet) | Core Paradigm dynamic pm-AMM |
| **CONTOUR Collateral (`cUSDC`)** | [`Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`](https://solscan.io/account/Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7?cluster=devnet) | 6-decimal Devnet SPL collateral (auto-funded 25,000 cUSDC demo wallet) |
| **Ecosystem Collateral (`mUSDC`)** | [`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`](https://solscan.io/account/3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ?cluster=devnet) | 6-decimal pm-AMM Devnet mock USDC |
| **CONTOUR `CTR\|SOL` 4-Leg Strip** | [`6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ`](https://solscan.io/account/6WfmuvZ347C45x9gP2Nt4a7KCwvUNPVtXwjfA5YyfLtJ?cluster=devnet) | 9-day evergreen SOL ±3.0% strip (live atomic Straddle & Momentum swaps) |
| **CONTOUR `CTR\|BTC` 4-Leg Strip** | [`9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo`](https://solscan.io/account/9HEh5NyMsEGF1Mm6aSFXruvJKsA3VvKK2WEsyShnCSPo?cluster=devnet) | 9-day evergreen BTC ±3.5% strip (live atomic Range Condor swap) |
| **CONTOUR `CTR\|ETH` 4-Leg Strip** | [`7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH`](https://solscan.io/account/7RzvFBLxsjAauavekt6hH4hyRWufJAsnsiTBgfxG8PFH?cluster=devnet) | 9-day evergreen ETH ±3.5% strip (live atomic Bull Turbo swap) |
| **CONTOUR BetVault v2 Duels** | [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL), [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC) | Live crowd-bootstrapped duels with 50% AMM LP seeding |
| **Atomic Multi-Leg Swap Txs** | [`4d7pnUeY…`](https://solscan.io/tx/4d7pnUeYZgYHJnBfDwny6X6gsVsmwwEaHM5LS52Np3X6NV9NEuQzvESuCeTMZtsM9WB7QcdfrUfUwp2xKvckdR6L?cluster=devnet) (Demo Player), [`4rmavtmd…`](https://solscan.io/tx/4rmavtmdUYRRrwGH2AKTfFKnncMatH5QsMvsABsPGBNp5S8K7o8vtYg9dUst7RiL5329DGGhBE1TnZCVjjrEhbPK?cluster=devnet), [`5zt2UfCh…`](https://solscan.io/tx/5zt2UfChKQfpyapN2x5NRT1jibjQpunyU32wGGoaBGAYDT8t2EDY18iZ3ZNgKtYE1xxpxoMgnaKTd6ZaXjh2KDTE?cluster=devnet), [`3mMCTins…`](https://solscan.io/tx/3mMCTins7upi7BvWSFnj4hvEhRmGXuLpmaMtsxDj488NtDyf6BmbMyFqXT9GEZS1cDi1x4dS9fqMgjSXae9xuUd?cluster=devnet) | Real single-tx 2-leg `pm_amm::swap` bundles confirmed on Solana Devnet |
| **5m Pyth Settlement & Claim Proof** | Market [`EYPnpJdq…`](https://solscan.io/account/EYPnpJdqG3gWsWSEVK5Szi8mh6sMM32uPiW2daACvZ8j?cluster=devnet) · Resolve [`4hGktMzX…`](https://solscan.io/tx/4hGktMzXTgNrY6PWGeZAhPLbcRZiQK1WxH9RahNVN4E5rzCN4v34Jay4gQcLPDgcjP4H5Aa2mkafrrhPQyMRg1Lh?cluster=devnet) · Claim [`6UNYEvum…`](https://solscan.io/tx/6UNYEvum6FTbuz2v17nNMbLTRtV674VHHiHB5nAEHy8eVsRrawrttvZ3K63bUwBsb4CXJzZXdSDTNXFAUxaotTH?cluster=devnet) | Live end-to-end Pyth `PriceUpdateV2` (`SOL = $60.9052`) resolution + winning payout claim |
| **Pyth `SOL/USD` On-Chain** | [`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`](https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle |
| **Pyth `BTC/USD` On-Chain** | [`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle |
| **Pyth `ETH/USD` On-Chain** | [`42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`](https://solscan.io/account/42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC?cluster=devnet) | Direct Devnet `PriceUpdateV2` oracle |
| **Ecosystem SOL Band (Dec 19)** | [`GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3`](https://solscan.io/account/GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3?cluster=devnet) | 3-leg exhaustive strip (`L_eff ≈ 168`, live `+8%` Dutch-Book arb) |
| **Ecosystem Basket (Dec 25)** | [`9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn`](https://solscan.io/account/9nNCnQ3iaQ2E6hxoMwbGsv3wnbnmzkHHJLwJbiLxQqZn?cluster=devnet) | 4-leg `SOL/ETH/BTC/HYPE` strip (live `+11%` Dutch-Book arb) |

---

## Quickstart & Commands

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Run unit tests (Pyth binary decoder, accrual-aware quoting, payoff & Dutch-Book arb solver)
npm test

# 3. Start local terminal
npm run dev

# 4. Production build (static SPA ready for Vercel or Cloudflare Pages)
npm run build

# 5. Optional: Seed custom CTR| GroupMarkets, run Pyth oracle keeper, or run Playwright visual QA
#    (seeding requires ~0.25 Devnet SOL in ./devnet-wallet.json)
npm run seed:devnet
npm run keeper:pyth
node scripts/visual-qa.mjs
```

### Deploy in 1 Command
- **Vercel:** `npx vercel --prod` (configured via `vercel.json`)
- **Cloudflare Pages:** `npx wrangler pages deploy dist --project-name contour-pm-amm` (SPA redirects configured via `public/_redirects`)
- **Custom RPC (OrbitFlare / Helius):** Set `VITE_SOLANA_RPC_URL` or paste directly in the top-right **RPC Settings** modal at runtime.

---

## Why Solana?
Packing 2–4 Gaussian-invariant AMM swaps + idempotent SPL Associated Token Account initializations + Compute Budget into **a single sub-second (<400ms), sub-cent atomic transaction** — while decoding live Pyth `PriceUpdateV2` accounts directly from the same chain — makes real-time structured volatility perps accessible to $5–$100 retail tickets for the first time.
