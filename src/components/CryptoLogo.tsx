import React, { useId } from "react";
import type { SupportedAsset } from "../lib/constants";

export type CryptoTokenSymbol = SupportedAsset | "USDC" | "PYTH" | "HYPE";

export interface CryptoLogoProps {
  asset: CryptoTokenSymbol;
  size?: number;
  className?: string;
}

/**
 * Official full-color brand vector medallions for Solana (SOL), Bitcoin (BTC),
 * Ethereum (ETH), USD Coin (USDC), Pyth Network (PYTH), and Hyperliquid (HYPE).
 */
export function CryptoLogo({ asset, size = 24, className = "" }: CryptoLogoProps) {
  const uid = useId().replace(/:/g, "");

  if (asset === "SOL") {
    const gradId = `sol-grad-${uid}`;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-crypto-logo="SOL"
        className={`shrink-0 ${className}`}
      >
        <defs>
          <linearGradient id={gradId} x1="7.2" y1="24.4" x2="24.8" y2="7.6" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9945FF" />
            <stop offset="35%" stopColor="#7967EE" />
            <stop offset="68%" stopColor="#38B7CB" />
            <stop offset="100%" stopColor="#14F195" />
          </linearGradient>
        </defs>
        <circle cx="16" cy="16" r="16" fill="#0E1116" />
        {/* Top bar (slants right) */}
        <path
          d="M10.25 8.8h13.5c.44 0 .66.53.35.84l-2.25 2.26a.78.78 0 0 1-.55.23H7.8c-.44 0-.66-.53-.35-.84l2.25-2.26a.78.78 0 0 1 .55-.23Z"
          fill={`url(#${gradId})`}
        />
        {/* Middle bar (slants left) */}
        <path
          d="M7.8 14.34h13.5c.2 0 .4.08.55.23l2.25 2.26c.31.31.09.84-.35.84H10.25a.78.78 0 0 1-.55-.23L7.45 15.18c-.31-.31-.09-.84.35-.84Z"
          fill={`url(#${gradId})`}
        />
        {/* Bottom bar (slants right) */}
        <path
          d="M10.25 19.87h13.5c.44 0 .66.53.35.84l-2.25 2.26a.78.78 0 0 1-.55.23H7.8c-.44 0-.66-.53-.35-.84l2.25-2.26a.78.78 0 0 1 .55-.23Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  if (asset === "BTC") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-crypto-logo="BTC"
        className={`shrink-0 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#F7931A" />
        <path
          fill="#FFFFFF"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M22.48 13.86c.3-2.02-1.24-3.11-3.34-3.84l.68-2.74-1.67-.41-.66 2.66c-.44-.11-.89-.21-1.34-.31l.67-2.68-1.67-.41-.68 2.73c-.36-.08-.72-.16-1.07-.25l-2.3-.58-.44 1.78s1.24.28 1.21.3c.68.17.8.62.78.97l-.78 3.14c.05.01.11.03.18.06l-.18-.05-1.1 4.41c-.08.21-.29.52-.77.4.02.02-1.21-.3-1.21-.3l-.83 1.91 2.17.54c.4.1.8.21 1.19.31l-.69 2.77 1.67.42.68-2.74c.46.12.9.24 1.34.35l-.68 2.72 1.67.42.69-2.76c2.85.54 4.99.32 5.89-2.25.73-2.07-.04-3.27-1.54-4.05 1.09-.25 1.92-.97 2.14-2.45Zm-3.83 5.37c-.52 2.08-4.02.95-5.16.67l.92-3.69c1.14.28 4.78.85 4.24 3.02Zm.52-5.4c-.47 1.89-3.39.93-4.34.69l.83-3.34c.95.24 4.01.68 3.51 2.65Z"
        />
      </svg>
    );
  }

  if (asset === "ETH") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-crypto-logo="ETH"
        className={`shrink-0 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#627EEA" />
        {/* Official 6-facet Ethereum crystal */}
        <path d="M16 5.4L9.5 16.2L16 13.3V5.4Z" fill="#FFFFFF" />
        <path d="M16 5.4L22.5 16.2L16 13.3V5.4Z" fill="#FFFFFF" fillOpacity="0.68" />
        <path d="M16 13.3L9.5 16.2L16 20.05V13.3Z" fill="#FFFFFF" fillOpacity="0.85" />
        <path d="M16 13.3L22.5 16.2L16 20.05V13.3Z" fill="#FFFFFF" fillOpacity="0.46" />
        <path d="M16 21.35L9.5 17.5L16 26.6V21.35Z" fill="#FFFFFF" />
        <path d="M16 21.35L22.5 17.5L16 26.6V21.35Z" fill="#FFFFFF" fillOpacity="0.68" />
      </svg>
    );
  }

  if (asset === "USDC") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-crypto-logo="USDC"
        className={`shrink-0 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#2775CA" />
        {/* Left & Right official Circle USDC arcs */}
        <path
          d="M12.2 7.4A9.4 9.4 0 0 0 12.2 24.6M19.8 7.4A9.4 9.4 0 0 1 19.8 24.6"
          stroke="#FFFFFF"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        {/* Crisp central USD dollar emblem */}
        <path
          d="M16 9.6v12.8M18.6 12.7c0-1.15-1.16-1.95-2.6-1.95-1.48 0-2.55.76-2.55 1.88 0 1.24 1.2 1.62 2.66 1.98 1.5.37 2.69.82 2.69 2.15 0 1.26-1.15 2.08-2.8 2.08-1.56 0-2.75-.78-2.85-2.02"
          stroke="#FFFFFF"
          strokeWidth="2.05"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (asset === "PYTH") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-crypto-logo="PYTH"
        className={`shrink-0 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#7142CF" />
        {/* Official Pyth concentric twin-ribbon P crest */}
        <path
          d="M9.4 20.6V14.4a6.8 6.8 0 1 1 6.8 6.8h-1.4v-2.4h1.4a4.4 4.4 0 1 0-4.4-4.4v8.6L9.4 20.6Z"
          fill="#FFFFFF"
        />
        <path
          d="M13.1 24.4v-10a3.1 3.1 0 1 1 3.1 3.1h-.7v-2.2h.7a.9.9 0 1 0-.9-.9v12.2l-2.2-2.2Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      data-crypto-logo="HYPE"
      className={`shrink-0 ${className}`}
    >
      <circle cx="16" cy="16" r="16" fill="#0F2922" />
      <path
        d="M10.5 16c0-3.1 2.1-5.2 4.2-5.2 1.6 0 2.5 1.2 3.3 1.2.9 0 1.6-.9 2.7-.9 1.4 0 2.3 1.7 2.3 4.9s-.9 4.9-2.3 4.9c-1.1 0-1.8-.9-2.7-.9-.8 0-1.7 1.2-3.3 1.2-2.1 0-4.2-2.1-4.2-5.2Z"
        fill="#50D2C1"
      />
    </svg>
  );
}

