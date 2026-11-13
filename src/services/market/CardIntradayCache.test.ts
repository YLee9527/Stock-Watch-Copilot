import { afterEach, expect, it, vi } from "vitest";
import { CardIntradayCache } from "./CardIntradayCache";
import type { ChartLoadResult, IntradaySeries } from "../../types/domain";

const stock = { market: "SZ" as const, symbol: "002463" };
const series: IntradaySeries = { ...stock, kind: "intraday", providerSymbol: "sz002463", chartProviderId: "tencent", points: [], updatedAt: "", tradingDate: "2026-11-13", previousClose: 100 };
const response = (value: IntradaySeries | null): ChartLoadResult => ({ requestedChartProviderId: "sina", effectiveChartProviderId: "tencent", series: value, attempts: [] });
afterEach(() => vi.useRealTimers());
it("deduplicates requests and retains the last line when refresh fails", async () => {
  vi.useFakeTimers();
  const loader = vi.fn().mockResolvedValueOnce(response(series)).mockRejectedValueOnce(new Error("offline"));
  const cache = new CardIntradayCache(loader);
  const first = cache.get(stock);
  expect(cache.get(stock)).toBe(first);
  expect((await first).stale).toBe(false);
  await cache.get(stock);
  expect(loader).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(30_000);
  expect(await cache.get(stock)).toEqual({ series, stale: true });
  await cache.get(stock);
  expect(loader).toHaveBeenCalledTimes(2);
});
it("bounds requests to three concurrent symbols", async () => {
  let active = 0, peak = 0;
  const loader = async () => {
    active++; peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    return response(null);
  };
  const cache = new CardIntradayCache(loader);
  await Promise.all(Array.from({ length: 10 }, (_, i) => cache.get({ ...stock, symbol: String(i) })));
  expect(peak).toBe(3);
});
