import type { ChartLoadResult, IntradaySeries, StockIdentity } from "../../types/domain";
import { identityKey } from "./MarketDataService";

export type CardIntradayResult = { series: IntradaySeries | null; stale: boolean };
export class CardIntradayCache {
  private cache = new Map<string, { value: CardIntradayResult; fetched: number }>();
  private pending = new Map<string, Promise<CardIntradayResult>>();
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(private load: (input: StockIdentity) => Promise<ChartLoadResult>) {}
  get(input: StockIdentity): Promise<CardIntradayResult> {
    const key = identityKey(input), cached = this.cache.get(key);
    if (cached && Date.now() - cached.fetched < 30_000) return Promise.resolve(cached.value);
    const pending = this.pending.get(key);
    if (pending) return pending;
    const result = this.fetch(input, key).finally(() => this.pending.delete(key));
    this.pending.set(key, result);
    return result;
  }
  private async fetch(input: StockIdentity, key: string): Promise<CardIntradayResult> {
    await new Promise<void>(resolve => {
      const start = () => { this.active++; resolve(); };
      if (this.active < 3) start(); else this.queue.push(start);
    });
    try {
      let series: IntradaySeries | null = null;
      try { const result = await this.load(input); if (result.series?.kind === "intraday") series = result.series; } catch { /* Preserve cached data below. */ }
      const value = { series: series ?? this.cache.get(key)?.value.series ?? null, stale: !series };
      // Cache failures too, so quote polling cannot flood an unavailable endpoint.
      this.cache.delete(key);
      this.cache.set(key, { value, fetched: Date.now() });
      if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
      return value;
    } finally { this.active--; this.queue.shift()?.(); }
  }
}
