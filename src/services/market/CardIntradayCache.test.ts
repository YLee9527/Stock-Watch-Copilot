import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CardIntradayCache } from "./CardIntradayCache";
import type { ChartLoadResult, IntradaySeries } from "../../types/domain";

const stock = { market: "SZ" as const, symbol: "002463" };
const series: IntradaySeries = { ...stock, kind: "intraday", providerSymbol: "sz002463", chartProviderId: "tencent", points: [], updatedAt: "", tradingDate: "2026-11-13", previousClose: 100 };
const response = (value: IntradaySeries | null): ChartLoadResult => ({ requestedChartProviderId: "sina", effectiveChartProviderId: "tencent", series: value, attempts: [] });
afterEach(() => vi.useRealTimers());
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-13T03:00:00Z")); });
it("deduplicates requests and retains the last line when refresh fails", async () => {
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
it("refreshes a successful intraday curve when the card quote refreshes", async () => {
  const loader = vi.fn().mockResolvedValue(response(series));
  const cache = new CardIntradayCache(loader);
  await cache.get(stock, "quote-1");
  await cache.get(stock, "quote-1");
  expect(loader).toHaveBeenCalledTimes(1);
  await cache.get(stock, "quote-2");
  expect(loader).toHaveBeenCalledTimes(2);
});
it("skips non-trading days and never describes a missing curve as stale cache", async () => {
  const loader = vi.fn().mockResolvedValue(response(null));
  const cache = new CardIntradayCache(loader);
  vi.setSystemTime(new Date("2026-11-14T03:00:00Z"));
  expect(await cache.get(stock)).toEqual({ series: null, stale: false });
  expect(loader).not.toHaveBeenCalled();
  vi.setSystemTime(new Date("2026-11-16T03:00:00Z"));
  expect(await cache.get(stock)).toEqual({ series: null, stale: false });
  expect(loader).toHaveBeenCalledTimes(1);
});
it("rejects yesterday's curve and freezes only a complete current-day closing curve", async () => {
  vi.setSystemTime(new Date("2026-11-13T08:00:00Z"));
  const complete = { ...series, points: [{ time: "2026-11-13T07:00:00Z", price: 82, averagePrice: null, volume: 1 }] };
  const loader = vi.fn().mockResolvedValueOnce(response({ ...complete, tradingDate: "2026-11-12" })).mockResolvedValueOnce(response(complete));
  const cache = new CardIntradayCache(loader);
  expect((await cache.get(stock)).series).toBeNull();
  vi.advanceTimersByTime(30_000);
  expect((await cache.get(stock)).series).toEqual(complete);
  vi.advanceTimersByTime(60_000);
  await cache.get(stock, "new-quote");
  expect(loader).toHaveBeenCalledTimes(2);
});
it("restores saved current-day data immediately and retains it through an offline restart", async () => {
  let saved: IntradaySeries | null = null;
  const persistence = { read: vi.fn(async () => saved), save: vi.fn(async (value: IntradaySeries) => { saved = value; return value; }) };
  const point = { time: "2026-11-13T01:30:00.000Z", price: 82, volume: 1, averagePrice: null };
  const current = { ...series, points: [point], updatedAt: point.time };
  const first = new CardIntradayCache(async () => response(current), persistence);
  await first.get(stock);
  expect(persistence.save).toHaveBeenCalledTimes(1);
  const offline = new CardIntradayCache(async () => { throw new Error("offline"); }, persistence);
  expect((await offline.restore(stock))?.series).toEqual(current);
  expect(await offline.get(stock)).toEqual({ series: current, stale: true });
  expect(persistence.save).toHaveBeenCalledTimes(1);
});
it("merges refreshed minutes and continues when disk writes fail", async () => {
  const early = { ...series, points: [{ time: "2026-11-13T01:30:00Z", price: 82, volume: 1, averagePrice: null }] };
  const late = { ...series, points: [{ time: "2026-11-13T01:31:00Z", price: 83, volume: 1, averagePrice: null }] };
  const persistence = { read: async () => early, save: async () => { throw new Error("disk full"); } };
  const cache = new CardIntradayCache(async () => response(late), persistence);
  expect((await cache.get(stock)).series?.points.map(p => p.price)).toEqual([82, 83]);
});
it("ignores saved data from another trading day", async () => {
  const persistence = { read: async () => ({ ...series, tradingDate: "2026-11-12" }), save: async (value: IntradaySeries) => value };
  const cache = new CardIntradayCache(async () => response(null), persistence);
  expect(await cache.restore(stock)).toBeNull();
  expect((await cache.get(stock)).series).toBeNull();
});
