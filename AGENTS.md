# CONTOUR — Workspace Rules & Wise Neo-Consumer Design System

`CONTOUR` (v6) is a beginner-friendly, zero-liquidation crypto price prediction and outcome sculpting application on Solana powered by Paradigm's dynamic `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), Dual OrbitFlare + Helius Developer hedged RPC routing, and direct on-chain Solana Devnet Pyth Push `PriceUpdateV2` oracles.

Authoritative design system spec: [`DESIGN.md`](DESIGN.md) (`@google/design.md lint` `0` errors / `0` warnings).

## 1. Solana Devnet Constants (Authoritative)
- **pm-AMM Program ID**: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
- **Protocol DAO Fee Recipient**: `4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph`
- **Ecosystem Collateral (`mUSDC`, 6 dp)**: `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`
- **CONTOUR Collateral (`cUSDC`, 6 dp)**: `Dcxozy5tAVd1assBCfunBdQba9HaxYLVy1oxBasfpFp7`
- **On-Chain Devnet Pyth Push `PriceUpdateV2` Accounts** (do NOT call `hermes.pyth.network` HTTP — returns 401):
  - `SOL/USD`: `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`
  - `BTC/USD`: `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`
  - `ETH/USD`: `42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`

## 2. SDK, Dual-RPC Transport, BPF Compute Unit & On-Chain Safety Rules
- Consult `.agents/skills/pm-amm/SKILL.md`, `.agents/skills/solana-dev/SKILL.md`, `.agents/skills/helius/SKILL.md`, and `.agents/skills/orbitflare/SKILL.md` before changing RPC or transaction logic.
- **Units**: `client.send.*` takes HUMAN collateral (`50`), EXCEPT `send.swap` and `send.redeemPair` which take RAW 6-dp micro-units (`5_000_000`). All `client.ix.*` builders take RAW 6-dp micro-units.
- **BPF Compute Unit Ceiling & Dynamic Priority Fees**: Each `pm_amm::swap` consumes ~`678k CU` (fixed-point Gaussian math). At most **2** swaps (`~1.36M CU`) fit inside Solana's `1.4M CU` limit when ATAs already exist; separate missing ATA creations into a setup tx whenever combined CU exceeds `1.39M CU`, attach dynamic `ComputeBudgetProgram.setComputeUnitPrice` (`[1_000, 250_000]` µL/CU via `estimatePriorityFeeMicroLamports`), and keep every legacy packet `<= 1,200` bytes.
- **ATAs & Multi-Collateral**: Always pass `collateralMint: market.collateralMint` into `client.ix.swap`. Both YES and NO user ATAs, plus `PROTOCOL_DAO` and `market.authority` collateral ATAs, must exist before swapping.
- **Quoting & Quantitative Optimizers**: Always quote with accrual-aware `quoteSwap()` (`L_eff = L_0 * sqrt(max(endTs - now, 1))`, 2% USDC-leg fee) in `src/lib/pm-amm-helpers.ts`, and use `solveEqualPayoutWeights`, `solveKellyEdgeWeights`, and `analyzeStripPythAlpha` in `src/lib/payoff-solver.ts` for wing payout equalization and Pyth Kelly EV sizing.
- **Secrets & RPC Hygiene**: Never commit `.env.local`, `devnet-wallet.json`, or any authority keypair / raw API key to Git; scrub all URLs and error strings through `redactRpcSecrets()` in `src/lib/rpc-router.ts`.

