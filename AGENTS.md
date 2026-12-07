# CONTOUR — Workspace Rules & Studio Design System

`CONTOUR` (v5) is a structured non-linear perpetuals, volatility payoff sculpting, and statistical oracle-alpha workbench on Solana powered by Paradigm's dynamic `pm-AMM` (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), Dual OrbitFlare + Helius Developer hedged RPC routing, and direct on-chain Solana Devnet Pyth Push `PriceUpdateV2` oracles.

Authoritative design system & Stitch prompt specs: [`DESIGN.md`](DESIGN.md) (`@google/design.md lint` `0` errors / `0` warnings) and [`docs/ENHANCED_PROMPT.md`](docs/ENHANCED_PROMPT.md) (`stitch-skills` `extract-design-md` + `enhance-prompt`).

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

## 3. Studio Financial Workbench Design Rules (Anti-Slop, Lighthouse `100/100` Accessibility, WCAG 2.1 AA & 120Hz Craft)
Follow [`DESIGN.md`](DESIGN.md) and all **23** installed skills under `.agents/skills/`: `a11y-debugging`, `better-ui`, `design-md`, `emil-design-eng`, `enhance-prompt`, `extract-design-md`, `frontend-design`, `gemini-frontend-design`, `helius`, `helius-dflow`, `helius-phantom`, `impeccable`, `modern-web-guidance`, `orbitflare`, `pm-amm`, `restraint`, `safe-solana-builder`, `solana-dev`, `superpowers-verification`, `svm`, `vercel-composition-patterns`, `vercel-react-best-practices`, and `web-design-guidelines`:
- **Locked `100dvh` Resizable Split-Pane Workbench (NO Card Soup)**: Full-bleed edge-to-edge desktop workbench (`react-resizable-panels` v4 `Group`/`Panel`/`Separator`) divided by `1px solid #1D222D` structural hairlines (`44px` top telemetry bar with reversible `Pro` / `Express` switch, headless Wallet Standard modal & Dual-RPC telemetry popover, 2D-resizable TradingView `lightweight-charts` v5 canvas with custom `ISeriesPrimitive` overlays, Direct-Manipulation Payoff Sculptor v5 with `Equalize` + `Kelly EV` optimizers, Pyth Log-Normal PDF bell & 2D `Price × Time` heatmap, pixel-preserved `368px` right order dock, bottom docked blotter with `Positions` + Live `pm-AMM` Tape, Cross-Asset IV & Pyth Alpha `Arbitrage` Desk, 300-bar `5x/10x/20x` `Wick Backtest`, `Duels`, and `Liquidity & LVR`, plus `vaul` mobile order drawer).
- **Baseline Web Platform (`GoogleChrome/modern-web-guidance`) & Lighthouse `100/100` Accessibility (`a11y-debugging`)**:
  - Inner `@container` inline-size split-pane wrappers (`.pane-container` / `.pane-container-fill` inside `<Panel>`s, never `container-type` directly on `[data-panel]`), perceptual `color-mix(in oklab, ...)`, `text-wrap: balance` / `pretty`, `@starting-style` top-layer floating surface transitions, `scrollbar-gutter: stable`, `@media (forced-colors: active)` high-contrast fallbacks, and reduced-motion-guarded `document.startViewTransition` (`flushSync`).
  - Strict `h1 -> h2 -> h3` document outline (`0` skipped heading levels), `.skip-link` (`#main-workbench`), centralized `.sr-only` `role="status" aria-live="polite"` announcer, WAI-ARIA roving `role="tablist"` / `role="tab"` / `role="tabpanel"` keyboard navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End`, non-color `2px` active underline, mounted-only `aria-controls`), and cyclic `Tab`/`Shift+Tab` modal focus traps with synchronous `Escape` dismissal and deterministic focus restoration.
- **Restrained Institutional Palette (WCAG 2.1 AA `>= 4.5:1` Verified)**:
  - Canvas `#0B0D11`, elevated pane `#0F1218`, floating surface `#12161F`, interactive control `#161A23`, rule `#1D222D`.
  - Text `#F3F5F8` primary, `#8E96A4` secondary (`6.5:1`), `#7A8394` tertiary (`4.91:1–5.09:1` AA pass on `#0B0D11`/`#0F1218`). Reserve `#5C6472` strictly for `disabled` controls and decorative non-text rules.
  - Balanced financial accents: Profit/Long Jade `#2BD47D` (dark `#08120C` text on fills), Loss/Short Crimson `#F0445A` (`#FF5C70` on tinted badges), Interactive/Oracle Cobalt `#4C8DFF` (dark `#070D19` text on filled buttons = `6.07:1` AA pass), Arbitrage Gold `#EAB308` (`#141004` text on fills).
- **Motion, Number Formatting & Human Copy**:
  - `motion-still-data`: Charts, `<NumberFlow>` counters, and table rows render immediately at their values on mount and live ticks (`<= 0.026` cold-load CLS); `0ms` animation on keyboard/high-frequency trading controls (`⌘K`, presets `1–5`), explicit CSS transition properties (never `transition-all`), zero render-blocking `DM Sans`.
  - `number-formatting`: Never emit `-0.00`, `NaN`, `Infinity`, or scientific notation; enforce `font-variant-numeric: tabular-nums` on every numeric field via `.font-num`.
  - `Inter` (`cv11`, `ss01`) in **sentence case** for all prose, labels, buttons, and tabs; `JetBrains Mono` strictly for numeric values, prices, probabilities, countdowns, and addresses.
- **BANNED AI-Slop Tells**:
  - No acid-neon `#00E599`, purple/pink gradients, tracked-out ALL-CAPS eyebrows, decorative icons next to section headers, middle-dot metadata (`A · B · C`), meta-hackathon essays inside the UI, or raw HTML `<input type="range">` sliders.
- **Verification**: Run `npm test && npm run build` (`29/29` tests across 8 suites, `0` TS/chunk errors) + `npx -y @google/design.md lint DESIGN.md` (`0` errors, `0` warnings) + `QA_STRICT=1 node scripts/visual-qa.mjs` (`16/16` features, `17/17` WCAG 2.1 AA surfaces, Core Web Vitals, `/contour/` subpath, Chrome DevTools MCP Lighthouse `100/100` Desktop & Mobile Accessibility) and visually inspect rendered PNGs via `read_file`.
