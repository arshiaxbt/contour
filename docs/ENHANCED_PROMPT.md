# CONTOUR v5 — Enhanced Design-Engineering Prompt (`enhance-prompt` + `DESIGN.md`)

An institutional, high-density Solana non-linear perpetuals, volatility payoff sculpting, and statistical Pyth oracle-alpha workbench built on an obsidian `100dvh` resizable split-pane grid with Baseline Modern Web CSS, View Transitions, and `100/100` Lighthouse WCAG 2.1 AA accessibility.

**DESIGN SYSTEM (REQUIRED — sourced from [`DESIGN.md`](../DESIGN.md)):**
- **Platform:** Web, Desktop-first (`1440×900` locked `100dvh` resizable split-pane workbench via `react-resizable-panels` v4) with responsive `< 1024px` (`390×844`) vertical mobile layout and bottom sheet drawer (`vaul`)
- **Theme:** Dark (`color-scheme: dark` on `:root`), quiet obsidian quantitative precision, zero marketing hero banner, zero nested card cages, `1px` architectural hairlines
- **Canvas Background:** Obsidian Canvas (`#0B0D11`) for primary page ground, candlestick plot stage, payoff SVG stage, and blotter data tables
- **Docked Pane Surface:** Elevated Pane (`#0F1218`) for the right `368px` order execution dock, pane sub-headers, and analytical wells
- **Floating Overlay Surface:** Floating Surface (`#12161F`) with top specular inset highlight and ambient drop shadow for modal dialogs, command palette (`⌘K`), wallet modal, and telemetry popover
- **Interactive Control Surface:** Tactile Control (`#161A23`, hover `#1C212D`, active row `#191F2C`) framed by Architectural Hairlines (`#1D222D` structural splitters, `#252C3A` resting control borders, `#353F54` hover borders)
- **Primary Accent & Focus:** Oracle Cobalt (`#4C8DFF`, hover `#6BA1FF`, paired with `#070D19` dark button ink at `6.07:1` contrast) for Pyth `PriceUpdateV2` fair-value overlays, `T+0` early-exit mark-to-market curves, `:focus-visible` rings, and active splitter drag states
- **Profit & Execution Accent:** Convexity Jade (`#2BD47D`, paired with `#08120C` dark button ink at `10.1:1` contrast; `#0F241B` badge tint) for terminal profit zones, `$0.00` wick-liquidation badges, primary trade execution buttons, and live WebSocket stream dots
- **Loss & Liquidation Accent:** Liquidation Crimson (`#F0445A` curve stroke; `#FF5C70` text on `#281319` badge tint at `5.84:1` contrast) for bounded stake loss floors, `No` polarity pills, and `5x/10x/20x` linear perpetual liquidation wipeout markers
- **Arbitrage Accent:** Coherence Arbitrage Gold (`#EAB308`, paired with `#141004` dark button ink at `10.4:1` contrast; `#27200B` badge tint) for risk-free Dutch-Book coherence alerts and arbitrage execution CTAs
- **Text Hierarchy:** Porcelain Primary Ink (`#F3F5F8`, `17.8:1`) for headings and key metrics; Alabaster Data Ink (`#D6DBE5`, `13.4:1`) for dense table cells; Slate Secondary Ink (`#8E96A4`, `6.50:1`) for labels and tinted-surface subtitles; Steel Tertiary Ink (`#7A8394`, `>= 4.56:1` on solid dark surfaces) for compact table column headers and slot metadata; Muted Disabled Token (`#5C6472`) strictly for disabled controls and decorative ticks
- **Typography:** `Inter` (`cv11`, `ss01`) in strict **sentence case** (`text-wrap: balance` on `h1`–`h3`, `text-wrap: pretty` on `<p>` and `<li>`) paired with `JetBrains Mono` (`.font-num`, `font-variant-numeric: tabular-nums`) exclusively for prices, probabilities, dollar payoffs, Greeks, latencies, slots, and base58 addresses
- **Shape & Corner Language:** Squared-off (`0px`) workspace panes and `1px` hairlines; slightly softened (`3px`) inline data badges; compact (`5px`–`6px`) control pills, tabs, inputs, and execution CTAs; gently rounded (`8px`–`10px`) top-layer modal dialogs and mobile bottom drawer
- **Motion & View Transitions:** `motion-still-data` (`0ms` initial mount, keyboard hotkeys `1–5`, slider drag, and live Pyth ticks; `0.0247` CLS); `110ms–150ms` `cubic-bezier(0.23, 1, 0.32, 1)` on explicit CSS properties (`background-color`, `border-color`, `color`, `opacity`, `transform`); `@starting-style` top-layer entry transitions; `document.startViewTransition` on `Pro` <-> `Express` mode and Blotter tab switches; full `@media (prefers-reduced-motion: reduce)` collapse

