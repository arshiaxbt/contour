import React from "react";
import { ArrowRight, Check, ChevronDown, ExternalLink, ShieldCheck } from "lucide-react";
import { useTheme } from "../context/ThemeContext";
import { CryptoLogo, SocialBrandIcon } from "./CryptoLogo";

export interface GuidePanelProps {
  onStartPicking: () => void;
  onOpenSafety: () => void;
  onOpenDeals: () => void;
}

const ABOUT_FACTS = [
  { title: "$0 liquidations", sub: "Max loss = your stake" },
  { title: "1:1 USD pools", sub: "Non-custodial Solana" },
  { title: "24/7 cash-out", sub: "Exit anytime early" },
  { title: "Simple + Pro", sub: "2-tap zones or quant charts" },
] as const;

const COMPARISON_ROWS = [
  {
    topic: "Price crash",
    contour: "$0 liquidation",
    perps: "Wiped out (-9%)",
  },
  {
    topic: "Max loss",
    contour: "Your stake only",
    perps: "100% margin",
  },
  {
    topic: "Early exit",
    contour: "1 tap, 24/7",
    perps: "Order books",
  },
  {
    topic: "Setup",
    contour: "2 taps",
    perps: "Margin math",
  },
] as const;

const QUICK_ANSWERS = [
  {
    q: "Where do payouts come from?",
    a: "1:1 USD-backed Solana pools. Winning shares pay $1.00 at close.",
  },
  {
    q: "How are prices verified?",
    a: "Settled on-chain by live Pyth Network price feeds.",
  },
  {
    q: "Can I earn pool fees?",
    a: "Yes. Add funds in My Picks to earn 2% trade fees.",
  },
  {
    q: "What is Pro mode?",
    a: "Unlocks the payoff curve, 2D heatmap, live candles, and CU X-Ray.",
  },
  {
    q: "Why pm-AMM?",
    a: "Time-tapered pools lock fixed entry odds with 24/7 early cash-out.",
  },
] as const;

