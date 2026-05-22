import type { KLine, Quote } from "../domain/types";
import { quotes as mockQuotes } from "../mocks/marketMock";
import type { MarketDataProvider, ProviderHealth } from "./marketDataProvider";

function toQuote(item: (typeof mockQuotes)[number]): Quote {
  const previousClose = item.price / (1 + item.changePercent / 100);

  return {
    symbol: item.symbol,
    name: item.name,
    price: item.price,
    open: previousClose * 1.01,
    prevClose: previousClose,
    high: item.price * 1.012,
    low: previousClose * 0.985,
    volumeShares: 12_000_000,
    amount: Number(item.amountText.replace(/[^0-9.]/g, "")) * 100_000_000,
    change: item.price - previousClose,
    changePercent: item.changePercent,
    tradeDate: "2026-05-22",
    tradeTime: item.updatedAt,
    providerId: "mock",
    receivedAt: new Date().toISOString(),
  };
}

export class MockProvider implements MarketDataProvider {
  id = "mock" as const;
  displayName = "MockProvider";
  capabilities = ["realtimeQuotes", "batchQuotes", "kline"] as const;

  async healthCheck(): Promise<ProviderHealth> {
    return {
      providerId: this.id,
      ok: true,
      latencyMs: 0,
      lastCheckedAt: new Date().toISOString(),
      capabilities: [...this.capabilities],
    };
  }

  async fetchQuotes(symbols: string[]): Promise<Quote[]> {
    const requested = new Set(symbols);
    const source = requested.size > 0 ? mockQuotes.filter((quote) => requested.has(quote.symbol)) : mockQuotes;
    return source.map(toQuote);
  }

  async fetchKLines(symbol: string, scaleMinutes: number, limit: number): Promise<KLine[]> {
    return Array.from({ length: limit }, (_, index) => {
      const base = 70 + index * 0.12;
      return {
        symbol,
        scaleMinutes,
        time: `2026-05-22 ${String(9 + Math.floor(index / 12)).padStart(2, "0")}:${String((index % 12) * 5).padStart(2, "0")}:00`,
        open: base,
        high: base + 0.62,
        low: base - 0.36,
        close: base + 0.18,
        volume: 180_000 + index * 4_000,
        providerId: "mock",
      };
    });
  }
}
