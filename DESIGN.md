---
version: alpha
name: CONTOUR Wise Neo-Consumer Edition
description: Beginner-friendly zero-liquidation crypto price prediction and outcome sculpting app on Solana powered by Paradigm pm-AMM and on-chain Pyth oracles, built on a Wise-inspired Neo-Consumer Lime and Deep Forest design system supporting Light, Dark (Forest Obsidian), and System color schemes with purposeful motion graphics and minimal copy.
colors:
  primary: "#9FE870"
  on-primary: "#163300"
  primary-hover: "#8EE05A"
  primary-wash: "#E2F6D5"
  forest: "#163300"
  on-forest: "#FFFFFF"
  forest-tint: "#D7E2CE"
  canvas: "#E8EBE6"
  mist: "#F3F5F1"
  card: "#FFFFFF"
  ink: "#0E0F0C"
  secondary: "#454745"
  tertiary: "#555953"
  ink-disabled: "#868A84"
  rule: "#D5D8D2"
  rule-strong: "#B9BDB5"
  positive: "#054D28"
  positive-wash: "#DCF5E4"
  cobalt: "#1D4ED8"
  cobalt-wash: "#E8F0FE"
  warning: "#684D07"
  warning-wash: "#FFF4CC"
  danger: "#A72027"
  danger-wash: "#FCE8E9"
typography:
  wordmark:
    fontFamily: Inter Tight
    fontSize: 22px
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: -0.04em
  display-hero:
    fontFamily: Inter Tight
    fontSize: 44px
    fontWeight: 800
    lineHeight: 1.04
    letterSpacing: -0.03em
  headline-section:
    fontFamily: Inter Tight
    fontSize: 24px
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: -0.025em
  headline-card:
    fontFamily: Inter Tight
    fontSize: 22px
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: -0.02em
  headline-dialog:
    fontFamily: Inter Tight
    fontSize: 20px
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: -0.02em
  num-hero:
    fontFamily: Inter Tight
    fontSize: 32px
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: -0.025em
    fontFeature: "'tnum'"
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: 0em
    fontFeature: "'cv11', 'ss01', 'tnum'"
  label-control:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: 0em
    fontFeature: "'cv11', 'ss01', 'tnum'"
  label-caption:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: 0em
    fontFeature: "'cv11', 'ss01', 'tnum'"
rounded:
  none: 0px
  sm: 10px
  md: 14px
  lg: 20px
  xl: 24px
  xxl: 28px
  full: 9999px
spacing:
  unit: 4px
  xs: 6px
  sm: 10px
  md: 16px
  lg: 22px
  xl: 32px
  header-height: 72px
  ticket-width: 400px
components:
  app-shell:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
  surface-card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.xl}"
    padding: "{spacing.lg}"
  surface-ticket:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.xxl}"
    width: "{spacing.ticket-width}"
    padding: "{spacing.lg}"
  surface-well:
    backgroundColor: "{colors.mist}"
    textColor: "{colors.secondary}"
    typography: "{typography.label-caption}"
    rounded: "{rounded.md}"
    padding: "{spacing.md}"
  floating-dialog:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.headline-dialog}"
    rounded: "{rounded.xl}"
    padding: "{spacing.lg}"
  button-primary-lime:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.headline-dialog}"
    rounded: "{rounded.full}"
    height: 52px
    padding: 20px
  button-primary-lime-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
  button-forest-active:
    backgroundColor: "{colors.forest}"
    textColor: "{colors.on-forest}"
    typography: "{typography.label-control}"
    rounded: "{rounded.full}"
    height: 40px
    padding: 16px
  nav-pill-active:
    backgroundColor: "{colors.forest-tint}"
    textColor: "{colors.forest}"
    typography: "{typography.label-control}"
    rounded: "{rounded.full}"
    height: 40px
    padding: 16px
  zone-card-selected:
    backgroundColor: "{colors.primary-wash}"
    textColor: "{colors.forest}"
    typography: "{typography.headline-card}"
    rounded: "{rounded.xl}"
    padding: "{spacing.lg}"
  caption-on-canvas:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.tertiary}"
    typography: "{typography.label-caption}"
  badge-positive:
    backgroundColor: "{colors.positive-wash}"
    textColor: "{colors.positive}"
    typography: "{typography.label-control}"
    rounded: "{rounded.full}"
    padding: "{spacing.xs}"
  badge-oracle:
    backgroundColor: "{colors.cobalt-wash}"
    textColor: "{colors.cobalt}"
    typography: "{typography.label-control}"
    rounded: "{rounded.full}"
    padding: "{spacing.xs}"
  badge-deal:
    backgroundColor: "{colors.warning-wash}"
    textColor: "{colors.warning}"
    typography: "{typography.label-control}"
    rounded: "{rounded.full}"
    padding: "{spacing.xs}"
  badge-danger:
    backgroundColor: "{colors.danger-wash}"
    textColor: "{colors.danger}"
    typography: "{typography.label-control}"
    rounded: "{rounded.full}"
    padding: "{spacing.xs}"
  hairline-divider:
    backgroundColor: "{colors.rule}"
    height: 1px
  hairline-divider-strong:
    backgroundColor: "{colors.rule-strong}"
    height: 1px
  disabled-rule-token:
    backgroundColor: "{colors.ink-disabled}"
    height: 1px
