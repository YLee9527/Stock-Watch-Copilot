import type { MarketDataProvider } from "../MarketDataProvider";
import type {
  ChartInterval,
  ChartRequest,
  NormalizedChartSeries,
  NormalizedQuote,
  ProviderCapability,
  ProviderHealth,
  ProviderResult,
  StockIdentity
} from "../../../types/domain";
import { mockQuoteSeeds, quoteKey } from "./mockQuotes";
import { createProviderError, failure, success } from "./providerUtils";

export class MockProvider implements MarketDataProvider {
  id = "mock" as const;
  name = "Mock";
  description = "离线 mock 行情源";
  capability: ProviderCapability = {
    supportsBatch: true,
    supportsQuote: true,
    supportsKLine: true,
    supportsIntraday: false,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: true,
    supportsUS: true,
    supportsFutures: true,
    supportsRealtime: false,
    requiresApiKey: false,
    unofficial: false
  };

  async getQuote(input: StockIdentity): Promise<ProviderResult<NormalizedQuote>> {
    return success(this.makeQuote(input));
  }

  async getQuotes(inputs: StockIdentity[]): Promise<ProviderResult<NormalizedQuote>[]> {
    return inputs.map((input) => success(this.makeQuote(input)));
  }

  async getChartSeries(input: StockIdentity, request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>> {
    if (request.kind !== "kline") {
      return failure(createProviderError(input, this.id, "chart", "unsupported_capability", "Mock intraday is unavailable"));
    }
    const quote = this.makeQuote(input);
    const count = Math.max(1, Math.min(240, Math.round(request.limit)));
    const intervalMs = intervalMilliseconds(request.interval);
    const seed = symbolHash(input.symbol);
    const points = Array.from({ length: count }, (_, index) => {
      const time = Date.now() - (count - index - 1) * intervalMs;
      const center = (quote.previousClose ?? quote.price ?? 10) * (1 + Math.sin(index / 4 + seed) * 0.012);
      const open = roundByMarket(input.market, center * (1 + Math.sin(index + seed) * 0.002));
      const close = roundByMarket(input.market, center * (1 + Math.cos(index + seed) * 0.002));
      return {
        time: new Date(time).toISOString(),
        open,
        high: roundByMarket(input.market, Math.max(open, close) * 1.003),
        low: roundByMarket(input.market, Math.min(open, close) * 0.997),
        close,
        volume: Math.round(100_000 + (index + seed) % 17 * 35_000)
      };
    });
    return success({
      kind: "kline",
      market: input.market,
      symbol: input.symbol.trim().toUpperCase(),
      providerSymbol: quote.providerSymbol,
      chartProviderId: this.id,
      interval: request.interval,
      points,
      updatedAt: new Date().toISOString(),
    });
  }

  async healthCheck(): Promise<ProviderHealth> {
    return {
      providerId: this.id,
      status: "healthy",
      checkedAt: new Date().toISOString(),
      message: "Mock provider ready"
    };
  }

  private makeQuote(input: StockIdentity): NormalizedQuote {
    const symbol = input.symbol.trim().toUpperCase();
    const key = quoteKey(input.market, symbol);
    const seed = mockQuoteSeeds[key] ?? {
      name: `${input.market} ${symbol}`,
      basePrice: createFallbackPrice(symbol),
      previousClose: createFallbackPrice(symbol) * 0.992
    };
    const drift = Math.sin(Date.now() / 12000 + symbolHash(symbol)) * 0.006;
    const price = roundByMarket(input.market, seed.basePrice * (1 + drift));
    const changeAmount = price - seed.previousClose;
    const changePercent = seed.previousClose > 0 ? (changeAmount / seed.previousClose) * 100 : null;
    const updatedAt = new Date().toISOString();

    return {
      market: input.market,
      symbol,
      providerSymbol: key,
      quoteProviderId: this.id,
      name: seed.name,
      price,
      previousClose: seed.previousClose,
      open: roundByMarket(input.market, seed.previousClose * 1.002),
      high: roundByMarket(input.market, Math.max(price, seed.previousClose) * 1.008),
      low: roundByMarket(input.market, Math.min(price, seed.previousClose) * 0.992),
      changeAmount,
      changePercent,
      volume: Math.round(900000 + symbolHash(symbol) * 13000),
      turnoverAmount: Math.round(price * (900000 + symbolHash(symbol) * 13000)),
      currency: seed.currency ?? "CNY",
      updatedAt,
      status: "ok"
    };
  }
}

function intervalMilliseconds(interval: ChartInterval): number {
  switch (interval) {
    case "5m": return 5 * 60_000;
    case "15m": return 15 * 60_000;
    case "30m": return 30 * 60_000;
    case "60m": return 60 * 60_000;
    case "1d": return 24 * 60 * 60_000;
  }
}

function createFallbackPrice(symbol: string): number {
  return 10 + (symbolHash(symbol) % 4500) / 20;
}

function symbolHash(symbol: string): number {
  return symbol.split("").reduce((total, char) => total + char.charCodeAt(0), 0);
}

function roundByMarket(market: StockIdentity["market"], value: number): number {
  const decimals = market === "ETF" ? 3 : 2;
  return Number(value.toFixed(decimals));
}
