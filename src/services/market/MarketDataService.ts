import type {
  ChartLoadResult,
  ChartRequest,
  MarketProviderDescriptor,
  MarketProviderId,
  MarketProviderSettings,
  NormalizedQuote,
  ProviderError,
  ProviderHealth,
  ProviderResult,
  QuoteError,
  QuoteRefreshResult,
  StockIdentity
} from "../../types/domain";
import { canFallback } from "./FallbackPolicy";
import { toProviderDescriptor } from "./MarketDataProvider";
import type { MarketDataProvider } from "./MarketDataProvider";
import { ProviderRegistry } from "./ProviderRegistry";
import { createErrorQuote, createProviderError, failure } from "./providers/providerUtils";

export class MarketDataService {
  private cache = new Map<string, NormalizedQuote>();

  constructor(private readonly registry: ProviderRegistry, private settings: MarketProviderSettings) {
    this.configureProviders();
  }

  getQuoteProvider(): MarketDataProvider {
    return this.registry.get(this.settings.quoteProviderId);
  }

  getChartProvider(): MarketDataProvider {
    return this.registry.get(this.settings.chartProviderId);
  }

  setSettings(settings: MarketProviderSettings): void {
    this.settings = settings;
    this.configureProviders();
  }

  primeCache(quotes: NormalizedQuote[]): void {
    quotes.forEach((quote) => this.cache.set(identityKey(quote), quote));
  }

  listProviders(): MarketProviderDescriptor[] {
    return this.registry.list().map(toProviderDescriptor);
  }

  async healthCheck(providerId?: MarketProviderId): Promise<ProviderHealth[]> {
    if (providerId) return [await this.registry.get(providerId).healthCheck()];
    return Promise.all(this.registry.list().map((provider) => provider.healthCheck()));
  }

  async refreshQuotes(inputs: StockIdentity[]): Promise<QuoteRefreshResult> {
    const startedAt = new Date().toISOString();
    const requestedQuoteProviderId = this.settings.quoteProviderId;
    let effectiveQuoteProviderId = requestedQuoteProviderId;
    const resolved = new Map<string, NormalizedQuote>();
    const lastErrors = new Map<string, ProviderError>();
    const stopped = new Set<string>();
    const providerIds = providerChain(
      requestedQuoteProviderId,
      this.settings.quoteFallbackProviderIds,
      this.settings.enableQuoteFallback
    );

    for (const providerId of providerIds) {
      const pending = inputs.filter((input) => !resolved.has(identityKey(input)) && !stopped.has(identityKey(input)));
      if (pending.length === 0) break;
      const provider = this.registry.get(providerId);
      const supported: StockIdentity[] = [];

      for (const input of pending) {
        if (!provider.capability.supportsQuote || !supportsMarket(provider, input)) {
          const error = createProviderError(
            input,
            provider.id,
            "quote",
            provider.capability.supportsQuote ? "unsupported_market" : "unsupported_capability",
            `${provider.name} does not support quotes for ${input.market}`
          );
          lastErrors.set(identityKey(input), error);
          if (!this.settings.enableQuoteFallback || !canFallback(error)) stopped.add(identityKey(input));
        } else {
          supported.push(input);
        }
      }

      for (const batch of chunk(supported, Math.max(1, this.settings.maxBatchSize))) {
        const results = await safeQuoteBatch(provider, batch);
        results.forEach((result, index) => {
          const input = batch[index];
          const key = identityKey(input);
          if (result.ok) {
            resolved.set(key, result.data);
            if (provider.id !== requestedQuoteProviderId) effectiveQuoteProviderId = provider.id;
          } else {
            lastErrors.set(key, result.error);
            if (!this.settings.enableQuoteFallback || !canFallback(result.error)) stopped.add(key);
          }
        });
      }
    }

    const errors: QuoteError[] = [];
    const quotes = inputs.map((input) => {
      const key = identityKey(input);
      const quote = resolved.get(key);
      if (quote) return this.mergeWithCache(quote);
      const error = lastErrors.get(key) ?? createProviderError(input, requestedQuoteProviderId, "quote", "unknown", "Quote unavailable");
      errors.push(error as QuoteError);
      return this.mergeWithCache(createErrorQuote(
        input,
        requestedQuoteProviderId,
        error.message,
        error.code === "not_found" ? "not_found" : "error"
      ));
    });
    const succeeded = quotes.filter((quote) => quote.status === "ok").length;

    return {
      requestedQuoteProviderId,
      effectiveQuoteProviderId,
      requested: inputs.length,
      succeeded,
      failed: inputs.length - succeeded,
      quotes,
      errors,
      startedAt,
      finishedAt: new Date().toISOString()
    };
  }