export function GuidePanel({ onStartPicking, onOpenSafety, onOpenDeals }: GuidePanelProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const activeZoneFill = isDark ? "#1C3118" : "#E2F6D5";
  const activeZoneStroke = isDark ? "#9FE870" : "#163300";
  const activeZoneInk = isDark ? "#EAF4E4" : "#163300";
  const idleTileFill = isDark ? "#161D17" : "#FFFFFF";
  const idleTileStroke = isDark ? "#2A372C" : "#D5D8D2";
  const idleTileInk = isDark ? "#B8C5BA" : "#454745";
  const primaryTileInk = isDark ? "#EAF4E4" : "#0E0F0C";
  const accentCurveStroke = isDark ? "#9FE870" : "#163300";

  return (
    <section
      data-testid="guide-panel"
      aria-label="How Contour works"
      className="@container w-full min-w-0 space-y-5"
    >
      {/* Section 1: Crisp Hero Card */}
      <div className="wise-card p-6 sm:p-7">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
            <CryptoLogo asset="SOL" size={18} />
            <CryptoLogo asset="BTC" size={18} />
            <CryptoLogo asset="ETH" size={18} />
            <span className="ml-0.5">Live on Solana Devnet</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8AD6A6] bg-[#DCF5E4] px-3 py-1 text-[14px] font-bold text-[#054D28]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>$0 liquidations</span>
          </span>
        </div>

        <h2 className="mt-3.5 font-display text-[28px] font-extrabold leading-tight tracking-[-0.025em] text-[#163300] sm:text-[32px]">
          How Contour works
        </h2>
        <p className="mt-1 text-[16px] font-medium text-[#454745]">
          Pick a price zone. Zero liquidations.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onStartPicking}
            className="wise-cta inline-flex min-h-[44px] items-center gap-2 px-5 text-[15px]"
          >
            <span>Make a pick</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenSafety}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#F3F5F1]"
          >
            <span>Crash replay</span>
          </button>

          <button
            type="button"
            onClick={onOpenDeals}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
          >
            <span>Best deals</span>
          </button>
        </div>
      </div>

      {/* Section 1B: Concise About Contour Card */}
      <div data-testid="guide-about-section" className="wise-card p-6">
        <h3 className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]">
          About Contour
        </h3>
        <p className="mt-1.5 max-w-[780px] text-[15px] font-medium leading-relaxed text-[#454745]">
          Contour turns crypto price predictions into zero-liquidation zone picks on Solana Devnet.
          Every pool is backed 1:1 in test USD on pm-AMM and settled by Pyth oracles.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3 @[760px]:grid-cols-4">
          {ABOUT_FACTS.map((fact) => (
            <div
              key={fact.title}
              className="rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] p-3.5"
            >
              <div className="font-display text-[17px] font-extrabold tracking-[-0.015em] text-[#163300]">
                {fact.title}
              </div>
              <div className="mt-0.5 text-[14px] font-medium text-[#454745]">{fact.sub}</div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <a
            href="https://x.com/contourmarkets"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3.5 text-[14px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
          >
            <SocialBrandIcon brand="x" size={14} />
            <span>Official X · @contourmarkets</span>
          </a>
          <a
            href="https://x.com/0xarshia"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-[#D5D8D2] bg-[#FFFFFF] px-3.5 text-[14px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
          >
            <SocialBrandIcon brand="x" size={14} />
            <span>Created by @0xarshia</span>
          </a>
        </div>
      </div>

      {/* Section 2: 3 Visual Step Cards */}
      <div className="grid grid-cols-1 gap-4 @[860px]:grid-cols-3">
        {/* Step 1: 1. Pick zones */}
        <article className="wise-card flex flex-col justify-between gap-3.5 p-5">
          <div className="overflow-hidden rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1] p-2.5">
            <svg
              viewBox="0 0 320 92"
              role="img"
              aria-label="Four price zones with Under $59 and Over $63 highlighted in Wise Lime at 2.18x payout"
              className="h-[88px] w-full select-none"
            >
              <g className="motion-safe:transition-transform motion-safe:duration-300">
                <rect
                  x="6"
                  y="12"
                  width="72"
                  height="68"
                  rx="12"
                  fill={activeZoneFill}
                  stroke={activeZoneStroke}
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
                  fill={activeZoneInk}
                  fontSize={14}
                  fontWeight={700}
                  fontFamily="'Inter', sans-serif"
                >
                  &lt;$59
                </text>
              </g>

              <g>
                <rect
                  x="84"
                  y="12"
                  width="72"
                  height="68"
                  rx="12"
                  fill={idleTileFill}
                  stroke={idleTileStroke}
                  strokeWidth="1.5"
                />
                <text
                  x="120"
                  y="52"
                  textAnchor="middle"
                  fill={idleTileInk}
                  fontSize={14}
                  fontWeight={600}
                  fontFamily="'Inter', sans-serif"
                >
                  $59-$61
                </text>
              </g>

              <g>
                <rect
                  x="162"
                  y="12"
                  width="72"
                  height="68"
                  rx="12"
                  fill={idleTileFill}
                  stroke={idleTileStroke}
                  strokeWidth="1.5"
                />
                <text
                  x="198"
                  y="52"
                  textAnchor="middle"
                  fill={idleTileInk}
                  fontSize={14}
                  fontWeight={600}
                  fontFamily="'Inter', sans-serif"
                >
                  $61-$63
                </text>
              </g>

              <g>
                <rect
                  x="240"
                  y="12"
                  width="74"
                  height="68"
                  rx="12"
                  fill={activeZoneFill}
                  stroke={activeZoneStroke}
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
                  fill={activeZoneInk}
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
              1. Pick zones
            </h3>
            <p className="mt-1 text-[15px] font-medium text-[#454745]">
              Tap one or more Friday price ranges.
            </p>
          </div>
        </article>

        {/* Step 2: 2. $0 liquidations */}
        <article className="wise-card flex flex-col justify-between gap-3.5 p-5">
          <div className="overflow-hidden rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1] p-2.5">
            <svg
              viewBox="0 0 320 92"
              role="img"
              aria-label="Sharp mid-week price dip bouncing back safely above a zero liquidation shield"
              className="h-[88px] w-full select-none"
            >
              <line
                x1="14"
                x2="306"
                y1="72"
                y2="72"
                stroke={isDark ? "#58705B" : "#163300"}
                strokeOpacity={isDark ? "0.65" : "0.28"}
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <path
                d="M 16 42 C 58 40, 88 68, 122 68 C 156 68, 188 24, 302 18"
                fill="none"
                stroke={accentCurveStroke}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx="122" cy="68" r="6" fill="#9FE870" stroke="#163300" strokeWidth="2.5" />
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
              2. $0 liquidations
            </h3>
            <p className="mt-1 text-[15px] font-medium text-[#454745]">
              Mid-week crashes never wipe you out.
            </p>
          </div>
        </article>

        {/* Step 3: 3. Cash out 24/7 */}
        <article className="wise-card flex flex-col justify-between gap-3.5 p-5">
          <div className="overflow-hidden rounded-[18px] border border-[#D5D8D2] bg-[#F3F5F1] p-2.5">
            <svg
              viewBox="0 0 320 92"
              role="img"
              aria-label="Wise conversion pill showing $25 turning into $54.43 instant payout"
              className="h-[88px] w-full select-none"
            >
              <rect
                x="12"
                y="22"
                width="104"
                height="48"
                rx="16"
                fill={idleTileFill}
                stroke={idleTileStroke}
                strokeWidth="1.5"
              />
              <text
                x="64"
                y="52"
                textAnchor="middle"
                fill={primaryTileInk}
                fontSize={18}
                fontWeight={800}
                fontFamily="'Inter Tight', 'Inter', sans-serif"
              >
                $25
              </text>
              <path
                d="M 128 46 L 164 46 M 156 39 L 165 46 L 156 53"
                fill="none"
                stroke={accentCurveStroke}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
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
              3. Cash out 24/7
            </h3>
            <p className="mt-1 text-[15px] font-medium text-[#454745]">
              Exit in 1 tap anytime before close.
            </p>
          </div>
        </article>
      </div>

      {/* Section 3: Side-by-Side Comparison (Contour vs Perps) */}
      <div className="wise-card overflow-hidden p-6">
        <h3 className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]">
          Contour vs Perps
        </h3>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[15px]">
            <caption className="sr-only">Comparison between Contour picks and perps</caption>
            <thead className="border-b border-[#D5D8D2] text-[14px] font-semibold text-[#454745]">
              <tr>
                <th scope="col" className="py-2.5 pr-4">
                  Feature
                </th>
                <th scope="col" className="px-4 py-2.5 text-[#163300]">
                  Contour
                </th>
                <th scope="col" className="py-2.5 pl-4">
                  Perps
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8EBE6]">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.topic}>
                  <td className="py-3 pr-4 font-semibold text-[#0E0F0C]">{row.topic}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8AD6A6] bg-[#DCF5E4] px-3 py-1 text-[14px] font-bold text-[#054D28]">
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{row.contour}</span>
                    </span>
                  </td>
                  <td className="py-3 pl-4 font-medium text-[#454745]">{row.perps}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 4: Quick Answers + On-Chain Stack */}
      <div className="grid grid-cols-1 items-start gap-5 @[900px]:grid-cols-12">
        {/* Quick Answers (7 Cols) */}
        <div className="wise-card p-6 @[900px]:col-span-7">
          <h3 className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]">
            Quick answers
          </h3>

          <div className="mt-3.5 space-y-2">
            {QUICK_ANSWERS.map((item, idx) => (
              <details
                key={item.q}
                open={idx === 0}
                className="group rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-3"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-bold text-[#163300] [&::-webkit-details-marker]:hidden">
                  <span>{item.q}</span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[#163300] transition-transform duration-200 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-2 text-[15px] font-medium text-[#454745]">{item.a}</p>
              </details>
            ))}
          </div>
        </div>

        {/* On-Chain Stack & Official Links (5 Cols) */}
        <div className="wise-card p-6 @[900px]:col-span-5">
          <h3 className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#163300]">
            On-chain stack
          </h3>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
              <CryptoLogo asset="SOL" size={18} />
              <span>Solana</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
              <CryptoLogo asset="USDC" size={18} />
              <span>USDC</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5D8D2] bg-[#F3F5F1] px-3 py-1 text-[14px] font-semibold text-[#163300]">
              <CryptoLogo asset="PYTH" size={18} />
              <span>Pyth</span>
            </span>
          </div>

          <div className="mt-4 space-y-2">
            <a
              href="https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[44px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-2.5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
            >
              <span className="inline-flex items-center gap-2.5">
                <SocialBrandIcon brand="solscan" size={20} />
                <span>pm-AMM on Solscan</span>
              </span>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
            </a>

            <a
              href="https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[44px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-2.5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
            >
              <span className="inline-flex items-center gap-2.5">
                <CryptoLogo asset="PYTH" size={20} />
                <span>Pyth Oracles</span>
              </span>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
            </a>

            <a
              href="https://github.com/arshiaxbt/contour"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[44px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-2.5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
            >
              <span className="inline-flex items-center gap-2.5">
                <SocialBrandIcon brand="github" size={20} />
                <span>GitHub</span>
              </span>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
            </a>

            <a
              href="https://x.com/contourmarkets"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[44px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-2.5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
            >
              <span className="inline-flex items-center gap-2.5">
                <SocialBrandIcon brand="x" size={18} />
                <span>X (@contourmarkets)</span>
              </span>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
            </a>

            <a
              href="https://x.com/0xarshia"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[44px] items-center justify-between gap-3 rounded-[16px] border border-[#D5D8D2] bg-[#F3F5F1] px-4 py-2.5 text-[15px] font-semibold text-[#163300] transition-colors hover:bg-[#E2F6D5]"
            >
              <span className="inline-flex items-center gap-2.5">
                <SocialBrandIcon brand="x" size={18} />
                <span>Creator (@0xarshia)</span>
              </span>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#454745]" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

export default GuidePanel;
