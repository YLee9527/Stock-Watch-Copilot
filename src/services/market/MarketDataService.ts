import type {
  MarketProviderDescriptor,
  MarketProviderId,
  MarketProviderSettings,
  KLineRequest,
  NormalizedKLineSeries,
  NormalizedQuote,
  ProviderHealth,
  QuoteError,
  QuoteRefreshResult,
  StockIdentity
} from "../../types/domain";
import { toProviderDescriptor } from "./MarketDataProvider";
import type { MarketDataProvider } from "./MarketDataProvider";
import { ProviderRegistry } from "./ProviderRegistry";
import { createErrorKLineSeries, createErrorQuote } from "./providers/providerUtils";

export class MarketDataService {
  private cache = new Map<string, NormalizedQuote>();

  constructor(
    private readonly registry: ProviderRegistry,
    private settings: MarketProviderSettings
  ) {
    this.configureProviders();
  }

  getActiveProvider(): MarketDataProvider {
    return this.registry.get(this.settings.activeProviderId);
  }

  setSettings(settings: MarketProviderSettings): void {
    this.settings = settings;
    this.configureProviders();
  }

  primeCache(quotes: NormalizedQuote[]): void {
    quotes.forEach((quote) => this.cache.set(identityKey(quote), quote));
  }

  setActiveProvider(providerId: MarketProviderId): void {
    this.settings = {
      ...this.settings,
      activeProviderId: providerId
    };
  }

  listProviders(): MarketProviderDescriptor[] {
    return this.registry.list().map(toProviderDescriptor);
  }

  async healthCheck(providerId?: MarketProviderId): Promise<ProviderHealth[]> {
    if (providerId) {
      return [await this.registry.get(providerId).healthCheck()];
    }

    return Promise.all(this.registry.list().map((provider) => provider.healthCheck()));
  }

  async refreshQuotes(inputs: StockIdentity[]): Promise<QuoteRefreshResult> {
    const startedAt = new Date().toISOString();
    const activeProvider = this.getActiveProvider();
    let effectiveProviderId = activeProvider.id;
    let quotes = await this.getProviderQuotes(activeProvider, inputs);
    let errors = collectErrors(quotes);

    if (errors.length > 0 && this.settings.enableFallback) {
      for (const fallbackProviderId of this.settings.fallbackProviderIds) {
        if (fallbackProviderId === activeProvider.id) {
          continue;
        }

        const currentQuotes = quotesByIdentity(quotes);
        const failedInputs = inputs.filter((input) => currentQuotes.get(identityKey(input))?.status !== "ok");
        if (failedInputs.length === 0) {
          break;
        }

        const fallbackProvider = this.registry.get(fallbackProviderId);
        const fallbackQuotes = await this.getProviderQuotes(fallbackProvider, failedInputs);
        const replacements = quotesByIdentity(fallbackQuotes);
        let replaced = false;

        quotes = quotes.map((quote) => {
          if (quote.status === "ok") {
            return quote;
          }

          const replacement = replacements.get(identityKey(quote));
          if (replacement?.status === "ok") {
            replaced = true;
            return replacement;
          }

          return quote;
        });

        if (replaced) {
          effectiveProviderId = fallbackProvider.id;
          errors = collectErrors(quotes);
        }

        if (errors.length === 0) {
          break;
        }
      }
    }

    const mergedQuotes = quotes.map((quote) => this.mergeWithCache(quote));
    const succeeded = mergedQuotes.filter((quote) => quote.status === "ok").length;
    const failed = inputs.length - succeeded;

    return {
      providerId: activeProvider.id,
      effectiveProviderId,
      requested: inputs.length,
      succeeded,
      failed,
      quotes: mergedQuotes,
      errors,
      startedAt,
      finishedAt: new Date().toISOString()
    };
  }

  async getKLines(input: StockIdentity, request: KLineRequest): Promise<NormalizedKLineSeries> {
    const providers = [
      this.getActiveProvider(),
      ...(this.settings.enableFallback
        ? this.settings.fallbackProviderIds
            .filter((providerId) => providerId !== this.settings.activeProviderId)
            .map((providerId) => this.registry.get(providerId))
        : [])
    ];
    let lastResult: NormalizedKLineSeries | undefined;

    for (const provider of providers) {
      if (!provider.capability.supportsKLine) {
        lastResult = createErrorKLineSeries(input, provider.id, request.interval, `${provider.name} does not support K lines`);
        continue;
      }

      try {
        const result = await provider.getKLines(input, request);
        lastResult = result;
        if (result.status === "ok" && result.points.length > 0) {
          return result;
        }
      } catch (error) {
        lastResult = createErrorKLineSeries(
          input,
          provider.id,
          request.interval,
          error instanceof Error ? error.message : "K line request failed"
        );
      }
    }

    return lastResult ?? createErrorKLineSeries(input, this.settings.activeProviderId, request.interval, "K line unavailable");
  }

  private mergeWithCache(quote: NormalizedQuote): NormalizedQuote {
    const key = identityKey(quote);
    if (quote.status === "ok") {
      this.cache.set(key, quote);
      return quote;
    }

    const cached = this.cache.get(key);
    if (!cached || !this.settings.enableCacheFallback) {
      return quote;
    }

    return {
      ...cached,
      status: isStale(cached.updatedAt, this.settings.staleAfterMs) ? "stale" : cached.status,
      errorMessage: quote.errorMessage
    };
  }

  private async getProviderQuotes(provider: MarketDataProvider, inputs: StockIdentity[]): Promise<NormalizedQuote[]> {
    if (inputs.length === 0) {
      return [];
    }

    const results: NormalizedQuote[] = [];
    for (const batch of chunk(inputs, Math.max(1, this.settings.maxBatchSize))) {
      try {
        const quotes = await provider.getQuotes(batch);
        results.push(...alignQuotes(batch, quotes, provider.id));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Provider request failed";
        results.push(...batch.map((input) => createErrorQuote(input, provider.id, message)));
      }
    }

    return results;
  }

  private configureProviders(): void {
    this.registry.list().forEach((provider) => provider.configure?.(this.settings));
  }
}

export function identityKey(input: StockIdentity): string {
  return `${input.market}:${input.symbol.toUpperCase()}`;
}

function collectErrors(quotes: NormalizedQuote[]): QuoteError[] {
  return quotes
    .filter((quote) => quote.status !== "ok")
    .map((quote) => ({
      market: quote.market,
      symbol: quote.symbol,
      providerId: quote.providerId,
      code: quote.status === "not_found" ? "not_found" : "unknown",
      message: quote.errorMessage ?? "Quote unavailable"
    }));
}

function quotesByIdentity(quotes: NormalizedQuote[]): Map<string, NormalizedQuote> {
  return new Map(quotes.map((quote) => [identityKey(quote), quote]));
}

function isStale(updatedAt: string, staleAfterMs: number): boolean {
  return Date.now() - new Date(updatedAt).getTime() > staleAfterMs;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function alignQuotes(inputs: StockIdentity[], quotes: NormalizedQuote[], providerId: MarketProviderId): NormalizedQuote[] {
  const byIdentity = new Map(quotes.map((quote) => [identityKey(quote), quote]));

  return inputs.map((input) => {
    const key = identityKey(input);
    return byIdentity.get(key) ?? createErrorQuote(input, providerId, "Provider did not return this quote");
  });
}
