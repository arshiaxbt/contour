---
name: pm-amm
description: Authoritative Solana Devnet integration guide for @pm-amm/sdk@0.2.0 (Paradigm dynamic pm-AMM), atomic multi-leg ix.swap bundling, GroupMarket strips, BetVault v2, and on-chain Devnet Pyth PriceUpdateV2 binary decoding.
---

# pm-AMM & On-Chain Pyth Integration Skill

## Constants (Solana Devnet)
- `PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y")`
- `USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ")` (mUSDC, 6 decimals)
- `FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet"` (POST `{"wallet":"<base58>"}` -> 1,000 mUSDC + devnet SOL, 1/hr/wallet)

## Browser & Node Runtime Gotchas
1. **Node scripts**: `@anchor-lang/core` is CommonJS (`BN` named ESM import fails in raw Node). Always write Node scripts as `.cjs` using `require()`.
2. **Vite browser polyfill**: `src/polyfills.ts` must assign `globalThis.Buffer = Buffer` and be imported FIRST in `src/main.tsx` before dynamically importing `./mount`. Deduplicate `@solana/web3.js`, `@anchor-lang/core`, `@solana/spl-token` in `vite.config.ts`.
3. **Market listing filter**: `client.fetchAllMarkets(443)` filters to current 443-byte Market layout.
4. **Name limits**: Market / Group / Vault names `1..64` bytes; Group leg names `1..32` bytes. Durations `>= 300s`; vault commit windows `>= 60s`.

## Exact Accrual-Aware Pricing & Quoting
Stored reserves date from `lastAccrualTs`. Every swap accrues liquidity decay first:
- `lEff = lZero * Math.sqrt(Math.max(endTs - now, 1))`
- `lLast = lZero * Math.sqrt(Math.max(endTs - lastAccrualTs, 1))`
- `x = reserveYes * (lEff / lLast)`, `y = reserveNo * (lEff / lLast)`
- `price = capitalPhi((y - x) / lEff)`
- Swap fee is **200 bps (2%)** on the USDC leg (off input on `usdcToYes`/`usdcToNo`, off curve output on `yesToUsdc`/`noToUsdc`; `yesToNo`/`noToYes` is 0%).
- Always use `quoteSwap` + `minOutput(quote, slippageBps)` from `src/lib/pm-amm-helpers.ts` to avoid `SlippageExceeded (6007)`.

## Atomic Multi-Leg Swaps (`client.ix.swap`)
- `client.ix.swap({ signer, market, direction, amountIn, minOutput, creatorAuthority, collateralMint })` takes RAW 6-dp `BN` amounts and accepts `collateralMint: market.collateralMint` (the program is collateral-agnostic across any 6-dp SPL mint).
- **Measured Devnet BPF Compute Units**: Each `pm_amm::swap` consumes ~`678k CU`. Up to **2** swaps (`~1.36M CU`) fit inside Solana's `1.4M CU` per-tx budget when ATAs exist. If missing ATAs + swaps exceed `1.39M CU`, place ATA creation in a lightweight setup tx (`400k CU`) and batch-sign with `signAllTransactions`.
- **Required ATAs**: BOTH user YES & NO ATAs, user collateral ATA, `PROTOCOL_DAO` (`4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph`, `allowOwnerOffCurve=true`) collateral ATA, and `market.authority` collateral ATA must exist before `ix.swap`.
- Legacy transaction ceiling is 1,232 bytes; catch `Transaction.serialize()` overflow exceptions (`Transaction too large`) and keep every packet `<= 1200` bytes.

## Key Primitives Used in CONTOUR
- **GroupMarket Strips**: `client.flows.createGroup({ name, legNames, durationSecs, budgetPerLegUsdc })`, `client.flows.resolveGroup({ group, legMarkets, winningLeg })`, `client.flows.findClaimableLegs(legMarkets, owner)`, `client.flows.claimAllGroupWinnings({ legMarkets })`.
- **BetVault v2**: `client.send.createBetVault({ name, commitDurationSecs, marketDurationSecs, minTotal, lpBps })`, `betCommit`, `launchBetVault`, `resolveBetVault`, `settleBetVault`, `claimBet`, `refundBet`.
- **LP Operations**: `client.send.depositLiquidity(market, amountUsdc)`, `withdrawLiquidity(market, sharesToBurn)`, `claimLpResiduals(market)`.
- **Math (`@pm-amm/sdk/math`)**: `i80f48ToNumber`, `phi`, `capitalPhi`, `phiInv`, `priceFromReserves`, `poolValue`, `expectedDailyLvr`, `simulateLpDeposit`, `lpPositionPnl`, `sumProbabilities`, `groupDriftPct`.

## On-Chain Solana Devnet Pyth `PriceUpdateV2` Parsing
Fetch via `connection.getMultipleAccountsInfo`:
- `SOL/USD`: `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`
- `BTC/USD`: `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`
- `ETH/USD`: `42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`
134-byte account, little-endian at byte offset `73`:
- `price: i64` (`offset 73`), `conf: u64` (`offset 81`), `exponent: i32` (`offset 89`), `publishTime: i64` (`offset 93`).
- `usdPrice = Number(price) * 10 ** exponent`.