---

**Page Structure:**

1. **Skip Link & `44px` Top Telemetry Header (`<header>`):**
   - Visually hidden-until-focused `"Skip to main workbench"` anchor targeting `<main id="main-workbench">`.
   - Single page `<h1>` brand wordmark (`Contour`) with stronger typographic weight than navigation controls, followed by a connected reversible `Pro` / `Express` segmented switch (`data-testid="toggle-express-mode"`).
   - Single-line horizontal `<nav aria-label="Markets">` strip switcher (`SOL Dec 16`, `BTC Dec 16`, `ETH Dec 16`, `SOL Band`, `BTC Ladder`, `ETH Ladder`, `Majors`, `+ New strip`) with active bottom indicator bar.
   - Right-aligned live Pyth `PriceUpdateV2` spot ticker, `⌘K` command palette trigger, unified Wallet & Collateral trigger (`24,980 cUSDC` / `1,000 mUSDC`, opening `HeadlessWalletModal`), and Dual-RPC Network Telemetry trigger (`OrbitFlare 14ms` / `Helius`, opening `NetworkTelemetryPopover`).

2. **Upper Left Stage — 2D-Resizable Price, Strike Band & Volatility Cone Canvas (`LivePriceStripChart`):**
   - Wrapped in a size-aware `@container` (`container-type: inline-size`) inside the upper-left resizable `<Panel>`.
   - Section `<h2>` strip title, live expiry countdown leaf component, implied volatility readout, timeframe selector (`1m`, `5m`, `15m`, `1h`), and TradingView `lightweight-charts` v5 candlestick canvas (`rightOffset: 5` below `520px`, `12` on desktop) with custom `ISeriesPrimitive` strike bands and log-normal volatility cone.
   - Right-hand interactive Outcome Band sculpting ladder showing implied probability `%`, effective liquidity depth, Pyth fair-value edge, and 1-click depth-impact size buttons that auto-compact cleanly when vertical splitter height shrinks below `232px`.

3. **Lower Left Stage — `331px` Direct-Manipulation Payoff Sculptor (`PayoffContourCanvas`):**
   - Wrapped in an inline-size `@container` so header toolbars and Greeks cells adapt cleanly across narrow and wide horizontal splitter positions.
   - Section `<h2>` (`Payoff profile`) paired with a WAI-ARIA roving-focus preset `role="tablist"` (`Straddle`, `Condor`, `Bull turbo`, `Crash shield`, `Custom` — `ArrowLeft`/`ArrowRight`/`Home`/`End`, `tabIndex={selected ? 0 : -1}`), closed-form `Equalize` (`data-testid="optimize-equalize"`) and `Kelly EV` (`data-testid="optimize-kelly"`) quant action pills, roving `Curve` / `Heatmap` view tabs, `10x perp` comparison toggle, and `Share` trigger (`data-testid="open-share-card"`).
   - `28px` scenario pin and `0`-re-render `rAF` crosshair scrub bar above the `170px` interactive SVG payoff plot (`data-testid="payoff-svg"`) featuring split-shaded Jade/Cobalt Pyth Log-Normal terminal PDF density, dashed `pm-AMM` implied band columns, exact-step expiry curve, Cobalt `T+0` early-exit MTM curve, dashed Crimson `10x perp` liquidation curve, hollow `$0` breakeven circles, and full-height `120Hz` pointer-captured vertical band pillars.
   - `54px` single-row fluid allocation strip with keyboard-accessible `div[role="slider"]` tracks (`0..100%`) and `Yes`/`No` polarity toggles above a `42px` `<NumberFlowGroup>` Greeks ribbon (`Win prob.`, `Pyth EV`, `Delta`, `Gamma`, `Theta`, `10x wick liq`).

