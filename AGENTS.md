# CONTOUR — Workspace Rules & Studio Design System

`CONTOUR` is a structured non-linear perpetuals and volatility payoff workbench on Solana powered by Paradigm's dynamic `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) and direct on-chain Solana Devnet Pyth Push `PriceUpdateV2` oracles.

## 1. Solana Devnet Constants (Authoritative)
- **pm-AMM Program ID**: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
- **Protocol DAO Fee Recipient**: `4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph`
- **Ecosystem Collateral (`mUSDC`, 6 dp)**: `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`
- **CONTOUR Collateral (`cUSDC`, 6 dp)**: `Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`
- **On-Chain Devnet Pyth Push `PriceUpdateV2` Accounts** (do NOT call `hermes.pyth.network` HTTP — returns 401):
  - `SOL/USD`: `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`
  - `BTC/USD`: `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`
  - `ETH/USD`: `42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`

## 2. SDK, BPF Compute Unit & On-Chain Safety Rules
- Consult `.agents/skills/pm-amm/SKILL.md` and `.agents/skills/solana-dev/SKILL.md` before changing transaction logic.
- **Units**: `client.send.*` takes HUMAN collateral (`50`), EXCEPT `send.swap` and `send.redeemPair` which take RAW 6-dp micro-units (`5_000_000`). All `client.ix.*` builders take RAW 6-dp micro-units.
- **BPF Compute Unit Ceiling (Measured Live on Devnet)**: Each `pm_amm::swap` consumes ~`678k CU` (fixed-point Gaussian math). At most **2** swaps (`~1.36M CU`) fit inside Solana's `1.4M CU` limit when ATAs already exist; separate missing ATA creations into a setup tx whenever combined CU exceeds `1.39M CU`, and keep every legacy packet `<= 1,200` bytes.
- **ATAs & Multi-Collateral**: Always pass `collateralMint: market.collateralMint` into `client.ix.swap`. Both YES and NO user ATAs, plus `PROTOCOL_DAO` and `market.authority` collateral ATAs, must exist before swapping.
- **Quoting**: Always quote with accrual-aware `quoteSwap()` (`L_eff = L_0 * sqrt(max(endTs - now, 1))`, 2% USDC-leg fee) in `src/lib/pm-amm-helpers.ts`.
- **Secrets**: Never commit `devnet-wallet.json` or any authority keypair to Git.

## 3. Studio Financial Workbench Design Rules (Anti-Slop)
Follow `.agents/skills/frontend-design/SKILL.md` and `.agents/skills/web-design-guidelines/SKILL.md`:
- **Split-Pane Workbench (NO Card Soup)**: Use a full-bleed edge-to-edge trading workbench divided by `1px solid #1D222D` structural hairlines (`44px` top bar, TradingView `lightweight-charts` primary canvas, interactive cursor-scrubbing Payoff Sculptor, fixed `360px` right order dock, bottom docked blotter). Avoid nested rounded card-inside-card layouts and excess outer padding.
- **Restrained Institutional Palette**:
  - Canvas `#0B0D11`, elevated pane `#0F1218`, interactive surface `#161A23`, rule `#1D222D`.
  - Text `#F3F5F8` primary, `#8E96A4` secondary, `#5C6472` muted.
  - Balanced financial accents: Profit/Long Jade `#2BD47D`, Loss/Short Crimson `#F0445A`, Interactive/Oracle Cobalt `#4C8DFF`, Arbitrage Gold `#EAB308`.
- **Typography & Human Copy**:
  - `Inter` (`cv11`, `ss01`) in **sentence case** for all prose, labels, buttons, and tabs (`"Order size"`, `"Payoff profile"`, `"Positions"`, `"Arbitrage"`, `"Duels"`, `"Liquidity"`).
  - `JetBrains Mono` (`tabular-nums`) **strictly for numeric values, prices, probabilities, countdowns, and addresses** — never for prose labels.
- **BANNED AI-Slop Tells**:
  - No acid-neon `#00E599` or purple/pink gradients.
  - No tracked-out ALL-CAPS eyebrow labels above every panel.
  - No decorative Lucide icons next to section titles and navigation tabs (functional icons only).
  - No middle-dot metadata strings (`A · B · C`) or em-dash headers (`WORD — fragment`).
  - No meta-hackathon copy inside the product UI (no `"Judge Guide"`, no `"Why pm-AMM beats CPMM"` essay walls).
  - No hand-rolled static `<svg viewBox>` candlestick charts (always use TradingView `lightweight-charts`) and no raw HTML `<input type="range">` sliders.
- **Visual Verification**: Always inspect real headless Chromium screenshots (`scripts/visual-qa.mjs`) via `read_file` after UI changes.