---

# CONTOUR Neo-Consumer Design System (`DESIGN.md`)

## Overview

CONTOUR turns structured zero-liquidation Solana `pm-AMM` outcome markets into an effortless consumer money experience that any first-time user understands in three seconds. Drawing directly from Wise's Neo-Consumer design language (`#9FE870` Vivid Lime, `#163300` Deep Forest, `#E8EBE6` Soft Sage Mist, and crisp `#FFFFFF` `24px` cards), CONTOUR replaces intimidating dark-crypto derivatives cockpits with one plainspoken question (*"Where will Solana land this Friday?"*), four tappable price-zone cards, a live animated price-to-payout Win Map motion graphic, and a two-box *"You put in -> You get back"* conversion ticket.

Every screen obeys radical progressive disclosure and minimal copy: top-level views (`Pick`, `Deals`, `1v1`, `Safety`, `My Picks`) keep each task spacious and focused, while an optional `Pro` switch quietly unlocks raw payoff curves, 2D heatmaps, quantitative optimizers (`Equalize`, `Best Edge`), and Solana BPF compute-unit X-Ray diagnostics for advanced traders without cluttering the everyday experience.

## Colors

Every text and interactive boundary pairing is verified for WCAG 2.1 AA (`>= 4.5:1` normal text, `>= 3.0:1` non-text boundaries) across light sage and white surfaces:

- **Sage Mist Canvas (`#E8EBE6` — `{colors.canvas}`):** Warm Scandinavian sage-tinted ground that eliminates sterile white glare and gives `#FFFFFF` cards immediate separation without heavy drop shadows.
- **Whisper Sage Well (`#F3F5F1` — `{colors.mist}`) & Crisp Card (`#FFFFFF` — `{colors.card}`):** Pure white cards carry primary interactive zones and the conversion ticket; `#F3F5F1` wells house resting pills, unselected Win Map bands, and the *"You get back"* readout.
- **Deep Forest (`#163300` — `{colors.forest}`, `#FFFFFF` text `{colors.on-forest}` = `14.1:1` AAA; `#D7E2CE` `{colors.forest-tint}` active nav wash):** Display headlines, active coin pills, `2px` selected card rings, and high-contrast ink on Wise Lime fills (`10.0:1` AAA).
- **Vivid Wise Lime (`#9FE870` — `{colors.primary}`, hover `#8EE05A` — `{colors.primary-hover}`, `#163300` text `{colors.on-primary}` = `10.0:1` AAA) & Pale Lime Wash (`#E2F6D5` — `{colors.primary-wash}`):** Reserved for the primary CTA button, active stake chip, winning Win Map zones, and selected price-zone cards.
- **Carbon & Sage Ink Hierarchy:** Primary ink `#0E0F0C` (`{colors.ink}`, `15.9:1` on `#FFFFFF`), secondary ink `#454745` (`{colors.secondary}`, `7.4:1–9.2:1`), and tertiary ink `#555953` (`{colors.tertiary}`, `5.6:1–7.0:1`). Reserve `#868A84` (`{colors.ink-disabled}`) strictly for disabled controls and decorative hairlines (`#D5D8D2` `{colors.rule}`, `#B9BDB5` `{colors.rule-strong}`).
- **Semantic Status Pills:** Deep Emerald `#054D28` on `#DCF5E4` (`{colors.positive}` / `{colors.positive-wash}`, `9.6:1`) for net profit; Royal Cobalt `#1D4ED8` on `#E8F0FE` (`{colors.cobalt}` / `{colors.cobalt-wash}`, `6.7:1`) for Pyth live oracle tags; Ochre `#684D07` on `#FFF4CC` (`{colors.warning}` / `{colors.warning-wash}`, `7.8:1`) for mispriced deals; Crimson `#A72027` on `#FCE8E9` (`{colors.danger}` / `{colors.danger-wash}`, `7.3:1`) exclusively for errors and leverage wipeout demos.
- **Forest-Obsidian Dark Mode (`Light · Dark · System`):** Follows `<meta name="color-scheme" content="light dark">` with zero-FOUC theme synchronization (`#0F1410` Deep Forest-Obsidian canvas, `#161D17` elevated cards with `#2A372C` hairlines, `#1E2720` inset wells, `#1C3118` selected zone tint with `#9FE870` active rings, `#F2F5F0` / `#EAF4E4` primary ink `>= 10.8:1`, `#B8C5BA` / `#A3B2A5` supporting ink `>= 5.5:1`, while Vivid Wise Lime `#9FE870` primary CTAs preserve `#163300` dark forest ink at `10.0:1` AAA).

