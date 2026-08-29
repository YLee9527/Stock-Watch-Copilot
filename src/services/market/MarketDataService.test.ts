import { describe, expect, it, vi } from "vitest";
import { defaultMarketProviderSettings } from "../../data/defaultState";
import type { MarketDataProvider } from "./MarketDataProvider";
import { MarketDataService } from "./MarketDataService";
import type { ProviderRegistry } from "./ProviderRegistry";
import type {
  ChartRequest,
  MarketProviderId,
  NormalizedChartSeries,
  NormalizedQuote,
  ProviderCapability,
  ProviderResult,
  StockIdentity
} from "../../types/domain";
import { createProviderError, failure, success } from "./providers/providerUtils";

describe("MarketDataService", () => {
  it("fills failed individual quotes from the independent quote fallback chain", async () => {
    const tencent = createProvider("tencent", (input) =>
      input.market === "FUTURES"
        ? failure(createProviderError(input, "tencent", "quote", "unsupported_market", "unsupported"))
        : success(createQuote(input, "tencent"))
    );
    const sina = createProvider("sina", (input) => success(createQuote(input, "sina")));
    const service = new MarketDataService(createRegistry([tencent, sina]), {
      ...defaultMarketProviderSettings,
      quoteProviderId: "tencent",
      quoteFallbackProviderIds: ["sina"],
      enableQuoteFallback: true
    });

    const result = await service.refreshQuotes([
      { market: "SH", symbol: "600000" },
      { market: "FUTURES", symbol: "AU0" }
    ]);

    expect(result.succeeded).toBe(2);
    expect(result.quotes.map((quote) => quote.quoteProviderId)).toEqual(["tencent", "sina"]);
    expect(result.requestedQuoteProviderId).toBe("tencent");
    expect(result.effectiveQuoteProviderId).toBe("sina");
  });

  it("stops fallback for non-fallback errors", async () => {
    const fallback = vi.fn((input: StockIdentity) => success(createQuote(input, "sina")));
    const tencent = createProvider("tencent", (input) =>
      failure(createProviderError(input, "tencent", "quote", "invalid_request", "invalid"))
    );
    const sina = createProvider("sina", fallback);
    const service = new MarketDataService(createRegistry([tencent, sina]), {
      ...defaultMarketProviderSettings,
      quoteProviderId: "tencent",
      quoteFallbackProviderIds: ["sina"]
    });

    const result = await service.refreshQuotes([{ market: "SH", symbol: "600000" }]);

    expect(result.failed).toBe(1);
    expect(result.errors[0].code).toBe("invalid_request");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("keeps chart provider selection independent from quote provider selection", async () => {
    const tencent = createProvider("tencent", (input) => success(createQuote(input, "tencent")), false);
    const sina = createProvider("sina", (input) => success(createQuote(input, "sina")), true);
    const service = new MarketDataService(createRegistry([tencent, sina]), {
      ...defaultMarketProviderSettings,
      quoteProviderId: "tencent",
      chartProviderId: "sina"
    });

    const chart = await service.loadChart(
      { market: "SH", symbol: "600000" },
      { kind: "kline", interval: "5m", limit: 60 }
    );

    expect(service.getQuoteProvider().id).toBe("tencent");
    expect(chart.requestedChartProviderId).toBe("sina");
    expect(chart.effectiveChartProviderId).toBe("sina");
    expect(chart.series?.kind).toBe("kline");
  });
});

function createRegistry(providers: MarketDataProvider[]): ProviderRegistry {
  const byId = new Map(providers.map((provider) => [provider.id, provider]));
  return {
    get(providerId: MarketProviderId) {
      const provider = byId.get(providerId);
      if (!provider) throw new Error(`missing provider ${providerId}`);
      return provider;
    },
    list() {
      return providers;
    }
  } as ProviderRegistry;
}

function createProvider(
  id: MarketProviderId,
  makeQuote: (input: StockIdentity) => ProviderResult<NormalizedQuote>,
  supportsKLine = true
): MarketDataProvider {
  return {
    id,
    name: id,
    description: id,
    capability: capability(supportsKLine),
    async getQuote(input) {
      return makeQuote(input);
    },
    async getQuotes(inputs) {
      return inputs.map(makeQuote);
    },
    async getChartSeries(input, request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>> {
      if (!supportsKLine || request.kind !== "kline") {
        return failure(createProviderError(input, id, "chart", "unsupported_capability", "unsupported"));
      }
      return success({
        kind: "kline",
        ...input,
        providerSymbol: `${id}:${input.market}:${input.symbol}`,
        chartProviderId: id,
        interval: request.interval,
        points: [{ time: "2026-06-02 10:00:00", open: 10, high: 11, low: 9, close: 10.5, volume: 100 }],
        updatedAt: new Date().toISOString()
      });
    },
    async healthCheck() {
      return { providerId: id, status: "healthy", checkedAt: new Date().toISOString() };
    }
  };
}

function createQuote(input: StockIdentity, quoteProviderId: MarketProviderId): NormalizedQuote {
  const symbol = input.symbol.toUpperCase();
  return {
    market: input.market,
    symbol,
    providerSymbol: `${quoteProviderId}:${input.market}:${symbol}`,
    quoteProviderId,
    name: `${input.market} ${symbol}`,
    price: 10,
    previousClose: 9.8,
    open: null,
    high: null,
    low: null,
    changeAmount: 0.2,
    changePercent: 2.04,
    volume: null,
    turnoverAmount: null,
    updatedAt: new Date().toISOString(),
    status: "ok"
  };
}

function capability(supportsKLine: boolean): ProviderCapability {
  return {
    supportsBatch: true,
    supportsQuote: true,
    supportsKLine,
    supportsIntraday: false,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: true,
    supportsUS: true,
    supportsFutures: true,
    supportsRealtime: true,
    requiresApiKey: false,
    unofficial: true,
    features: {}
  };
}
