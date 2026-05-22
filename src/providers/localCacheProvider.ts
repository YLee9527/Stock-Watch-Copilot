import type { KLine, Quote } from "../domain/types";
import { listLatestQuotes } from "../persistence/repositories";
import type { MarketDataProvider, ProviderHealth } from "./marketDataProvider";

export class LocalCacheProvider implements MarketDataProvider {
  id = "local-cache" as const;
  displayName = "LocalCacheProvider";
  capabilities = ["realtimeQuotes", "batchQuotes", "kline"] as const;

  async healthCheck(): Promise<ProviderHealth> {
    return {
      providerId: this.id,
      ok: true,
      lastCheckedAt: new Date().toISOString(),
      capabilities: [...this.capabilities],
    };
  }

  async fetchQuotes(symbols: string[]): Promise<Quote[]> {
    const cached = await listLatestQuotes();
    const requested = new Set(symbols);
    return requested.size > 0 ? cached.filter((quote) => requested.has(quote.symbol)) : cached;
  }

  async fetchKLines(): Promise<KLine[]> {
    return [];
  }
}