  async loadChart(input: StockIdentity, request: ChartRequest): Promise<ChartLoadResult> {
    // Card timelines follow the quote source and its user-controlled fallback.
    const intraday = request.kind === "intraday";
    const requestedChartProviderId = intraday ? this.settings.quoteProviderId : this.settings.chartProviderId;
    const attempts: ProviderError[] = [];
    const providerIds = providerChain(
      requestedChartProviderId,
      intraday ? this.settings.quoteFallbackProviderIds : this.settings.chartFallbackProviderIds,
      intraday ? this.settings.enableQuoteFallback : this.settings.enableChartFallback
    );

    for (const providerId of providerIds) {
      const provider = this.registry.get(providerId);
      const supportsKind = request.kind === "kline" ? provider.capability.supportsKLine : provider.capability.supportsIntraday;
      if (!supportsKind || !supportsMarket(provider, input)) {
        const error = createProviderError(
          input,
          provider.id,
          "chart",
          supportsKind ? "unsupported_market" : "unsupported_capability",
          `${provider.name} does not support ${request.kind} for ${input.market}`
        );
        attempts.push(error);
        if (!(intraday ? this.settings.enableQuoteFallback : this.settings.enableChartFallback) || !canFallback(error)) break;
        continue;
      }

      let result: Awaited<ReturnType<MarketDataProvider["getChartSeries"]>>;
      try {
        result = await provider.getChartSeries(input, request);
      } catch (error) {
        result = failure(createProviderError(
          input,
          provider.id,
          "chart",
          "unknown",
          error instanceof Error ? error.message : "Chart request failed"
        ));
      }
      if (result.ok) {
        return { requestedChartProviderId, effectiveChartProviderId: provider.id, series: result.data, attempts };
      }
      attempts.push(result.error);
      if (!(intraday ? this.settings.enableQuoteFallback : this.settings.enableChartFallback) || !canFallback(result.error)) break;
    }

    const error = attempts.at(-1) ?? createProviderError(input, requestedChartProviderId, "chart", "unknown", "Chart unavailable");
    return {
      requestedChartProviderId,
      effectiveChartProviderId: error.providerId,
      series: null,
      error,
      attempts
    };
  }

  private mergeWithCache(quote: NormalizedQuote): NormalizedQuote {
    const key = identityKey(quote);
    if (quote.status === "ok") {
      this.cache.set(key, quote);
      return quote;
    }
    const cached = this.cache.get(key);
    if (!cached || !this.settings.enableCacheFallback) return quote;
    return {
      ...cached,
      status: isStale(cached.updatedAt, this.settings.staleAfterMs) ? "stale" : cached.status,
      errorMessage: quote.errorMessage
    };
  }

  private configureProviders(): void {
    this.registry.list().forEach((provider) => provider.configure?.(this.settings));
  }
}

export function identityKey(input: StockIdentity): string {
  return `${input.market}:${input.symbol.toUpperCase()}`;
}

async function safeQuoteBatch(provider: MarketDataProvider, inputs: StockIdentity[]): Promise<ProviderResult<NormalizedQuote>[]> {
  try {
    const results = await provider.getQuotes(inputs);
    return inputs.map((input, index) => results[index] ?? failure(createProviderError(
      input,
      provider.id,
      "quote",
      "parse_error",
      "Provider did not return this quote"
    )));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Provider request failed";
    return inputs.map((input) => failure(createProviderError(input, provider.id, "quote", "unknown", message)));
  }
}

function providerChain(primary: MarketProviderId, fallbacks: MarketProviderId[], enabled: boolean): MarketProviderId[] {
  return [primary, ...(enabled ? fallbacks.filter((id) => id !== primary) : [])];
}

function supportsMarket(provider: MarketDataProvider, input: StockIdentity): boolean {
  switch (input.market) {
    case "SH":
    case "SZ":
    case "BJ": return provider.capability.supportsAStock;
    case "ETF": return provider.capability.supportsETF;
    case "HK": return provider.capability.supportsHK;
    case "US": return provider.capability.supportsUS;
    case "FUTURES": return provider.capability.supportsFutures;
  }
}

function isStale(updatedAt: string, staleAfterMs: number): boolean {
  return Date.now() - new Date(updatedAt).getTime() > staleAfterMs;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}
