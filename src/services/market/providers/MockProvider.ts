import type { MarketDataProvider } from "../MarketDataProvider";
import type { NormalizedQuote, ProviderCapability, ProviderHealth, StockIdentity } from "../../../types/domain";
import { mockQuoteSeeds, quoteKey } from "./mockQuotes";

export class MockProvider implements MarketDataProvider {
  id = "mock" as const;
  name = "Mock";
  description = "离线 mock 行情源";
  capability: ProviderCapability = {
    supportsBatch: true,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: true,
    supportsUS: true,
    supportsFutures: true,
    supportsRealtime: false,
    requiresApiKey: false,
    unofficial: false
  };

  async getQuote(input: StockIdentity): Promise<NormalizedQuote> {
    return this.makeQuote(input);
  }

  async getQuotes(inputs: StockIdentity[]): Promise<NormalizedQuote[]> {
    return inputs.map((input) => this.makeQuote(input));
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
      providerId: this.id,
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
