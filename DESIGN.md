---
version: alpha
name: CONTOUR Institutional Derivatives Workbench
description: High-density institutional non-linear perpetuals, volatility payoff sculpting, and statistical oracle-alpha terminal on Solana powered by Paradigm pm-AMM and on-chain Pyth Push PriceUpdateV2 feeds.
colors:
  primary: "#4C8DFF"
  on-primary: "#070D19"
  primary-hover: "#6BA1FF"
  secondary: "#8E96A4"
  tertiary: "#7A8394"
  neutral: "#F3F5F8"
  canvas: "#0B0D11"
  pane: "#0F1218"
  floating: "#12161F"
  control: "#161A23"
  control-hover: "#1C212D"
  selection-row: "#191F2C"
  rule: "#1D222D"
  rule-strong: "#252C3A"
  rule-hover: "#353F54"
  ink-primary: "#F3F5F8"
  ink-subtle: "#D6DBE5"
  ink-disabled: "#5C6472"
  jade: "#2BD47D"
  on-jade: "#08120C"
  jade-surface: "#0F241B"
  crimson: "#F0445A"
  crimson-badge: "#FF5C70"
  crimson-surface: "#281319"
  cobalt-badge: "#9BC0FF"
  cobalt-surface: "#122038"
  gold: "#EAB308"
  on-gold: "#141004"
  gold-surface: "#27200B"
typography:
  wordmark:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.02em
    fontFeature: "'cv11', 'ss01'"
  headline-pane:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: -0.01em
    fontFeature: "'cv11', 'ss01'"
  headline-dialog:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: -0.015em
    fontFeature: "'cv11', 'ss01'"
  headline-card:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: -0.01em
    fontFeature: "'cv11', 'ss01'"
  body-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: 0em
    fontFeature: "'cv11', 'ss01'"
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: 0em
    fontFeature: "'cv11', 'ss01'"
  label-control:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: 0em
    fontFeature: "'cv11', 'ss01'"
  label-compact:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0em
    fontFeature: "'cv11', 'ss01'"
  num-hero:
    fontFamily: JetBrains Mono
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.02em
    fontFeature: "'tnum', 'zero'"
  num-md:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: 0em
    fontFeature: "'tnum', 'zero'"
  num-sm:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: 0em
    fontFeature: "'tnum', 'zero'"
rounded:
  none: 0px
  xs: 3px
  sm: 5px
  md: 6px
  lg: 8px
  xl: 10px
  full: 9999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  header-height: 44px
  order-dock-width: 368px
  sculptor-height: 331px
