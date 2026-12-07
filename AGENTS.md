# CONTOUR — Workspace Agent Rules & Architecture Guardrails

`CONTOUR` is a structured non-linear perpetuals & volatility payoff terminal on Solana powered by the Paradigm `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) and direct on-chain Solana Devnet Pyth Push `PriceUpdateV2` oracles.

## 1. Solana Devnet Constants (Authoritative)
- **pm-AMM Program ID**: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
- **Devnet Collateral (mUSDC, 6 decimals)**: `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`
- **pm-AMM Devnet Faucet**: `POST https://pm-amm-devnet.vercel.app/api/faucet` (`{"wallet":"<base58>"}`)
- **On-Chain Devnet Pyth Push `PriceUpdateV2` Accounts** (do NOT use `hermes.pyth.network` HTTP API — it requires a token and returns 401):
  - `SOL/USD`: `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`
  - `BTC/USD`: `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`
  - `ETH/USD`: `42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`

## 2. SDK & On-Chain Safety Guardrails
- Always load the `pm-amm` skill (`.agents/skills/pm-amm/SKILL.md`) before touching Solana or SDK transaction logic.
- **Units**: `client.send.*` takes HUMAN USDC (`50`), EXCEPT `send.swap` and `send.redeemPair` which take RAW 6-dp micro-units (`5_000_000`). All `client.ix.*` builders take RAW 6-dp micro-units.
- **Quoting**: Always compute quotes with accrual-aware `quoteSwap()` (`L_eff = L_0 * sqrt(max(endTs - now, 1))`, 2% fee on USDC leg) from `src/lib/pm-amm-helpers.ts`. Never pass raw `estimateSwapOutput` as `minOutput`.
- **ATAs**: `ix.swap` requires BOTH YES and NO user ATAs to exist for every swap direction (else `AccountNotInitialized 3012`). Check ATAs in one batched `getMultipleAccountsInfo` call and prepend `createAssociatedTokenAccountIdempotentInstruction` for missing ones.
- **Legacy Packet Budget**: Keep every serialized Solana transaction `<= 1200` bytes; chunk multi-leg bundles exceeding `1200` bytes and batch-sign with `signAllTransactions`.
- **RPC Rate-Limit Hygiene**: Batch market reads (`fetchMarkets`), batch Pyth account reads (`getMultipleAccountsInfo`), poll `>= 20s`, pause polling when `document.hidden`, and never loop on Devnet faucets.
- **Secrets**: Never commit `devnet-wallet.json` or any secret key files to Git.

## 3. Strict Anti-Slop Institutional UI Rules
- **Palette**: Deep matte carbon `#08090C` canvas, `#0E1116` panel surfaces, `#141820` elevated hover states, crisp `1px solid #1C212B` hairline borders.
- **Semantic Accents ONLY**:
  - Electric Emerald `#00E599` (positive PnL, profit zones, YES, confirmed txs)
  - Signal Coral `#FF4D6A` (loss zones, liquidation cliffs, NO, risk alerts)
  - Amber Gold `#F5A623` (coherence arbitrage drift, time-decay `L_eff` telemetry)
  - Ice Cyan `#38BDF8` (Pyth on-chain oracle reads, active price cursor)
- **BANNED**: Purple/indigo/pink AI SaaS gradients, glowing neon drop-shadows, oversized rounded cards with wasted whitespace, emoji-as-UI-icons (use crisp `lucide-react` 14px–16px icons), and fake hardcoded metrics (`$4.2B TVL`, fake volume). Every displayed metric must come from live on-chain Solana state or exact math.
- **Typography**: `Space Grotesk` for tight uppercase/geometric headings; `JetBrains Mono` with `font-variant-numeric: tabular-nums` on every price, probability, payout, countdown, LVR value, and Solscan hash.
- **Layout Density**: Primary trading terminal (telemetry bar + live price/strip chart + interactive payoff contour + 1-tap atomic execution ticket) must fit cleanly above the fold on `1440x900` with clear visual hierarchy.
