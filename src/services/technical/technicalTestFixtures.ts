import type { KLinePoint, KLineSeries } from "../../types/domain";

export function makeSeries(count: number): KLineSeries {
  const points: KLinePoint[] = Array.from({ length: count }, (_, index) => {
    const center = 100 + index * 0.08 + Math.sin(index / 3) * 2.5;
    const open = center - Math.sin(index) * 0.4;
    const close = center + Math.cos(index) * 0.4;
    return {
      time: `2026-01-${String(Math.floor(index / 24) + 1).padStart(2, "0")} ${String(index % 24).padStart(2, "0")}:00:00`,
      open,
      high: Math.max(open, close) + 0.8,
      low: Math.min(open, close) - 0.8,
      close,
      volume: 100_000 + index * 1000
    };
  });
  return { kind: "kline", market: "SH", symbol: "600000", providerSymbol: "sh600000", chartProviderId: "sina", interval: "1d", points, updatedAt: "2026-01-01T00:00:00Z" };
}
