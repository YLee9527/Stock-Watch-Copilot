import type { KLine, Quote } from "../domain/types";
import type { MarketDataCapability, MarketDataProvider, ProviderHealth } from "../providers/marketDataProvider";
import { providerRegistry } from "../providers/providerRegistry";

export class ProviderRouter {
  constructor(private readonly providers = providerRegistry) {}

  route(capability: MarketDataCapability): MarketDataProvider[] {
    return this.providers.capableOf(capability);
  }
}

export class MarketService {
  constructor(private readonly router = new ProviderRouter()) {}

  async getQuotes(symbols: string[]): Promise<Quote[]> {
    return this.firstSuccessful("batchQuotes", (provider) => provider.fetchQuotes(symbols));
  }

  async getKLines(symbol: string, scaleMinutes: number, limit: number): Promise<KLine[]> {
    return this.firstSuccessful("kline", (provider) => provider.fetchKLines(symbol, scaleMinutes, limit));
  }

  async getProviderHealth(): Promise<ProviderHealth[]> {
    const checks = providerRegistry.all().map((provider) => provider.healthCheck());
    return Promise.all(checks);
  }

  private async firstSuccessful<T>(capability: MarketDataCapability, call: (provider: MarketDataProvider) => Promise<T[]>): Promise<T[]> {
    const providers = this.router.route(capability);
    for (const provider of providers) {
      try {
        const result = await call(provider);
        if (result.length > 0) return result;
      } catch {
        continue;
      }
    }
    return [];
  }
}

export const marketService = new MarketService();