## Typography

CONTOUR uses **at most two proportional sans-serif families** with OpenType `tabular-nums` (`tnum`) enabled globally on numeric values — eliminating raw developer monospace from consumer screens:

1. **`Inter Tight` (`700`–`900`, `-0.02em` to `-0.04em`):** Carries the `Contour` wordmark (`<h1>` `{typography.wordmark}`), hero question headlines (`{typography.display-hero}`), card price ranges (`{typography.headline-card}`), dialog titles (`{typography.headline-dialog}`), and calculator numerals (`{typography.num-hero}`).
2. **`Inter` (`500`–`600`, `cv11`, `ss01`, `tnum`):** Carries navigation pills (`{typography.label-control}`), concise card labels (`{typography.body-md}`), and supporting metadata (`{typography.label-caption}`) with a strict **`14px` minimum floor** across primary consumer views.

Maintain an unskipped `h1 -> h2 -> h3` semantic outline (`<h1>` `Contour` wordmark in header, `<h2>` primary view and ticket headings, `<h3>` individual zone or deal cards).

## Layout

Desktop (`>= 1024px`) uses a spacious, breathable consumer layout (`max-width: 1400px`, `28px–40px` horizontal padding, `72px` header `{spacing.header-height}`):

- **Top Navigation Bar:** Brand wordmark left, five plain-English pill routes (`Pick`, `Deals`, `1v1`, `Safety`, `My Picks`) center, and compact `Pro` switch, `⌘K` search button, and unified Balance/Wallet trigger right.
- **Primary `Pick` Stage (`2-column` grid with `{spacing.ticket-width}` `400px` sticky conversion ticket):** Left stage holds the question header + coin pills, 1-line quick-idea chips, a 2×2 grid of tappable price-zone cards, and the live animated Win Map motion graphic (`LiveWinMapMotion`). Right column holds the focused Wise *"You put in -> You get back"* calculator ticket.
- **Dedicated Top-Level Views (`Deals`, `1v1`, `Safety`, `My Picks`):** Render full-width card grids and interactive motion replays without competing chart clutter. Mobile (`< 1024px`) stacks into a single touch-friendly column with a sticky bottom summary bar and slide-up `vaul` checkout drawer.

## Elevation & Depth

Cards separate cleanly from the `#E8EBE6` sage-mist canvas through crisp `#FFFFFF` surface contrast and whisper-soft ambient lift (`0 2px 10px rgba(22, 51, 0, 0.04)`), avoiding nested `1px` box grids. Selected price zones and starter chips lock focus with `#E2F6D5` pale lime fill and an inset `2px solid #163300` forest ring. Top-layer dialogs and popovers use `#FFFFFF` surfaces with `1px solid #D5D8D2` borders, soft elevation (`0 20px 48px -12px rgba(14, 15, 12, 0.18)`), and `overscroll-behavior: contain`.

## Shapes

Generous, approachable consumer geometry replaces sharp terminal corners: `{rounded.xxl}` (`28px`) on the main conversion ticket, `{rounded.xl}` (`24px`) on price-zone cards, Win Map containers, and modals, `{rounded.lg}` (`20px`) on quick-idea tiles, `{rounded.md}` (`14px`) on calculator input wells and Win Map segments, `{rounded.sm}` (`10px`) on compact controls, and `{rounded.full}` (`9999px`) on all buttons, navigation pills, coin switchers, and stake chips. Where nested surfaces share an even inset (`<= 24px`), outer radius equals inner radius plus padding.

## Motion & Micro-interaction

Motion clarifies cause-and-effect and financial safety without slowing repeated tasks:

