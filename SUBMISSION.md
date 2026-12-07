# Hackathon Submission Kit — `CONTOUR`

Copy-paste ready fields for [`https://hackathons.solana.com/hackathons/perps-and-prediction-markets`](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).

---

## 1. Project Name & Tagline
- **Repository:** `https://github.com/arshiaxbt/contour`
- **Project Name:** `CONTOUR`
- **Tagline (1-liner):** Structured non-linear perps, volatility straddles, and multi-outcome Dutch-Book arbitrage settled via on-chain Pyth oracles on Solana `pm-AMM` — with `$0.00` wick-liquidation risk.
- **Tracks / Bounties Targeted:**
  - Solana Foundation Main Track (Perps & Prediction Markets)
  - PREDICT Spark Bounty (*Best use of the `pm-AMM`*)

---

## 2. Project Description (Copy-Paste Ready)

### The Problem
Perp traders on Solana can only express 1D linear direction (`Long` / `Short`) and routinely get wick-liquidated on both sides during volatile macro catalysts. Meanwhile, on-chain options chains suffer from fragmented order-book liquidity, and standard CPMM prediction markets bleed LPs dry via Loss-Versus-Rebalancing (LVR) near expiry.

### What CONTOUR Builds
**CONTOUR** is an institutional non-linear perpetuals & structured payoff terminal built natively on Solana's Paradigm **`pm-AMM`** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`):

1. **Structured Non-Linear Payoffs in One Atomic Solana Transaction:** Instead of trading isolated YES/NO binary cards, CONTOUR composes exhaustive `GroupMarket` price bands (`SOL Price Band Dec 19`) and deep-liquidity multi-strike ladders (`BTC` & `ETH` 4-strike strips with up to `5,293 mUSDC` `L_eff`) into 1-click **Breakout Straddles**, **Range Condors**, **Zero-Liq Bull Turbos**, **Tail Crash Shields**, and an interactive **Custom Sculpt** curve builder. Every preset packs `ComputeBudget` + idempotent `YES/NO` ATAs + `N × client.ix.swap` into a single atomic transaction checked against Solana's 1,232-byte packet budget.
2. **Live Multi-Outcome Dutch-Book Coherence Arbitrage:** Because each leg in a `pm-AMM` `GroupMarket` evolves on an independent Gaussian curve, directional flow pushes $\sum P_i \neq 100\%$. CONTOUR continuously scans all loaded strips and computes exact **net-of-2%-fee** risk-free arbitrage bundles (`Buy All N YES` when $\sum P_i < 1$, or `Buy All N NO` guaranteeing $(N-1)\cdot Q$ payout when $\sum P_i > 1$) — surfacing live `+8.2%` (`SOL Band Dec 19`, $\sum P = 118.9\%$) and `+11.7%` (`Crypto Outperformance Dec 25`, $\sum P = 136.8\%$) risk-free arbitrages on Devnet today.
3. **Direct On-Chain Solana Devnet Pyth `PriceUpdateV2` Oracles:** Public Pyth Hermes HTTP endpoints now gate behind tokens (401). CONTOUR decodes live 134-byte on-chain Devnet Pyth Push `PriceUpdateV2` accounts (`7UVimffx…` SOL, `4cSM2e6r…` BTC, `42amVS4K…` ETH) directly in one batched `getMultipleAccountsInfo` RPC call, powering live strike overlays, Gaussian fair-value edge pricing, and automated keeper settlement (`scripts/pyth-keeper.cjs`).
4. **Full `pm-AMM` Ecosystem Coverage:** Integrates `GroupMarket` strips, BPF-CU-aware atomic `ix.swap` bundling (`<= 1.39M CU`, `<= 1,200B`), `BetVault v2` (peer-to-peer crowd-bootstrapped duels with shareable links), passive `depositLiquidity` + `claimLpResiduals` (`dC_t` continuous yield claim) + a live **Uniform-LVR vs. CPMM Quant Lab** (`@pm-amm/sdk/math`), TradingView `lightweight-charts` v5 candlesticks with Pyth & strike overlays, accrual-aware `quoteSwap` (preventing `SlippageExceeded 6007`), and dual **Pre-Funded Devnet Account + Solflare/Phantom** signing with an **Anchor RPC Preflight Simulator** fallback.

