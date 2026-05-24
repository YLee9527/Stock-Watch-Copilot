import type { BasicVariables, IntradayPageSummary, KLine, LargeBillSummary, PriceDistributionRow, ProviderId, Quote, TransactionHtmlSummary } from "../domain/types";
import { listProviderSettings } from "../persistence/repositories";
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

  async getQuotesWithProvider(symbols: string[]): Promise<{ providerId: ProviderId; quotes: Quote[] } | undefined> {
    const providers = await this.enabledProviders("batchQuotes");
    for (const provider of providers) {
      try {
        const quotes = await provider.fetchQuotes(symbols);
        if (quotes.length > 0) return { providerId: provider.id, quotes };
      } catch {
        continue;
      }
    }
    return undefined;
  }

  async getKLines(symbol: string, scaleMinutes: number, limit: number): Promise<KLine[]> {
    return this.firstSuccessful("kline", (provider) => provider.fetchKLines(symbol, scaleMinutes, limit));
  }

  async getKLinesWithProvider(symbol: string, scaleMinutes: number, limit: number): Promise<{ providerId: ProviderId; lines: KLine[] } | undefined> {
    const providers = await this.enabledProviders("kline");
    for (const provider of providers) {
      try {
        const lines = await provider.fetchKLines(symbol, scaleMinutes, limit);
        if (lines.length > 0) return { providerId: provider.id, lines };
      } catch {
        continue;
      }
    }
    return undefined;
  }

  async getIntradayEvidence(symbol: string, tradeDate: string) {
    const providers = await this.enabledProviders("priceDistribution");
    const provider = providers.find((item) => item.fetchPriceDistribution);
    if (!provider) return undefined;
    const [priceDistribution, largeBillSummary, largeBillCount, intradayPageSummary, transactionHtmlSummary, basicVariables] = await Promise.allSettled([
      provider.fetchPriceDistribution?.(symbol),
      provider.fetchLargeBillSummary?.(symbol, tradeDate),
      provider.fetchLargeBillCount?.(symbol, tradeDate),
      provider.fetchIntradayPageSummary?.(symbol, tradeDate),
      provider.fetchTransactionHtmlSummary?.(symbol, tradeDate, 1),
      provider.fetchBasicVariables?.(symbol),
    ]);

    return {
      providerId: provider.id,
      priceDistribution: settledValue<PriceDistributionRow[] | undefined>(priceDistribution, []) ?? [],
      largeBillSummary: settledValue<LargeBillSummary | null | undefined>(largeBillSummary, undefined) ?? undefined,
      largeBillCount: settledValue<number | undefined>(largeBillCount, undefined),
      intradayPageSummary: settledValue<IntradayPageSummary | undefined>(intradayPageSummary, undefined),
      transactionHtmlSummary: settledValue<TransactionHtmlSummary | undefined>(transactionHtmlSummary, undefined),
      basicVariables: settledValue<BasicVariables | undefined>(basicVariables, undefined),
    };
  }

  async getProviderHealth(): Promise<ProviderHealth[]> {
    const checks = providerRegistry.all().map((provider) => provider.healthCheck());
    return Promise.all(checks);
  }

  private async firstSuccessful<T>(capability: MarketDataCapability, call: (provider: MarketDataProvider) => Promise<T[]>): Promise<T[]> {
    const providers = await this.enabledProviders(capability);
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

  private async enabledProviders(capability: MarketDataCapability): Promise<MarketDataProvider[]> {
    const providers = this.router.route(capability);
    try {
      const settings = await listProviderSettings();
      const marketSettings = settings.filter((setting) => setting.kind === "market-data");
      if (marketSettings.length === 0) return providers;
      const enabled = new Set(marketSettings.filter((setting) => setting.enabled).map((setting) => setting.id));
      const priority = new Map(marketSettings.map((setting) => [setting.id, setting.priority]));
      const filtered = providers
        .filter((provider) => enabled.has(provider.id))
        .sort((a, b) => (priority.get(a.id) ?? 99) - (priority.get(b.id) ?? 99));
      return filtered.length > 0 ? filtered : providers;
    } catch {
      return providers;
    }
  }
}

export const marketService = new MarketService();

function settledValue<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === "fulfilled" ? result.value : fallback;
}