components:
  workbench-shell:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body-md}"
  workbench-pane:
    backgroundColor: "{colors.pane}"
    textColor: "{colors.ink-subtle}"
    typography: "{typography.body-sm}"
  floating-dialog:
    backgroundColor: "{colors.floating}"
    textColor: "{colors.neutral}"
    typography: "{typography.headline-dialog}"
    rounded: "{rounded.lg}"
    padding: "{spacing.lg}"
  button-execution-long:
    backgroundColor: "{colors.jade}"
    textColor: "{colors.on-jade}"
    typography: "{typography.headline-pane}"
    rounded: "{rounded.md}"
    height: 38px
    padding: 12px
  button-primary-cobalt:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label-control}"
    rounded: "{rounded.sm}"
    height: 32px
    padding: 12px
  button-primary-cobalt-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.sm}"
  button-arbitrage-gold:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.on-gold}"
    typography: "{typography.headline-pane}"
    rounded: "{rounded.md}"
    height: 38px
    padding: 12px
  control-pill:
    backgroundColor: "{colors.control}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.label-control}"
    rounded: "{rounded.sm}"
    height: 28px
    padding: 10px
  control-pill-hover:
    backgroundColor: "{colors.control-hover}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.sm}"
  control-secondary-caption:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-sm}"
  control-tertiary-caption:
    backgroundColor: "{colors.pane}"
    textColor: "{colors.tertiary}"
    typography: "{typography.label-compact}"
  table-row-selected:
    backgroundColor: "{colors.selection-row}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.num-md}"
  badge-profit:
    backgroundColor: "{colors.jade-surface}"
    textColor: "{colors.jade}"
    typography: "{typography.num-sm}"
    rounded: "{rounded.xs}"
    padding: 6px
  badge-loss:
    backgroundColor: "{colors.crimson-surface}"
    textColor: "{colors.crimson-badge}"
    typography: "{typography.num-sm}"
    rounded: "{rounded.xs}"
    padding: 6px
  badge-oracle:
    backgroundColor: "{colors.cobalt-surface}"
    textColor: "{colors.cobalt-badge}"
    typography: "{typography.num-sm}"
    rounded: "{rounded.xs}"
    padding: 6px
  badge-arbitrage:
    backgroundColor: "{colors.gold-surface}"
    textColor: "{colors.gold}"
    typography: "{typography.num-sm}"
    rounded: "{rounded.xs}"
    padding: 6px
  hairline-divider:
    backgroundColor: "{colors.rule}"
    height: 1px
  hairline-divider-strong:
    backgroundColor: "{colors.rule-strong}"
    height: 1px
  hairline-divider-hover:
    backgroundColor: "{colors.rule-hover}"
    height: 1px
  disabled-rule-token:
    backgroundColor: "{colors.ink-disabled}"
    height: 1px
  chart-liquidation-stroke:
    backgroundColor: "{colors.crimson}"
    height: 2px
---

# CONTOUR Institutional Design System (`DESIGN.md`)

## Overview

CONTOUR is an institutional derivatives and volatility payoff sculpting workbench on Solana, built in the lineage of quantitative options execution desks, aerospace telemetry instruments, and precision darkroom drafting tables rather than consumer crypto marketing sites. The workspace opens directly into the live `100dvh` instrument at `y = 0` with zero hero banner, zero promotional fluff, and zero nested card cages: every pixel belongs to live on-chain `pm-AMM` liquidity curves, real-time Devnet Pyth `PriceUpdateV2` oracle feeds, and direct-manipulation payoff geometry.

The atmosphere is **Obsidian Precision** — quiet, dense, high-contrast, and calm under volatility. Structural `1px` hairlines (`#1D222D`) partition resizable panes across an obsidian canvas (`#0B0D11`), letting four strictly disciplined chromatic signals (Jade `#2BD47D` for positive convexity and profit, Crimson `#F0445A` / `#FF5C70` for bounded loss and linear-perp liquidation, Cobalt `#4C8DFF` for Pyth oracle fair value and interactive focus, and Gold `#EAB308` for risk-free Dutch-Book coherence arbitrage) carry immediate quantitative meaning at a glance.

## Colors

Colors are assigned by strict quantitative and structural role rather than decoration. Every foreground/background text pairing is verified against WCAG 2.1 AA (`>= 4.5:1` for normal text, `>= 3.0:1` for non-text component boundaries and focus indicators). Dynamic surface tints use `color-mix(in oklab, ...)` — never `in oklch` with low-chroma neutrals, which triggers Chromium's powerless-hue magenta shift.

### Primary Foundation & Structural Hairlines

- **Obsidian Canvas (`#0B0D11` — `{colors.canvas}`):** Primary workspace ground, candlestick plot background, payoff SVG stage, and blotter table bed.
- **Elevated Pane (`#0F1218` — `{colors.pane}`):** Right `368px` execution order dock, pane sub-headers, and secondary analytical wells.
- **Floating Surface (`#12161F` — `{colors.floating}`):** Top-layer dialogs, command palette (`⌘K`), headless Wallet Standard modal, and dual-RPC telemetry popover.
- **Tactile Control (`#161A23` — `{colors.control}`, hover `#1C212D` — `{colors.control-hover}`):** Raised interactive pills, segmented switches, stake chips, and resting slider tracks; active command/table rows highlight at `#191F2C` (`{colors.selection-row}`).
- **Architectural Hairline (`#1D222D` — `{colors.rule}`):** `1px` pane splitters and row dividers. Interactive borders step up to `#252C3A` (`{colors.rule-strong}`) at rest and `#353F54` (`{colors.rule-hover}`) on pointer hover.

