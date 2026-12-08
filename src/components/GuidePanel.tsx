import React from "react";
import { ArrowRight, Check, ChevronDown, ExternalLink, ShieldCheck } from "lucide-react";
import { CryptoLogo, SocialBrandIcon } from "./CryptoLogo";

export interface GuidePanelProps {
  onStartPicking: () => void;
  onOpenSafety: () => void;
  onOpenDeals: () => void;
}

const COMPARISON_ROWS = [
  {
    topic: "Sudden price crash",
    contour: "Protected ($0 liquidation)",
    perps: "Wiped out at -9% (10x)",
  },
  {
    topic: "Worst possible outcome",
    contour: "Capped at what you put in",
    perps: "100% margin loss + fees",
  },
  {
    topic: "Exit before close",
    contour: "1 tap, 24/7 pool liquidity",
    perps: "Funding drag & order books",
  },
  {
    topic: "Learning curve",
    contour: "Tap zones in 5 seconds",
    perps: "Margin ratios & complex math",
  },
] as const;

const QUICK_ANSWERS = [
  {
    q: "Where do payouts come from?",
    a: "Every pick trades directly against automated Solana liquidity pools backed 1:1 by USD collateral. Winning zone shares pay $1.00 each at close.",
  },
  {
    q: "How are final prices verified?",
    a: "Markets settle on-chain using live Pyth Network price feeds on Solana, with public transaction receipts on Solscan.",
  },
  {
    q: "Can I earn fees as a liquidity provider?",
    a: "Yes. Open My Picks and add funds to any zone pool to earn trading fees while automatic time-taper protects against late swings.",
  },
  {
    q: "What does the Pro switch unlock?",
    a: "Flipping Pro reveals the interactive payoff curve, 2D time heatmap, Equalize and Best odds optimizers, live candles, and Solana compute X-Ray.",
  },
  {
    q: "Why pm-AMM instead of order books, standard AMMs, LMSR, or parimutuel pools?",
    a: "Order books go thin across 4 short-expiry price zones; x*y=k AMMs drain LPs near close; LMSR needs subsidized market makers; parimutuel pools lock your money with unknown final odds and no early exit. Paradigm's pm-AMM tapers active depth by sqrt(T-t) for uniform LP risk, deterministic odds upfront, and 1-tap early cash-out 24/7.",
  },
] as const;