4. **Reversible Express Thesis Mode (`ExpressThesisPanel`, when `Express` is active):**
   - Replaces the multi-pane Pro stage via `document.startViewTransition` with a focused `2×2` `@container`-responsive thesis grid (`data-testid="express-mode-panel"`) headed by `<h2>` and four `<h3>` thesis cards (*Volatility breakout*, *Range chop yield*, *Convex bull surge*, *Dutch-book arbitrage*), each displaying a step-accurate inline SVG payoff mini-curve, tabular max payout and multiple, win probability, `$10 / $25 / $50 / $100` quick stake selector, primary execution CTA, and *Open in Pro Desk* action.

5. **Right Execution Dock (`368px` `<aside aria-label="Order execution ticket">`, `AtomicExecutionTicket`):**
   - Size-aware `@container` order dock with roving-focus `Trade` / `Arbitrage` `role="tablist"`, programmatic `<label for="order-size-input">` stake field, quick stake chips, slippage selector (`0.5%`, `1.0%`, `2.0%`), per-leg quote breakdown, expandable Live Devnet Transaction X-Ray preflight (`data-testid="preflight-xray"`, `simulateTransaction` CU bar, packet byte count `<= 1,200 B`, dynamic micro-lamport priority fee), and high-contrast Jade (`#2BD47D` / `#08120C`) or Gold (`#EAB308` / `#141004`) execution button.

6. **Bottom Docked Multi-Desk Blotter (`Positions`, `Arbitrage`, `Wick Backtest`, `Duels`, `Liquidity & LVR`):**
   - Single-row WAI-ARIA `role="tablist"` (`aria-label="Workbench blotter views"`) with `ArrowLeft`/`ArrowRight`/`Home`/`End` roving focus, non-color active bottom border (`WCAG 1.4.1`), and mounted-only `aria-controls` linking to the active `role="tabpanel"` (`aria-labelledby` matching the active tab `id`), wrapped in `document.startViewTransition` on tab switches:
     - **Positions & Live On-Chain Tape (`PortfolioPanel`):** `@container` 3-column institutional grid with semantic `<table caption>` / `<th scope="col">` open positions + 1-tap `Redeem pairs` / `Flatten all`, live Anchor-decoded `pm-AMM` global trade tape, and verified Devnet Pyth `PriceUpdateV2` settlement proofs.
     - **Cross-Asset Arbitrage & Pyth Alpha Desk (`AlphaScannerPanel`, `data-testid="alpha-scanner-panel"`):** Cross-asset implied volatility summary ribbon (`SOL IV`, `BTC IV`, `ETH IV`) above a 7-strip coherence and Pyth statistical edge table with 1-click `Load arb` and `Load Pyth edge` actions.
     - **300-Bar Historical Wick Liquidation Backtester (`WickBacktesterPanel`, `data-testid="wick-backtester"`):** Real 300-bar Binance/Kraken `15m`/`1h` historical simulator with `Max whipsaw` / `24h` / `48h` / `72h` window selectors and `5x` / `10x` / `20x` leverage switches plotting CONTOUR's `$0.00` wick-liquidation survival against permanent linear-perp wipeouts.
     - **Peer-to-Peer Oracle Duels (`DuelVaultsPanel`) & Liquidity / LVR Lab (`QuantLabPanel`):** Parimutuel `BetVault` v2 duel cards and `pm-AMM` Gaussian invariant LP analytics (`L_eff = L_0 * sqrt(T - t)`, daily LVR estimate, roving `Deposit` / `Withdraw` tabs, and live `$50 cUSDC` LP position badge).

7. **Top-Layer Accessible Dialogs, Command Palette & Mobile `vaul` Drawer:**
   - `HeadlessWalletModal`, `NetworkTelemetryPopover`, `CommandPaletteModal` (`⌘K`), `CreateStripModal`, and `StrategyShareCardModal` (`1200×630` 2× Retina PNG export) implement `role="dialog"`, `aria-modal="true"`, `aria-labelledby` pointing to an internal `<h2>`, `@starting-style` entry transitions, `Tab` / `Shift+Tab` focus trapping, synchronous `Escape` dismissal, and focus restoration to the invoking trigger button.
   - A centralized `.sr-only` `aria-live="polite"` status announcer reports mode switches, quant optimizer applications, and transaction confirmations cleanly to screen readers.