### Typography & Text Hierarchy

- **Porcelain Primary Ink (`#F3F5F8` — `{colors.ink-primary}`, `17.8:1` on `#0B0D11`):** Primary headings, active tabs, live spot prices, and key portfolio figures.
- ** Alabaster Data Ink (`#D6DBE5` — `{colors.ink-subtle}`, `13.4:1` on `#0B0D11`):** High-density table cells, secondary button labels, and resting telemetry readouts.
- **Slate Secondary Ink (`#8E96A4` — `{colors.secondary}`, `6.50:1` on `#0B0D11`):** Axis titles, form labels, secondary prose, and subtitles over tinted cards.
- **Steel Tertiary Ink (`#7A8394` — `{colors.tertiary}`, `5.09:1` on `#0B0D11`, `4.91:1` on `#0F1218`, `4.56:1` on `#161A23`):** Compact table column headers, slot numbers, and keyboard shortcut keycaps. Never place `#7A8394` over green/blue tinted fills — promote to `#8E96A4` there.
- **Muted Disabled Token (`#5C6472` — `{colors.ink-disabled}`):** Strictly reserved for `disabled` controls and non-text decorative ticks; never used for readable copy.

### Semantic Financial & Oracle Accents

- **Oracle Cobalt (`#4C8DFF` — `{colors.primary}`, hover `#6BA1FF`, dark ink `#070D19` = `6.07:1` AA; tinted badge `#9BC0FF` on `#122038` = `8.12:1`):** Pyth `PriceUpdateV2` oracle markers, `T+0` early-exit mark-to-market curve, `:focus-visible` outlines, and active splitters.
- **Convexity Jade (`#2BD47D` — `{colors.jade}`, dark ink `#08120C` = `10.1:1` AAA; tinted badge `#2BD47D` on `#0F241B` = `8.45:1`):** Terminal profit zones, trade execution CTAs, `$0.00` wick-liquidation protection, and live WebSocket streaming indicators.
- **Liquidation Crimson (`#F0445A` — `{colors.crimson}` stroke; `#FF5C70` — `{colors.crimson-badge}` on `#281319` = `5.84:1` AA):** Bounded max-stake loss floor, `No` polarity indicators, and `5x/10x/20x` linear perpetual liquidation wipeout curves.
- **Coherence Arbitrage Gold (`#EAB308` — `{colors.gold}`, dark ink `#141004` = `10.4:1` AAA; `#EAB308` on `#27200B` = `7.62:1`):** Over-sum / under-sum Dutch-Book arbitrage badges, Arbitrage ticket execution button, and slot-lag warnings.

## Typography

CONTOUR pairs **at most two typefaces**, each with an unambiguous job:

1. **`Inter` (`font-feature-settings: "cv11", "ss01"`):** Used for the `Contour` brand wordmark (`<h1>`), all pane and modal headings (`<h2>`, `<h3>`), navigation tabs, buttons, form labels, and explanatory copy. Every heading, tab, button, and table header is written in **sentence case** — never tracked-out `ALL CAPS` eyebrows. Headings apply `text-wrap: balance`; multi-line descriptions apply `text-wrap: pretty`.
2. **`JetBrains Mono` (`.font-num`, `font-variant-numeric: tabular-nums`):** Strictly reserved for live prices, dollar amounts, probabilities, implied volatility, Greeks (`Δ`, `Γ`, `Θ`), compute units, RPC latency (`ms`), slot heights, countdowns, and base58 Solana addresses so updating figures never shift horizontal layout by a single subpixel.

### Semantic Heading Hierarchy (`h1 -> h2 -> h3`)