## 3. Wise Neo-Consumer Design System, Minimal Copy & Purposeful Motion Rules
Follow [`DESIGN.md`](DESIGN.md) and all installed skills under `.agents/skills/` (`a11y-debugging`, `better-ui`, `design-md`, `emil-design-eng`, `enhance-prompt`, `extract-design-md`, `frontend-design`, `gemini-frontend-design`, `helius`, `helius-dflow`, `helius-phantom`, `impeccable`, `modern-web-guidance`, `orbitflare`, `pm-amm`, `restraint`, `safe-solana-builder`, `solana-dev`, `superpowers-verification`, `svm`, `vercel-composition-patterns`, `vercel-react-best-practices`, `web-design-guidelines`):
- **Beginner-First Progressive Disclosure (Zero Cockpit Clutter, Minimal Words)**:
  - Clean `72px` header with plain-English pill navigation (`Pick`, `Deals`, `1v1`, `Safety`, `My Picks`), subtle `Pro` switch (`role="switch"`), `⌘K` search, and unified Balance/Wallet pill.
  - Default `Pick` view asks one clear human question (*"Where will Solana land this Friday?"*), offers 1-line starter pills (`Big move · 2.18x`, `Stays calm · 1.85x`, `Goes up · 1.96x`, `Drops · 2.12x`), four minimal 3-element tappable Price-Zone Cards, the interactive **`LiveWinMapMotion`** graphic, and the focused Wise *"You put in -> You get back"* conversion calculator ticket (`Lock in $25`).
  - Optional `Pro` mode smoothly expands the interactive Payoff Curve / 2D Heatmap, `Equalize` + `Best Edge` optimizers, live Pyth candle strip, and Solana CU X-Ray without intimidating first-time users.
- **Wise Neo-Consumer Light & Forest-Obsidian Dark Palettes (`Light · Dark · System`, WCAG 2.1 AA `>= 4.5:1` Verified)**:
  - Light (`[data-theme="light"]`): Sage Mist canvas `#E8EBE6`, whisper sage well `#F3F5F1`, crisp white card `#FFFFFF`, hairlines `#D5D8D2` / `#B9BDB5`, Deep Forest `#163300` headlines & active rings, primary carbon ink `#0E0F0C`, secondary ink `#454745` (`>= 7.4:1`), tertiary ink `#555953` (`>= 5.6:1`).
  - Dark (`[data-theme="dark"]`): Forest-Obsidian canvas `#0F1410`, elevated forest card `#161D17` (`#2A372C` hairline), inset well `#1E2720`, selected zone wash `#1C3118` (`#9FE870` ring), primary ink `#F2F5F0` / `#EAF4E4` (`>= 10.8:1`), supporting ink `#B8C5BA` / `#A3B2A5` (`>= 5.5:1`).
  - Vivid Wise Lime `#9FE870` (`#163300` dark forest text = `10.0:1` AAA in both Light & Dark) for primary CTA & active stake/win zones.
- **Typography & Micro-Copy Restraint**:
  - `Inter Tight` (`700`–`900`, `tabular-nums`) for wordmark, display headlines, zone ranges, and big payout numerals; `Inter` (`500`–`600`, `tabular-nums`, `>= 14px`) for labels and controls. Zero monospace in consumer views; zero paragraphs where 2–4 words or a visual meter work.
- **Purposeful 120Hz Motion & Accessibility (`emil-design-eng`, `modern-web-guidance`, `a11y-debugging`)**:
  - Compositor-only `transform`/`opacity` animations (`--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`), `:active` `scale(0.97)` tactile press, sliding `motion/react` pill indicators, `<NumberFlow>` rolling payout figures, `LiveWinMapMotion` and `SafetyReplayMotion` interactive canvas/SVG motion graphics with accessible `Pause` toggles (WCAG 2.2.2) and `prefers-reduced-motion` static fallbacks, strict `h1 -> h2 -> h3` outline, cyclic modal focus traps, and `100/100` Lighthouse Accessibility.
- **Verification**: Run `npm test && npm run build` + `npx -y @google/design.md lint DESIGN.md` (`0` errors, `0` warnings) + `QA_STRICT=1 node scripts/visual-qa.mjs` + Lighthouse `100/100` Desktop & Mobile Accessibility and visually inspect rendered PNGs via `read_file`.