- **Compositor-Only UI Springs & Easings:** Animate strictly `transform` and `opacity` using `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (`140ms–220ms`). All pressable controls respond immediately on `:active` with `transform: scale(0.97)`. Active navigation, coin, and stake pills glide via smooth sliding indicators; numbers roll smoothly via `<NumberFlow>` (`tabular-nums`); keyboard shortcuts (`⌘K`, `1–5`) execute in `0ms`.
- **Purposeful Motion Graphics:**
  1. **`LiveWinMapMotion` (`Pick` view):** Smooth 60fps SVG/Canvas live Pyth price wave flowing into a pulsing `$59.56` spot beacon and fanning animated probability trajectories forward into winning `#9FE870` corridors, paired with an interactive magnetic price-scrub lens and a keyboard-accessible `Pause` toggle (WCAG 2.2.2).
  2. **`SafetyReplayMotion` (`Safety` view):** Interactive historical candle race animating a real mid-week flash wick wiping out `5x / 10x / 20x` linear leverage (`$0`) while the CONTOUR pick glides smoothly through the dip with `$0` forced liquidation to collect its Friday payout.
- **Reduced Motion & View Transitions:** Route changes wrap in `document.startViewTransition` with programmatic focus restoration, while `@media (prefers-reduced-motion: reduce)` disables spatial transforms and continuous loops while preserving crisp color/opacity feedback.

## Voice & Content Strategy

Write like a clear, trustworthy friend — **less text is always better**:

- **Zero Jargon in Default Views:** Say *"Big move · 2.18x"* instead of *"Breakout Straddle"*, *"Deals"* instead of *"Dutch-Book Coherence Arbitrage"*, *"Safety"* instead of *"300-Bar Wick Backtest"*, and *"No liquidation"* instead of *"Zero intra-horizon margin call risk"*.
- **Strict Word Budget:** Card subtitles and explanations stay under 4–6 words or get deleted in favor of a visual meter. Every label uses natural **sentence case** — never tracked-out `ALL CAPS` eyebrows or middle-dot metadata chains.

## Components

- **`TopTelemetryBar` (`app-shell`, `nav-pill-active`, `button-forest-active`):** `72px` header with animated Wise-lime wave orb, 5 plain-English navigation pills, `Pro` switch, `⌘K` trigger, and unified Balance/Wallet pill.
- **`BeginnerPickStage` & `ZoneCard` (`surface-card`, `zone-card-selected`, `badge-positive`):** Question headline, coin pills (`Solana`, `Bitcoin`, `Ethereum`), 1-line starter pills, 2×2 tappable zone cards (Range + Odds bar + `Win $XX` / `+ Pick`), and `LiveWinMapMotion`.
- **`AtomicExecutionTicket` (`surface-ticket`, `surface-well`, `button-primary-lime`):** Two-box Wise conversion calculator (*"You put in"* -> `53% win chance · 2.18x` -> *"You get back"*), `$10 / $25 / $50 / $100` pills, 2-chip trust strip, and morphing `#9FE870` `Lock in $25` CTA with expandable Pro details.
- **`AlphaScannerPanel`, `DuelVaultsPanel`, `WickBacktesterPanel`, `PortfolioPanel` (`badge-deal`, `badge-oracle`, `badge-danger`, `hairline-divider`):** Full-width Wise cards for mispriced deals, 1v1 friend challenges, animated leverage-vs-Contour safety replay, and 1-tap position cash-out / LP fee earning.
- **Top-Layer Modals (`floating-dialog`, `hairline-divider-strong`, `disabled-rule-token`, `caption-on-canvas`):** First-time Welcome popup (choosing `Simple` vs `Pro`, `Demo account` vs `Connect wallet`, and `Light / Dark / System` theme), Wallet, Network RPC, `⌘K` Command Palette, Custom Market Creator, Retina Share Card exporter, and mobile `vaul` checkout sheet.

## Do's and Don'ts

### Do
- Keep every consumer card down to 3 visual chunks (Range, Odds meter, Payout/Action) so normal users understand the page in under 3 seconds.
- Use `#9FE870` Wise Lime with `#163300` Deep Forest text (`10.0:1` contrast) for the single primary action on screen.
- Let `LiveWinMapMotion` and `SafetyReplayMotion` explain outcomes and zero-liquidation safety visually instead of paragraphs of text.
- Preserve 100% of real Solana Devnet `pm-AMM` atomic execution, Pyth `PriceUpdateV2` live feeds, and optional `Pro` curve/X-Ray tools.

### Don't
- Never show generic `#0B0D11` cold-grey panels, multi-pane resizable cockpit cages, or 3-curve options calculus charts on the default beginner screen; in Dark mode use warm Wise Forest-Obsidian (`#0F1410` / `#161D17`) surfaces exclusively.
- Never write paragraphs, Q&A walls, or quant jargon (*"Straddle"*, *"Condor"*, *"Volatility Strip"*, *"Arbitrage"*, *"cUSDC"*) in default consumer copy.
- Never use `JetBrains Mono` for regular prices/buttons, `< 13px` micro-text, `transition: all`, or unpaused auto-flashing effects.
