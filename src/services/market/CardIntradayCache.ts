import type { ChartLoadResult, IntradaySeries, StockIdentity } from "../../types/domain";
import { identityKey } from "./MarketDataService";
import { cardIntradaySession, completeIntraday } from "./cardIntradaySession";
import type { IntradayPersistence } from "./IntradayPersistence";

export type CardIntradayResult = { series: IntradaySeries | null; stale: boolean };
export class CardIntradayCache {
  private cache = new Map<string, { value: CardIntradayResult; fetched: number; token?: string }>();
  private pending = new Map<string, Promise<CardIntradayResult>>();
  private queue: (() => void)[] = [];
  private active = 0;
  private restoring = new Map<string, Promise<CardIntradayResult | null>>();
  constructor(private load: (input: StockIdentity) => Promise<ChartLoadResult>, private persistence?: IntradayPersistence) {}
  async restore(input: StockIdentity): Promise<CardIntradayResult | null> {
    const key = identityKey(input), session = cardIntradaySession(input), existing = this.cache.get(key);
    if (session.phase === "nonTrading" || session.phase === "beforeOpen") return null;
    if (existing && (!existing.value.series || existing.value.series.tradingDate === session.date)) return existing.value;
    if (!this.persistence) return null;
    const restoreKey = `${key}:${session.date}`;
    const pending = this.restoring.get(restoreKey);
    if (pending) return pending;
    const task = (async () => {
      try {
        const series = await this.persistence!.read(input, session.date);
        if (series?.tradingDate === cardIntradaySession(input).date && series.market === input.market && series.symbol === input.symbol
          && this.cache.get(key)?.value.series?.tradingDate !== series.tradingDate) {
          this.cache.set(key, { value: { series, stale: false }, fetched: 0 });
          if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
        }
      } catch { /* Disk failures must not prevent network refresh. */ }
      const current = this.cache.get(key)?.value;
      return current?.series?.tradingDate === session.date ? current : null;
    })().finally(() => this.restoring.delete(restoreKey));
    this.restoring.set(restoreKey, task);
    return task;
  }
  get(input: StockIdentity, refreshToken?: string): Promise<CardIntradayResult> {
    const key = identityKey(input), cached = this.cache.get(key);
    const session = cardIntradaySession(input);
    if (session.phase === "nonTrading" || session.phase === "beforeOpen") return Promise.resolve({ series: null, stale: false });
    const sameDate = !cached?.value.series || cached.value.series.tradingDate === session.date;
    if (cached && sameDate && (completeIntraday(cached.value.series, session) ||
      (Date.now() - cached.fetched < 30_000 && (session.phase !== "trading" || cached.value.stale || !cached.value.series || !refreshToken || cached.token === refreshToken)))) return Promise.resolve(cached.value);
    const pending = this.pending.get(key);
    if (pending) return pending;
    const result = this.fetch(input, key, refreshToken).finally(() => this.pending.delete(key));
    this.pending.set(key, result);
    return result;
  }
  private async fetch(input: StockIdentity, key: string, token?: string): Promise<CardIntradayResult> {
    await new Promise<void>(resolve => {
      const start = () => { this.active++; resolve(); };
      if (this.active < 3) start(); else this.queue.push(start);
    });
    try {
      await this.restore(input);
      let series: IntradaySeries | null = null;
      try { const result = await this.load(input); if (result.series?.kind === "intraday") series = result.series; } catch { /* Preserve cached data below. */ }
      const session = cardIntradaySession(input);
      if (series?.tradingDate !== session.date) series = null;
      const previous = this.cache.get(key)?.value.series;
      if (series && previous?.tradingDate === series.tradingDate && previous.chartProviderId === series.chartProviderId) {
        const points = [...new Map([...previous.points, ...series.points].map(p => [p.time, p])).values()].sort((a, b) => a.time.localeCompare(b.time));
        series = { ...series, points, updatedAt: points.at(-1)?.time ?? series.updatedAt };
      }
      if (series && this.persistence) {
        try { series = await this.persistence.save(series); } catch { /* Retain valid in-memory data if saving fails. */ }
      }
      const retained = series ?? (previous?.tradingDate === session.date ? previous : null);
      const value = { series: retained, stale: !series && !!retained };
      // Cache failures too, so quote polling cannot flood an unavailable endpoint.
      this.cache.delete(key);
      this.cache.set(key, { value, fetched: Date.now(), token });
      if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
      return value;
    } finally { this.active--; this.queue.shift()?.(); }
  }
}