Assistive technologies and Lighthouse require a strict, unskipped document outline:
- **Single Page `<h1>`:** The `Contour` wordmark in `TopTelemetryBar` (`14px` SemiBold, `-0.02em`). Modal `<dialog>` / `role="dialog"` overlays exist in their own top-layer context and title themselves with `<h2>` linked via `aria-labelledby`.
- **Primary Pane `<h2>` (`{typography.headline-pane}`):** Top header of each major workspace region (`LivePriceStripChart` strip title, `PayoffContourCanvas` `"Payoff profile"`, `ExpressThesisPanel` deck title, `AtomicExecutionTicket` section title, and active bottom Blotter panel title).
- **Sub-Region `<h3>` (`{typography.headline-card}`):** Thesis card titles, blotter sub-panes (`"Live pm-AMM on-chain tape"`, `"On-chain Pyth oracles"`), and modal subsections. Never jump from `<h1>` to `<h3>` or from `<h2>` to `<h4>`.

## Layout

Desktop (`>= 1024px`) runs as a **locked `100dvh` zero-page-scroll resizable split-pane workbench** powered by `react-resizable-panels` v4 (`Group`, `Panel`, `Separator`), while mobile (`< 1024px`) reflows naturally into a vertical document with a sticky execution summary bar and a `vaul` bottom order drawer:

- **Top Telemetry Bar (`44px` fixed height):** Brand `<h1>`, reversible `Pro` / `Express` desk segmented switch, `<nav aria-label="Markets">` strip switcher, live Pyth oracle spot ticker, `⌘K` palette trigger, Wallet & Collateral pill, and Dual-RPC Network Telemetry pill.
- **Vertical Split (`orientation="vertical"`):**
  - **Upper Analytics & Execution Stage (`defaultSize="72%"`, `minSize="46%"`):** Divided horizontally (`orientation="horizontal"`) into the left analytics column (`LivePriceStripChart` flex stage stacked above the locked `331px` `PayoffContourCanvas`) and the pixel-preserved right Order Dock (`defaultSize={368}`, `minSize={328}`, `maxSize={440}`, `groupResizeBehavior="preserve-pixel-size"`).
  - **Lower Docked Blotter (`defaultSize="28%"`, `minSize="16%"`, auto-expanding to `"44%"` on analytical tabs):** Houses `Positions` + Live `pm-AMM` Tape + Pyth Settlement Proofs, `Arbitrage` (`AlphaScannerPanel`), `Wick Backtest` (`WickBacktesterPanel`), `Duels` (`DuelVaultsPanel`), and `Liquidity & LVR` (`QuantLabPanel`).
- **Size-Aware `@container` Queries:** Because users can drag both horizontal and vertical splitters freely, pane interiors wrap their content in a `w-full h-full min-w-0` container with `container-type: inline-size` (never placing `container-type: inline-size` directly on a flex-sized `[data-panel]` node) and adapt internal grids/toolbars via `@container (min-width: ...)` rules rather than viewport-only `@media` queries.
- **Scrollbar Stability:** Scrollable panes (`overflow-y: auto`) use `scrollbar-gutter: stable` and `scrollbar-width: thin` with `scrollbar-color: #2B3344 transparent` (`>= 3:1` thumb contrast, wrapped with `@supports not (scrollbar-color: auto)` WebKit fallbacks) so dynamic content expansion never shifts column alignment.

## Elevation & Depth

CONTOUR rejects drop-shadow card soup inside the main workspace. Within the `100dvh` grid, hierarchy comes from **tonal surface steps** (`#0B0D11` canvas -> `#0F1218` docked pane -> `#161A23` interactive control) separated by `1px solid #1D222D` hairlines and a subtle top-edge specular highlight (`--surface-specular: inset 0 1px 0 rgba(255, 255, 255, 0.055)`).

True ambient shadow (`--shadow-floating`) appears **exclusively** on top-layer overlays (`HeadlessWalletModal`, `NetworkTelemetryPopover`, `CommandPaletteModal`, `CreateStripModal`, `StrategyShareCardModal`, and the mobile `vaul` drawer), pairing `#12161F` surface elevation with `1px solid #252C3A` framing and `overscroll-behavior: contain`.