### Why `pm-AMM` Over CPMM / LMSR / CLOB?
Continuous multi-strike structured perps require passive liquidity that survives until settlement. On a constant-product AMM (`x · y = k`), LVR explodes as $1/\sqrt{T - t}$ near expiry; on a CLOB, market makers won't quote 4+ thin strikes on short expiries. `pm-AMM`'s Gaussian invariant with dynamic liquidity decay $L_{\text{eff}}(t) = L_0\sqrt{T-t}$ holds LP LVR strictly uniform from launch to expiry, enabling deep passive multi-leg convexity strips (`L_eff` up to `5,293 mUSDC`) with deterministic accrual-aware pricing.

### Why Solana?
Atomic multi-leg composability: executing 2–4 Gaussian AMM swaps + ATA initialization in **<400ms for fractions of a cent** in one atomic transaction — while reading Pyth `PriceUpdateV2` oracle state from the exact same chain — unlocks $5–$100 structured volatility strategies that are economically impossible on Ethereum or fragmented L2 rollups.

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
- **Live `BetVault v2` Duels:** [`2Fw4SKhj…`](https://solscan.io/account/2Fw4SKhjwkhRe7VskpbNbN4swL9C56ZsMMYdrcLx2Pdk?cluster=devnet) (SOL) · [`2mxFi5QX…`](https://solscan.io/account/2mxFi5QXVuz9ptqmWnPXGYovFW5eGsRH5JCgsnCMVoaK?cluster=devnet) (BTC)
- **Pre-Funded Judge Demo Player Wallet:** `HqaBodJpCgBEAUAZngpsZiBHfa3q5ZfXfL5HypdHmMfR` (`24,980 cUSDC + 0.30 SOL`, 24 YES/NO ATAs pre-initialized, 2 live open SOL Straddle positions on page load!)

---

## 4. 2-Minute Demo Video Script (Shot-by-Shot)

- **0:00 – 0:20 | The Hook (Above-the-Fold Terminal):** Open live `CONTOUR` URL on `1440x900`. Point to the live on-chain Solana Devnet Pyth prices (`SOL`, `BTC`, `ETH`) in the top bar and the live `SOL Price Band Dec 19` strip chart overlaid with real `pm-AMM` probabilities. Explain in 1 sentence: *"Linear perps liquidate you on wicks; CONTOUR packs multi-leg `pm-AMM` swaps into 1 atomic Solana tx for zero-liquidation volatility perps."*
- **0:20 – 0:55 | Interactive Non-Linear Payoffs vs 10x Perp Liquidation:** Click `[1] Breakout Straddle`, `[2] Range Condor`, `[3] Zero-Liq Bull Turbo`, and drag a slider in `[5] Custom Sculpt`. Point out the dashed red `10x PERP LIQ` cliff on the payoff curve vs CONTOUR's emerald profit zones and `$0.00` wick-liquidation risk. Switch to `BTC LADDER` ($38k/$42k/$50.5k/$56k with `L_eff` up to `5,293 mUSDC`) and show the atomic instruction preview (`2 legs · 1 ATOMIC TX`).
- **0:55 – 1:25 | Live Multi-Outcome Dutch-Book Coherence Arbitrage:** Click the glowing Amber **`ΣP 118.9% (+18.9% ARB)`** badge (or `Coherence Arb Scanner` tab). Show CONTOUR automatically detecting **real live risk-free Dutch-Book arbitrages (`+8.2%` on `SOL Band Dec 19` and `+11.7%` on `Crypto Outperformance Dec 25`)** net of the 2% USDC swap fee! Click Execute / Preflight Simulate and show the verified packet size (`<=1,200B`) and Solscan receipt / live position tracker.
- **1:25 – 1:50 | `BetVault v2` Duels + `pm-AMM` Uniform-LVR Quant Lab:** Click **`1v1 Duel Bet Vaults (v2)`** to show live crowd YES/NO pots on Devnet and 1-click shareable duel links. Click **`pm-AMM Quant Lab & LP`** to show the live `L_eff = L_0 * sqrt(T - t)` vs. Uniswap CPMM terminal LVR blow-up chart and live `simulateLpDeposit` metrics.
- **1:50 – 2:00 | Close:** Show `Positions & Pyth Proofs` with clickable Solscan Devnet oracle and settled market links. *"CONTOUR: liquidation-free structured perps and multi-leg coherence arbitrage on Solana `pm-AMM`."*