export function GuidePanel({ onStartPicking, onOpenSafety, onOpenDeals }: GuidePanelProps) {
  return (
    <section
      data-testid="guide-panel"
      aria-label="How Contour works"
      className="@container w-full min-w-0 space-y-6"
    >
      {/* Section 1: Crisp Hero Card */}
      <div className="wise-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
            <CryptoLogo asset="SOL" size={18} />
            <CryptoLogo asset="BTC" size={18} />
            <CryptoLogo asset="ETH" size={18} />
            <span className="ml-0.5">Live on Solana</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8AD6A6] bg-[#DCF5E4] px-3 py-1 text-[14px] font-bold text-[#054D28]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Zero liquidations</span>
          </span>
        </div>

        <h2 className="mt-4 font-display text-[30px] font-extrabold leading-tight tracking-[-0.025em] text-[#163300] sm:text-[34px]">
          How Contour works
        </h2>
        <p className="mt-2 max-w-[640px] text-[16px] font-medium leading-relaxed text-[#454745]">
          Pick where Solana, Bitcoin, or Ethereum lands next. Clear payouts, instant cash-out, and
          zero liquidations.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onStartPicking}
            className="wise-cta inline-flex min-h-[46px] items-center gap-2 px-6 text-[15px]"
          >
            <span>Make a pick</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenSafety}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#F3F5F1]"
          >
            <span>Watch crash replay</span>
          </button>

          <button
            type="button"
            onClick={onOpenDeals}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
          >
            <span>Find best deals</span>
          </button>
        </div>
      </div>

      {/* Section 2: 3 Visual Step Cards */}
      <div className="grid grid-cols-1 gap-4 @[860px]:grid-cols-3">
        {/* Step 1: Tap price zones */}
        <article className="wise-card flex flex-col justify-between gap-4 p-5">
          <div className="overflow-hidden rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1] p-2.5">
            <svg
              viewBox="0 0 320 92"
              role="img"
              aria-label="Four price zones with Under $59 and Over $63 highlighted in Wise Lime at 2.18x payout"
              className="h-[88px] w-full select-none"
            >
              {/* Zone 1: Active Wing */}
              <g className="motion-safe:transition-transform motion-safe:duration-300">
                <rect
                  x="6"
                  y="12"
                  width="72"
                  height="68"
                  rx="12"
                  fill="#E2F6D5"
                  stroke="#163300"
                  strokeWidth="2"
                />
                <rect x="14" y="20" width="56" height="20" rx="10" fill="#9FE870" />
                <text
                  x="42"
                  y="34"
                  textAnchor="middle"
                  fill="#163300"
                  fontSize={14}
                  fontWeight={800}
                  fontFamily="'Inter Tight', 'Inter', sans-serif"
                >
                  2.18x
                </text>
                <text
                  x="42"
                  y="62"
                  textAnchor="middle"
                  fill="#163300"
                  fontSize={14}
                  fontWeight={700}
                  fontFamily="'Inter', sans-serif"
                >
                  &lt;$59
                </text>
              </g>

              {/* Zone 2: Unselected */}
              <g>
                <rect
                  x="84"
                  y="12"
                  width="72"
                  height="68"
                  rx="12"
                  fill="#FFFFFF"
                  stroke="#D5D8D2"
                  strokeWidth="1.5"
                />
                <text
                  x="120"
                  y="52"
                  textAnchor="middle"
                  fill="#454745"
                  fontSize={14}
                  fontWeight={600}
                  fontFamily="'Inter', sans-serif"
                >
                  $59-$61
                </text>
              </g>

              {/* Zone 3: Unselected */}
              <g>
                <rect
                  x="162"
                  y="12"
                  width="72"
                  height="68"
                  rx="12"
                  fill="#FFFFFF"
                  stroke="#D5D8D2"
                  strokeWidth="1.5"
                />
                <text
                  x="198"
                  y="52"
                  textAnchor="middle"
                  fill="#454745"
                  fontSize={14}
                  fontWeight={600}
                  fontFamily="'Inter', sans-serif"
                >
                  $61-$63
                </text>
              </g>

              {/* Zone 4: Active Wing */}
              <g>
                <rect
                  x="240"
                  y="12"
                  width="74"
                  height="68"
                  rx="12"
                  fill="#E2F6D5"
                  stroke="#163300"
                  strokeWidth="2"
                />
                <rect x="249" y="20" width="56" height="20" rx="10" fill="#9FE870" />
                <text
                  x="277"
                  y="34"
                  textAnchor="middle"
                  fill="#163300"
                  fontSize={14}
                  fontWeight={800}
                  fontFamily="'Inter Tight', 'Inter', sans-serif"
                >
                  2.18x
                </text>
                <text
                  x="277"
                  y="62"
                  textAnchor="middle"
                  fill="#163300"
                  fontSize={14}
                  fontWeight={700}
                  fontFamily="'Inter', sans-serif"
                >
                  &gt;$63
                </text>
              </g>
            </svg>
          </div>

          <div>
            <h3 className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-[#163300]">
              1. Tap price zones
            </h3>
            <p className="mt-1.5 text-[15px] font-medium leading-snug text-[#454745]">
              Pick one zone or combine several for a big move, calm week, rally, or drop.
            </p>
          </div>
        </article>

        {/* Step 2: Never get liquidated */}
        <article className="wise-card flex flex-col justify-between gap-4 p-5">
          <div className="overflow-hidden rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1] p-2.5">
            <svg
              viewBox="0 0 320 92"
              role="img"
              aria-label="Sharp mid-week price dip bouncing back safely above a zero liquidation shield"
              className="h-[88px] w-full select-none"
            >
              {/* Safety Floor Line */}
              <line
                x1="14"
                x2="306"
                y1="72"
                y2="72"
                stroke="#163300"
                strokeOpacity="0.28"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />

              {/* Rebounding Dip Trajectory */}
              <path
                d="M 16 42 C 58 40, 88 68, 122 68 C 156 68, 188 24, 302 18"
                fill="none"
                stroke="#163300"
                strokeWidth="3"
                strokeLinecap="round"
              />

              {/* Bounce Point Marker */}
              <circle cx="122" cy="68" r="6" fill="#9FE870" stroke="#163300" strokeWidth="2.5" />

              {/* Shield Badge */}
              <rect
                x="148"
                y="44"
                width="154"
                height="30"
                rx="15"
                fill="#9FE870"
                stroke="#163300"
                strokeWidth="1.5"
              />
              <text
                x="225"
                y="64"
                textAnchor="middle"
                fill="#163300"
                fontSize={14}
                fontWeight={800}
                fontFamily="'Inter Tight', 'Inter', sans-serif"
              >
                $0 liquidation
              </text>
            </svg>
          </div>

          <div>
            <h3 className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-[#163300]">
              2. Never get liquidated
            </h3>
            <p className="mt-1.5 text-[15px] font-medium leading-snug text-[#454745]">
              Sudden mid-week crashes cannot wipe you out early because max risk is capped upfront.
            </p>
          </div>
        </article>

        {/* Step 3: Cash out anytime */}
        <article className="wise-card flex flex-col justify-between gap-4 p-5">
          <div className="overflow-hidden rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1] p-2.5">
            <svg
              viewBox="0 0 320 92"
              role="img"
              aria-label="Wise conversion pill showing $25 turning into $54.43 instant payout"
              className="h-[88px] w-full select-none"
            >
              {/* Put In Pill */}
              <rect
                x="12"
                y="22"
                width="104"
                height="48"
                rx="16"
                fill="#FFFFFF"
                stroke="#D5D8D2"
                strokeWidth="1.5"
              />
              <text
                x="64"
                y="52"
                textAnchor="middle"
                fill="#0E0F0C"
                fontSize={18}
                fontWeight={800}
                fontFamily="'Inter Tight', 'Inter', sans-serif"
              >
                $25
              </text>

              {/* Arrow Connector */}
              <path
                d="M 128 46 L 164 46 M 156 39 L 165 46 L 156 53"
                fill="none"
                stroke="#163300"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Get Back Pill */}
              <rect
                x="176"
                y="22"
                width="132"
                height="48"
                rx="16"
                fill="#9FE870"
                stroke="#163300"
                strokeWidth="2"
              />
              <text
                x="242"
                y="52"
                textAnchor="middle"
                fill="#163300"
                fontSize={18}
                fontWeight={800}
                fontFamily="'Inter Tight', 'Inter', sans-serif"
              >
                $54.43
              </text>
            </svg>
          </div>

          <div>
            <h3 className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-[#163300]">
              3. Cash out anytime
            </h3>
            <p className="mt-1.5 text-[15px] font-medium leading-snug text-[#454745]">
              Sell early in one tap whenever odds move your way, or collect automatically at close.
            </p>
          </div>
        </article>
      </div>

      {/* Section 3: Side-by-Side Comparison (Contour vs Leverage Perps) */}
      <div className="wise-card overflow-hidden p-6">
        <h3 className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]">
          Contour vs leverage trading
        </h3>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[15px]">
            <caption className="sr-only">
              Side-by-side comparison between Contour picks and leveraged perpetual futures
            </caption>
            <thead className="border-b border-[#D5D8D2] text-[14px] font-semibold text-[#454745]">
              <tr>
                <th scope="col" className="py-3 pr-4">
                  Situation
                </th>
                <th scope="col" className="px-4 py-3 text-[#163300]">
                  Contour
                </th>
                <th scope="col" className="py-3 pl-4">
                  Leverage perps
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8EBE6]">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.topic}>
                  <td className="py-3.5 pr-4 font-semibold text-[#0E0F0C]">{row.topic}</td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8AD6A6] bg-[#DCF5E4] px-3 py-1 text-[14px] font-bold text-[#054D28]">
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{row.contour}</span>
                    </span>
                  </td>
                  <td className="py-3.5 pl-4 font-medium text-[#454745]">{row.perps}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 4: Quick Answers + Verified On-Chain Stack & Links */}
      <div className="grid grid-cols-1 gap-5 @[900px]:grid-cols-12">
        {/* Quick Answers (7 Cols) */}
        <div className="wise-card p-6 @[900px]:col-span-7">
          <h3 className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]">
            Quick answers
          </h3>

          <div className="mt-4 space-y-2.5">
            {QUICK_ANSWERS.map((item, idx) => (
              <details
                key={item.q}
                open={idx === 0}
                className="group rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-3.5"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-bold text-[#163300] [&::-webkit-details-marker]:hidden">
                  <span>{item.q}</span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[#163300] transition-transform duration-200 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-2.5 text-[15px] font-medium leading-relaxed text-[#454745]">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </div>

        {/* Verified Solana Stack & Official Links (5 Cols) */}
        <div className="wise-card flex flex-col justify-between p-6 @[900px]:col-span-5">
          <div>
            <h3 className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]">
              Verified on-chain stack
            </h3>
            <p className="mt-1.5 text-[15px] font-medium text-[#454745]">
              100% non-custodial Solana smart contracts and live oracle settlement.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1.5 text-[14px] font-semibold text-[#163300]">
                <CryptoLogo asset="SOL" size={18} />
                <span>Solana</span>
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1.5 text-[14px] font-semibold text-[#163300]">
                <CryptoLogo asset="USDC" size={18} />
                <span>USD Collateral</span>
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1.5 text-[14px] font-semibold text-[#163300]">
                <CryptoLogo asset="PYTH" size={18} />
                <span>Pyth Oracles</span>
              </span>
            </div>

            <div className="mt-5 space-y-2.5">
              <a
                href="https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet"
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[48px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-3 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <CryptoLogo asset="SOL" size={20} />
                  <span>pm-AMM Contract</span>
                </span>
                <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
              </a>

              <a
                href="https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet"
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[48px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-3 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <CryptoLogo asset="PYTH" size={20} />
                  <span>Pyth Live Oracles</span>
                </span>
                <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
              </a>

              <a
                href="https://github.com/arshiaxbt/contour"
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[48px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-3 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <SocialBrandIcon brand="github" size={20} />
                  <span>GitHub &amp; Docs</span>
                </span>
                <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
              </a>

              <a
                href="https://x.com/0xarshia"
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[48px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-3 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <SocialBrandIcon brand="x" size={18} />
                  <span>X (@0xarshia)</span>
                </span>
                <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default GuidePanel;