## Shapes

Corner geometry is crisp, architectural, and nested concentrically (`outer_radius = inner_radius + padding` where practical):
- **Workspace Panes & Splitters (`0px` — `{rounded.none}`):** Full-bleed edge-to-edge panels meet at razor-sharp `1px` orthogonal intersections.
- **Inline Data Badges & Keycaps (`3px` — `{rounded.xs}`):** Compact semantic tags (`Yes`, `No`, `cUSDC`, `mUSDC`, `⌘K`).
- **Interactive Controls & Segmented Pills (`5px`–`6px` — `{rounded.sm}` / `{rounded.md}`):** Header pills, preset tabs, stake chips, inputs, and primary execution buttons.
- **Floating Modals & Popovers (`8px`–`10px` — `{rounded.lg}` / `{rounded.xl}`):** Top-layer dialogs and the mobile bottom sheet top corners.

## Motion & Micro-interaction

CONTOUR enforces a strict **`motion-still-data`** contract so live trading telemetry feels rock-solid (`CLS <= 0.025`):

| Token | Duration | Easing | Usage |
| :--- | :--- | :--- | :--- |
| `hotkey-instant` | `0ms` | `linear` | Initial mount, live Pyth ticks, slider drag, keyboard presets `1–5` |
| `press-tactile` | `110ms` | `cubic-bezier(0.23, 1, 0.32, 1)` | Fine-pointer button `scale(0.985)` press response |
| `state-change` | `120ms` | `cubic-bezier(0.23, 1, 0.32, 1)` | Explicit `background-color`, `border-color`, `color`, `opacity` hover/focus |
| `surface-enter` | `150ms` | `cubic-bezier(0.23, 1, 0.32, 1)` | Top-layer dialog/popover `@starting-style` entry & View Transitions |
| `panel-resize` | `180ms` | `cubic-bezier(0.23, 1, 0.32, 1)` | Docked blotter auto-expand transition |
| `drawer-slide` | `240ms` | `cubic-bezier(0.32, 0.72, 0, 1)` | Mobile `vaul` bottom order sheet slide |

- **Zero Mount or Tick Drift (`0ms` — `hotkey-instant`):** Candlestick series, payoff SVG curves, blotter rows, and `<NumberFlow>` readouts (`animated={false}` on initial hydration, slider drag, keyboard presets `1–5`, and background Pyth WebSocket ticks) render immediately at their exact coordinates.
- **Tactile Control Response (`110ms`–`120ms` — `press-tactile` / `state-change`):** Fine-pointer buttons acknowledge press with `transform: scale(0.985)`, and explicit properties (`background-color`, `border-color`, `color`, `opacity`, `transform`) transition smoothly via `cubic-bezier(0.23, 1, 0.32, 1)` — **never** `transition: all`.
- **Top-Layer Entry & View Transitions (`150ms` — `surface-enter`):** Modals and popovers enter cleanly via CSS `@starting-style` (`opacity: 0; transform: translateY(-4px) scale(0.985)` -> resting state) and unmount synchronously on `Escape` so exiting overlays never linger over interactive controls. Macro workspace switches (`Pro` <-> `Express` mode and Blotter tab changes) use `document.startViewTransition` when supported and when `!window.matchMedia('(prefers-reduced-motion: reduce)').matches`.
- **Reduced Motion Compliance:** Under `@media (prefers-reduced-motion: reduce)`, all CSS transition/animation durations and View Transition pseudo-elements collapse immediately to `0.01ms` / `animation: none`.

## Voice & Content Strategy