/**
 * Resolve asset symbol from loose text ("Solana", "BTC Dec 16", "ETH", etc.)
 */
export function inferCryptoAsset(text: string | null | undefined): SupportedAsset {
  const s = (text || "").toUpperCase();
  if (s.includes("BTC") || s.includes("BITCOIN")) return "BTC";
  if (s.includes("ETH") || s.includes("ETHEREUM")) return "ETH";
  return "SOL";
}

/**
 * Draw authentic Solana, Bitcoin, or Ethereum vector logo onto HTML5 2D <canvas>
 * (used by StrategyShareCardModal 2x Retina card exporter).
 */
export function drawCryptoLogoOnCanvas(
  ctx: CanvasRenderingContext2D,
  asset: SupportedAsset,
  cx: number,
  cy: number,
  radius: number,
): void {
  ctx.save();
  const scale = radius / 16;
  ctx.translate(cx - 16 * scale, cy - 16 * scale);
  ctx.scale(scale, scale);

  if (asset === "SOL") {
    ctx.beginPath();
    ctx.arc(16, 16, 16, 0, Math.PI * 2);
    ctx.fillStyle = "#0E1116";
    ctx.fill();

    const grad = ctx.createLinearGradient(7.2, 24.4, 24.8, 7.6);
    grad.addColorStop(0, "#9945FF");
    grad.addColorStop(0.35, "#7967EE");
    grad.addColorStop(0.68, "#38B7CB");
    grad.addColorStop(1, "#14F195");
    ctx.fillStyle = grad;

    const drawParallelogram = (
      x1: number,
      yTop: number,
      x2: number,
      x3: number,
      yBot: number,
      x4: number,
    ) => {
      ctx.beginPath();
      ctx.moveTo(x1, yTop);
      ctx.lineTo(x2, yTop);
      ctx.lineTo(x3, yBot);
      ctx.lineTo(x4, yBot);
      ctx.closePath();
      ctx.fill();
    };

    drawParallelogram(10.1, 8.8, 24.1, 21.5, 12.1, 7.5);
    drawParallelogram(7.5, 14.35, 21.5, 24.1, 17.65, 10.1);
    drawParallelogram(10.1, 19.9, 24.1, 21.5, 23.2, 7.5);
  } else if (asset === "BTC") {
    ctx.beginPath();
    ctx.arc(16, 16, 16, 0, Math.PI * 2);
    ctx.fillStyle = "#F7931A";
    ctx.fill();

    ctx.translate(16, 16);
    ctx.rotate((14 * Math.PI) / 180);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 18px 'Inter Tight', 'Inter', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("₿", 0, 1);
  } else {
    ctx.beginPath();
    ctx.arc(16, 16, 16, 0, Math.PI * 2);
    ctx.fillStyle = "#627EEA";
    ctx.fill();

    const poly = (pts: Array<[number, number]>, alpha: number) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.fill();
    };
    poly([[16, 5.4], [9.5, 16.2], [16, 13.3]], 1);
    poly([[16, 5.4], [22.5, 16.2], [16, 13.3]], 0.68);
    poly([[16, 13.3], [9.5, 16.2], [16, 20.05]], 0.85);
    poly([[16, 13.3], [22.5, 16.2], [16, 20.05]], 0.46);
    poly([[16, 21.35], [9.5, 17.5], [16, 26.6]], 1);
    poly([[16, 21.35], [22.5, 17.5], [16, 26.6]], 0.68);
  }

  ctx.restore();
}

