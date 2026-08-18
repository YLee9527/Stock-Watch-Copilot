import { describe, expect, it } from "vitest";
import { defaultMarketProviderSettings } from "../../data/defaultState";
import type { MarketDataProvider } from "./MarketDataProvider";
import { MarketDataService } from "./MarketDataService";
import type { ProviderRegistry } from "./ProviderRegistry";
import type {
  MarketProviderId,
  MarketProviderSettings,
  NormalizedQuote,
  ProviderCapability,
  ProviderHealth,
  StockIdentity
} from "../../types/domain";

describe("MarketDataService", () => {
  it("fills failed individual quotes from fallback providers", async () => {
    const tencent = createProvider("tencent", (input) =>
      input.market === "FUTURES" ? createQuote(input, "tencent", "error") : createQuote(input, "tencent", "ok")
    );
    const sina = createProvider("sina", (input) =>
      input.market === "FUTURES" ? createQuote(input, "sina", "ok") : createQuote(input, "sina", "error")
    );
    const service = new MarketDataService(createRegistry([tencent, sina]), {
      ...defaultMarketProviderSettings,
      activeProviderId: "tencent",
      fallbackProviderIds: ["sina"],
      enableFallback: true
    });

    const result = await service.refreshQuotes([
      { market: "SH", symbol: "600000" },
      { market: "FUTURES", symbol: "AU0" }
    ]);

    expect(result.succeeded).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.quotes.map((quote) => quote.providerId)).toEqual(["tencent", "sina"]);
  });
});

function createRegistry(providers: MarketDataProvider[]): ProviderRegistry {
  const byId = new Map(providers.map((provider) => [provider.id, provider]));

  return {
    get(providerId: MarketProviderId) {
      const provider = byId.get(providerId);
      if (!provider) {
        throw new Error(`missing provider ${providerId}`);
      }
      return provider;
    },
    list() {
      return providers;
    }
  } as ProviderRegistry;
}

function createProvider(
  id: MarketProviderId,
  makeQuote: (input: StockIdentity) => NormalizedQuote
): MarketDataProvider {
  return {
    id,
    name: id,
    description: id,
    capability: capability(),
    async getQuote(input) {
      return makeQuote(input);
    },
    async getQuotes(inputs) {
      return inputs.map(makeQuote);
    },
    async getKLines() {
      throw new Error("K-line data is not available in this test provider");
    },
    async healthCheck(): Promise<ProviderHealth> {
      return { providerId: id, status: "healthy", checkedAt: new Date().toISOString() };
    },
    configure(_settings: MarketProviderSettings) {}
  };
}

function createQuote(input: StockIdentity, providerId: MarketProviderId, status: NormalizedQuote["status"]): NormalizedQuote {
  const symbol = input.symbol.toUpperCase();

  return {
    market: input.market,
    symbol,
    providerSymbol: `${providerId}:${input.market}:${symbol}`,
    providerId,
    name: `${input.market} ${symbol}`,
    price: status === "ok" ? 10 : null,
    previousClose: status === "ok" ? 9.8 : null,
    open: null,
    high: null,
    low: null,
    changeAmount: status === "ok" ? 0.2 : null,
    changePercent: status === "ok" ? 2.04 : null,
    volume: null,
    turnoverAmount: null,
    updatedAt: new Date().toISOString(),
    status,
    errorMessage: status === "ok" ? undefined : "unavailable"
  };
}

function capability(): ProviderCapability {
  return {
    supportsBatch: true,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: true,
    supportsUS: true,
    supportsFutures: true,
    supportsRealtime: true,
    supportsKLine: false,
    requiresApiKey: false,
    unofficial: true
  };
}