- **Tone of Voice:** Quantitative, direct, and institutional. Copy speaks the language of derivatives traders and Solana DeFi engineers without hype, exclamation marks, marketing filler (*"seamless"*, *"revolutionary"*, *"next-gen"*), or fourth-wall commentary.
- **Capitalization & Punctuation:** Strict **sentence case** across all headings, tabs, buttons, table headers, and tooltips (`"Payoff profile"`, `"Wick liquidation"`, `"Equalize"`, `"Load Pyth edge"`). Never emit middle-dot metadata strings (`A · B · C`) or em-dashes in UI labels; separate distinct fields with layout alignment, hairlines, or clean parentheses.
- **Canonical Terminology:**
  - Use **Market strip** (or **Strip**) for a 3- or 4-leg `GroupMarket` / strike ladder.
  - Use **Outcome band** (or **Leg**) for an individual binary/range `pm-AMM` pool.
  - Use **Wick liquidation: $0.00** to contrast fully collateralized `pm-AMM` positions against levered linear perpetuals (`5x`, `10x`, `20x` perp).
  - Use **Coherence arbitrage** / **Dutch-book** when $\sum P_i \neq 100\%$ creates a locked payout edge, and **Pyth fair-value edge** when oracle log-normal density diverges from AMM odds net of the 2% fee.
- **Action Labels:** Every primary button names the exact financial action and dollar stake (`"Buy Breakout Straddle ($25)"`, `"Execute coherence arb ($25)"`, `"Redeem 2 matched pairs"`, `"Download PNG"`).
- **Number Formatting Invariants (`src/lib/number-format.ts`):** Every displayed number passes through `clampNegZero` — **never** render `-0.00`, `NaN`, `Infinity`, or scientific notation. Asset prices respect feed precision (`$60.27` SOL, `$47,273` BTC, `$1,450.92` ETH).

## Components

- **Top Telemetry Bar (`src/components/TopTelemetryBar.tsx`):** `44px` obsidian header (`#0B0D11`) housing the single page `<h1>` wordmark, connected `Pro` / `Express` mode switch (`min-h-[28px]`), `<nav aria-label="Markets">` strip pills, live Pyth oracle ticker, `⌘K` shortcut trigger, Wallet & Collateral trigger (`{components.control-pill}`), and Dual-RPC Telemetry trigger (`OrbitFlare 14ms` / `Helius`).
- **2D-Resizable Price & Band Ladder (`src/components/LivePriceStripChart.tsx`):** TradingView `lightweight-charts` v5 candlestick canvas with custom `ISeriesPrimitive` strike bands and log-normal volatility cone, paired with an interactive right-hand Outcome Band sculpting column that adapts smoothly to both horizontal and vertical splitter height (`ResizeObserver`).
- **Direct-Manipulation Payoff Sculptor (`src/components/PayoffContourCanvas.tsx`):** Locked `331px` quantitative centerpiece with WAI-ARIA roving-focus preset tabs (`Straddle`, `Condor`, `Bull turbo`, `Crash shield`, `Custom`), closed-form `Equalize` and `Kelly EV` optimizer pills, `120Hz` pointer-captured vertical band pillars, split-shaded Pyth Log-Normal PDF bell + discrete `pm-AMM` implied band histogram, hollow `$0` breakeven nodes, `2D Price × Time` canvas heatmap mode, single-row `role="slider"` allocation strip, and `<NumberFlowGroup>` Greeks ribbon.
- **Atomic Execution Dock (`src/components/AtomicExecutionTicket.tsx`):** `368px` right-hand order ticket (`{components.workbench-pane}`) with roving-focus `Trade` / `Arbitrage` tabs, explicit `<label for="order-size-input">` stake input + `$10 / $25 / $50 / $100` quick chips, slippage selector, expandable Live Devnet Transaction X-Ray preflight (`simulateTransaction` CU meter, packet byte budget `<= 1,200 B`, dynamic micro-lamport priority fee), and Jade/Gold execution CTA (`{components.button-execution-long}` / `{components.button-arbitrage-gold}`).
- **Multi-Desk Docked Blotter (`PortfolioPanel`, `AlphaScannerPanel`, `WickBacktesterPanel`, `DuelVaultsPanel`, `QuantLabPanel`):** Five WAI-ARIA roving-focus tabs (`Positions`, `Arbitrage`, `Wick Backtest`, `Duels`, `Liquidity & LVR`) backed by `<table caption>` / `<th scope="col">` data grids, `@container` responsive multi-column splits, live decoded `pm-AMM` on-chain tape, 300-bar historical `5x/10x/20x` wick liquidation backtester, and live `$50 cUSDC` LP position management.
- **Top-Layer Modals & Popovers (`HeadlessWalletModal`, `NetworkTelemetryPopover`, `CommandPaletteModal`, `CreateStripModal`, `StrategyShareCardModal`):** Styled with `{components.floating-dialog}`, `role="dialog"`, `aria-modal="true"`, `aria-labelledby` pointing to an internal `<h2>`, initial focus placement, `Tab` / `Shift+Tab` focus containment, synchronous `Escape` + outside-click dismissal, and deterministic focus restoration to the invoking trigger button on close.