export type SocialBrandId = "x" | "github" | "docs" | "solscan" | "helius";

export function SocialBrandIcon({
  brand,
  size = 18,
  className = "",
}: {
  brand: SocialBrandId;
  size?: number;
  className?: string;
}) {
  if (brand === "x") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    );
  }

  if (brand === "github") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
        />
      </svg>
    );
  }

  if (brand === "solscan") {
    // Official Solscan mark: Mint-Teal (#00E4B2) broken 315-deg outer ring + Purple (#C548E8) center orb
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-brand-logo="solscan"
        className={`shrink-0 ${className}`}
      >
        <path
          d="M27.6 22.1A13.2 13.2 0 1 0 22.1 27.6l-3.25-3.25a8.7 8.7 0 1 1 5.5-5.5l3.25 3.25Z"
          fill="#00D9A7"
        />
        <circle cx="16" cy="16" r="5.5" fill="#C44AE8" />
      </svg>
    );
  }

  if (brand === "helius") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-brand-logo="helius"
        className={`shrink-0 ${className}`}
      >
        <circle cx="16" cy="16" r="15" fill="#FFF1EE" />
        <circle cx="16" cy="16" r="6.4" stroke="#E84125" strokeWidth="3.2" />
        <path
          d="M16 3.2 18.6 7.8h-5.2L16 3.2Zm9.8 3.9-.8 5.2-3.9-3.4 4.7-1.8Zm3 9.9-4.7 2.4-.5-5.1 5.2 2.7Zm-4.2 9.4-4.9-1.5 3.6-3.7 1.3 5.2ZM16 28.8l-2.6-4.6h5.2L16 28.8Zm-8.6-2.4 1.3-5.2 3.6 3.7-4.9 1.5ZM3.2 17l5.2-2.7-.5 5.1L3.2 17Zm3-9.9 4.7 1.8-3.9 3.4-.8-5.2Z"
          fill="#E84125"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a2.5 2.5 0 0 1 0-5H20" />
    </svg>
  );
}
