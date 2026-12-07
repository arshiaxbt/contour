/**
 * Institutional financial number formatting helpers.
 * Rules: never emit `-0.00`, `NaN`, `Infinity`, or scientific notation; preserve
 * dynamic asset precision and `tabular-nums` alignment.
 */
import type { SupportedAsset } from "./constants";

const INTL_INT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const INTL_DEC2 = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function clampNegZero(value: number, eps = 1e-9): number {
  if (!Number.isFinite(value)) return NaN;
  return Math.abs(value) < eps ? 0 : value;
}

export function fmtPrice(price: number | null | undefined, asset: SupportedAsset): string {
  if (price == null || !Number.isFinite(price)) return "--";
  const clean = clampNegZero(price);
  if (asset === "BTC") return `$${INTL_INT.format(Math.round(clean))}`;
  return `$${INTL_DEC2.format(clean)}`;
}

export function fmtUsd(
  value: number | null | undefined,
  decimals = 2,
): string {
  if (value == null || !Number.isFinite(value)) return "--";
  const clean = clampNegZero(value, Math.pow(10, -(decimals + 1)) * 0.5);
  const abs = Math.abs(clean);
  const sign = clean < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  if (decimals === 0) return `${sign}$${INTL_INT.format(Math.round(abs))}`;
  if (decimals === 2) return `${sign}$${INTL_DEC2.format(abs)}`;
  return `${sign}$${abs.toFixed(decimals)}`;
}

export function fmtSignedUsd(
  value: number | null | undefined,
  decimals = 2,
): string {
  if (value == null || !Number.isFinite(value)) return "--";
  const clean = clampNegZero(value, Math.pow(10, -(decimals + 1)) * 0.5);
  const sign = clean > 0 ? "+" : clean < 0 ? "-" : "";
  const abs = Math.abs(clean);
  if (decimals === 0) return `${sign}$${INTL_INT.format(Math.round(abs))}`;
  if (decimals === 2) return `${sign}$${INTL_DEC2.format(abs)}`;
  return `${sign}$${abs.toFixed(decimals)}`;
}

export function fmtPct(value: number | null | undefined, decimals = 1): string {
  if (value == null || !Number.isFinite(value)) return "--";
  const clean = clampNegZero(value, Math.pow(10, -(decimals + 1)) * 0.5);
  return `${clean.toFixed(decimals)}%`;
}

export function fmtSignedPct(value: number | null | undefined, decimals = 1): string {
  if (value == null || !Number.isFinite(value)) return "--";
  const clean = clampNegZero(value, Math.pow(10, -(decimals + 1)) * 0.5);
  const sign = clean > 0 ? "+" : clean < 0 ? "-" : "";
  return `${sign}${Math.abs(clean).toFixed(decimals)}%`;
}