## Do's and Don'ts

- **Do** open directly into the live `100dvh` trading instrument at `y = 0` with zero marketing hero banner above the workbench.
- **Do** keep every text element at `>= 4.5:1` WCAG 2.1 AA contrast (`#8E96A4` secondary, `#7A8394` tertiary only on solid dark `#0B0D11` / `#0F1218` / `#161A23`, `#070D19` dark ink on `#4C8DFF` Cobalt fills, `#08120C` dark ink on `#2BD47D` Jade fills).
- **Do** enforce `.font-num` (`JetBrains Mono`, `tabular-nums`) and `clampNegZero` on every numeric value, axis tick, price, percentage, latency readout, and countdown.
- **Do** wrap resizable panel interiors in `@container` (`container-type: inline-size` on an inner `w-full h-full min-w-0` wrapper) so components adapt cleanly when splitters are dragged.
- **Do** implement full WAI-ARIA keyboard roving focus (`ArrowLeft` / `ArrowRight` / `Home` / `End`, `tabIndex={selected ? 0 : -1}`) on every `role="tablist"` and focus-trap + return-focus on every modal dialog.
- **Don't** use acid-neon `#00E599`, purple `#512da8`, pink-to-purple SaaS gradients, ambient glow blobs, or decorative header icons.
- **Don't** use tracked-out `ALL CAPS` eyebrow kickers, middle-dot metadata (`A · B · C`), em-dashes in generated UI labels, or nested card-in-card boxes.
- **Don't** render raw HTML `<input type="range">` browser sliders or import `@solana/wallet-adapter-react-ui` / render-blocking `DM Sans`.
- **Don't** put `aria-controls` pointing to an unmounted DOM ID on inactive React tabs (only reference mounted `#tabpanel` IDs so Lighthouse `aria-valid-attr-value` scores `100/100`).
- **Don't** skip heading levels (`h1 -> h3` or `h2 -> h4`) or use `transition: all` anywhere in CSS or Tailwind classes.

## Data Visualization & Non-Linear Payoff Grammar

All charts and custom `<svg>` / `<canvas>` surfaces share one unified visual grammar:
1. **Exact-Step Digital Settlement Curve (`#2BD47D` above `$0`, `#F0445A` below `$0`, `2px` crisp stroke):** Inserts $K_j \pm \varepsilon$ breakpoints around strip thresholds so binary/band settlement plateaus render as razor-sharp horizontal and vertical steps without diagonal sampling artifacts.
2. **Smooth Pre-Expiry Mark-to-Market Curves:** `T+0` immediate early-exit curve in `#4C8DFF` (`1.75px` solid) and mid-life decay curve in `#8E96A4` (`1.25px` dashed `4 3`).
3. **Linear Perpetual Liquidation Benchmark (`#F0445A`, `1.4px` dashed `3 3`):** Plots `5x` (`-18.4%`), `10x` (`-9.2%`), or `20x` (`-4.6%`) leveraged perp PnL locking permanently at `-$stake` upon intra-candle wick contact, contrasted against CONTOUR's `$0.00` wick-liquidation floor.
4. **Split-Shaded Pyth Log-Normal Density Backdrop & `pm-AMM` Implied Band Columns:** Risk-neutral terminal PDF $f_{S_T}(S)$ anchored at live Pyth spot and strip implied volatility $\sigma_{\text{IV}}$, split-clipped in Jade (`PnL > 0`) vs Cobalt (`PnL <= 0`) in front of dashed `pm-AMM` implied probability density columns so oracle-vs-AMM mispricing is immediately legible.
5. **Breakeven & Spot Landmarks:** Hollow `#F3F5F8` circles (`r = 3.5`, `#0B0D11` fill) mark exact `$0` breakeven crossings on the zero line; a vertical Cobalt hairline marks live Pyth oracle spot.

