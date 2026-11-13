import { invoke } from "@tauri-apps/api/core";
import type { IntradaySeries, MarketProviderId, StockIdentity } from "../../types/domain";
import { canUseTauriTransport } from "./marketTransport";
import { getLocalDate } from "./barTime";
import { TradingSessionCalendarRegistry } from "./TradingSessionCalendar";

export interface IntradayPersistence {
  read(stock: StockIdentity, date: string): Promise<IntradaySeries | null>;
  save(series: IntradaySeries): Promise<IntradaySeries>;
}
export function nativeIntradayPersistence(providers: MarketProviderId[]): IntradayPersistence {
  const allowed: MarketProviderId[] = [...new Set(providers.filter(p => p === "sina" || p === "tencent"))];
  return {
    async read(stock, date) {
      if (!canUseTauriTransport() || !allowed.length) return null;
      const series = await invoke<IntradaySeries | null>("load_card_intraday_cache", { ...stock, tradingDate: date, providers: allowed });
      const zone = TradingSessionCalendarRegistry.getTimeZone(stock.market, stock.symbol);
      if (!series || !zone || series.market !== stock.market || series.symbol !== stock.symbol || series.tradingDate !== date
        || !allowed.includes(series.chartProviderId) || !series.points.length || series.points.some(p => !Number.isFinite(Date.parse(p.time)) || getLocalDate(new Date(p.time), zone) !== date)) return null;
      return series;
    },
    async save(series) {
      if (!canUseTauriTransport() || !allowed.includes(series.chartProviderId)) return series;
      return invoke<IntradaySeries>("save_card_intraday_cache", { series });
    },
  };
}
