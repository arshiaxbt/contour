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

## 3. Studio Financial Workbench Design Rules (Anti-Slop, WCAG 2.1 AA & 120Hz Craft)
Follow all 12 installed skills under `.agents/skills/`: `frontend-design`, `web-design-guidelines`, `vercel-react-best-practices`, `vercel-composition-patterns`, `emil-design-eng`, `better-ui`, `restraint`, `impeccable`, `solana-dev`, `safe-solana-builder`, `pm-amm`, and `superpowers-verification`:
- **Split-Pane Workbench (NO Card Soup)**: Use a full-bleed edge-to-edge trading workbench divided by `1px solid #1D222D` structural hairlines (`44px` top bar, TradingView `lightweight-charts` v5 canvas with custom `ISeriesPrimitive` overlays, interactive `O(1)` 0-re-render Payoff Sculptor & 2D `Price × Time` heatmap, fixed `360px` right order dock + mobile sticky bottom drawer, bottom docked blotter). Avoid nested card-inside-card layouts and excess outer padding.
- **Restrained Institutional Palette (WCAG 2.1 AA `>= 4.5:1` Verified)**:
  - Canvas `#0B0D11`, elevated pane `#0F1218`, interactive surface `#161A23`, rule `#1D222D`.
  - Text `#F3F5F8` primary, `#8E96A4` secondary (`6.5:1`), `#7A8394` tertiary (`4.91:1–5.09:1` AA pass for all readable headers/metadata). Reserve `#5C6472` strictly for `disabled` controls and decorative non-text rules.
  - Balanced financial accents: Profit/Long Jade `#2BD47D` (dark `#08120C` text on fills), Loss/Short Crimson `#F0445A` (`#FF5C70` on tinted badges), Interactive/Oracle Cobalt `#4C8DFF` (dark `#070D19` text on filled buttons = `6.07:1` AA pass), Arbitrage Gold `#EAB308` (`#141004` text on fills).
- **Motion, Number Formatting & Human Copy**:
  - `motion-still-data`: Charts, counters, and table rows render immediately at their values and never replay entry animations on live ticks; `0ms` animation on keyboard/high-frequency trading controls (`⌘K`, presets `1–5`).
  - `number-formatting`: Never emit `-0.00`, `NaN`, `Infinity`, or scientific notation; enforce `font-variant-numeric: tabular-nums` on every numeric field via `.font-num`.
  - `Inter` (`cv11`, `ss01`) in **sentence case** for all prose, labels, buttons, and tabs; `JetBrains Mono` strictly for numeric values, prices, probabilities, countdowns, and addresses.
- **BANNED AI-Slop Tells**:
  - No acid-neon `#00E599`, purple/pink gradients, tracked-out ALL-CAPS eyebrows, decorative icons next to section headers, middle-dot metadata (`A · B · C`), meta-hackathon essays inside the UI, or raw HTML `<input type="range">` sliders.
- **Verification**: Run `npm test && npm run build` + `QA_STRICT=1 node scripts/visual-qa.mjs` (Core Web Vitals + WCAG AA + 11-view Playwright screenshots) and visually inspect rendered PNGs via `read_file`.
