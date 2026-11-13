import type { NormalizedQuote } from "../types/domain";

export function formatPrice(price: number | null): string {
  if (price === null) {
    return "--";
  }

  const decimals = price < 10 ? 3 : 2;
  return price.toFixed(decimals);
}

export function formatChangePercent(value: number | null): string {
  if (value === null) {
    return "--";
  }

  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatTime(iso?: string): string {
  if (!iso) {
    return "--:--:--";
  }

  const timestamp = /^\d+$/.test(iso) ? Number(iso) : iso;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "--:--:--";
  }

  return date.toLocaleTimeString("zh-CN", { hour12: false });
}

export function formatQuoteAmplitude(quote?: Pick<NormalizedQuote, "high" | "low" | "previousClose">): string {
  const { high, low, previousClose } = quote ?? {};
  if (high == null || low == null || previousClose == null ||
    !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(previousClose) ||
    previousClose <= 0 || low <= 0 || high < low) return "--";
  return `${((high - low) / previousClose * 100).toFixed(2)}%`;
}