## Accessibility & Modern Web Contracts

CONTOUR targets **Lighthouse Accessibility `1.00` (`100/100`)** and **WCAG 2.1 AA** across all 16 desktop and mobile surfaces:
- **Landmarks & Skip Navigation:** Visually hidden-until-focused `"Skip to main workbench"` link jumping to `<main id="main-workbench">`, single `<header>`, named `<nav aria-label="Markets">`, single `<main>`, and `<aside aria-label="Order execution ticket">`.
- **Keyboard Roving Tabs & Sliders:** Every `role="tablist"` supports `ArrowLeft`, `ArrowRight`, `Home`, and `End` roving tabindex (`0` on active tab, `-1` on inactive tabs), with non-color active underlines/borders (`WCAG 1.4.1`). Custom leg-weight sliders (`role="slider"`) expose `aria-label`, `aria-valuemin={0}`, `aria-valuemax={100}`, `aria-valuenow`, `aria-valuetext`, and `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard stepping.
- **Modal Focus Management:** Opening any dialog captures `document.activeElement`, moves initial focus inside the dialog, traps `Tab` / `Shift+Tab` within focusable descendants, closes on `Escape`, and restores focus to the invoking trigger element on close.
- **Centralized Polite Status Announcer:** A single `.sr-only` `aria-live="polite"` region announces discrete mode switches (`Express` / `Pro`), optimizer actions (`Equalize`, `Kelly EV`), and confirmed Devnet transaction states without spamming live Pyth price ticks.

## Agent Prompt Guide

When generating or extending screens, panels, or components for CONTOUR (in Stitch, Gemini, or coding subagents), include these natural-language directives:

- **Atmosphere Prompt:** *"An institutional quantitative derivatives workbench on an obsidian `#0B0D11` canvas partitioned by razor-sharp `1px` `#1D222D` structural hairlines and `#0F1218` docked panes — dense, calm, zero marketing hero, zero card soup, sentence-case `Inter` prose paired with tabular `JetBrains Mono` financial telemetry."*
- **Color Prompt:** *"Obsidian Canvas (`#0B0D11`) and Elevated Pane (`#0F1218`) surfaces; Porcelain (`#F3F5F8`) primary text, Slate (`#8E96A4`) secondary labels, and Steel (`#7A8394`) compact headers; Convexity Jade (`#2BD47D` with `#08120C` dark ink) for profit zones and trade execution, Liquidation Crimson (`#F0445A` / `#FF5C70`) for bounded loss and perp wipeouts, Oracle Cobalt (`#4C8DFF` with `#070D19` dark ink) for Pyth fair-value overlays and focus rings, and Arbitrage Gold (`#EAB308` with `#141004` dark ink) for Dutch-Book coherence alerts."*
- **Iteration Guardrails:** *"Preserve the locked `100dvh` desktop split-pane proportions (`44px` header, `368px` right order dock, `331px` payoff sculptor, docked multi-tab blotter), wrap pane interiors in `@container` inline-size queries, enforce `>= 24px` (`>= 28px` mobile) interactive targets, and verify `>= 4.5:1` WCAG AA contrast and `100/100` Lighthouse accessibility before completion."*
