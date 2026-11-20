import type { MarketDataProvider } from "../MarketDataProvider";
import type {
  ChartInterval,
  ChartRequest,
  NormalizedChartSeries,
  NormalizedQuote,
  ProviderHealth,
  ProviderResult,
  StockIdentity
} from "../../../types/domain";
import { mockQuoteSeeds, quoteKey } from "./mockQuotes";
import { createProviderError, failure, success } from "./providerUtils";
import { isExpectedBarEnd } from "../../technical/CompletedBarResolver";
import { getLocalDate, isLongChartInterval, normalizeBarEndTime } from "../barTime";
import { TradingSessionCalendarRegistry } from "../TradingSessionCalendar";
import { MOCK_CAPABILITY } from "../providerCapabilities";

export class MockProvider implements MarketDataProvider {
  id = "mock" as const;
  name = "Mock";
  description = "离线 mock 行情源";
  capability = MOCK_CAPABILITY;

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
    const seed = symbolHash(input.symbol);
    const barEnds = createMockBarEnds(input, request.interval, count);
    const points = barEnds.map((time, index) => {
      const center = (quote.previousClose ?? quote.price ?? 10) * (1 + Math.sin(index / 4 + seed) * 0.012);
      const open = roundByMarket(input.market, center * (1 + Math.sin(index + seed) * 0.002));
      const close = roundByMarket(input.market, center * (1 + Math.cos(index + seed) * 0.002));
      return {
        time: time.toISOString(),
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
    const now = import.meta.env.VITE_E2E === "1" ? 1_704_067_200_000 : Date.now();
    const drift = Math.sin(now / 12000 + symbolHash(symbol)) * 0.006;
    const price = roundByMarket(input.market, seed.basePrice * (1 + drift));
    const changeAmount = price - seed.previousClose;
    const changePercent = seed.previousClose > 0 ? (changeAmount / seed.previousClose) * 100 : null;
    const updatedAt = new Date(now).toISOString();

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

function createMockBarEnds(input: StockIdentity, interval: ChartInterval, count: number): Date[] {
  const { market, symbol } = input;
  const coverage = TradingSessionCalendarRegistry.getCoverage(market, symbol);
  const zone = TradingSessionCalendarRegistry.getTimeZone(market, symbol);
  if (!coverage || !zone) return [];

  const result: Date[] = [];
  const now = Date.now();
  const today = getLocalDate(new Date(now), zone);
  if (interval === "1d" || isLongChartInterval(interval)) {
    const cursor = new Date(`${today < coverage.to ? today : coverage.to}T00:00:00Z`);
    const first = Date.parse(`${coverage.from}T00:00:00Z`);
    const periods = new Set<string>();
    while (result.length < count && cursor.getTime() >= first) {
      const date = cursor.toISOString().slice(0, 10);
      const time = normalizeBarEndTime(date, market, "1d", symbol);
      if (time && Date.parse(time) + 120_000 <= now) {
        const monday = cursor.getTime() - ((cursor.getUTCDay() + 6) % 7) * 86_400_000;
        const period = interval === "1w" ? String(monday) : interval === "1mo" ? date.slice(0, 7) : date;
        if (!periods.has(period)) {
          periods.add(period);
          result.push(new Date(time));
        }
      }
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
  } else if (today >= coverage.from && today <= coverage.to) {
    const cursor = new Date(now);
    cursor.setUTCSeconds(0, 0);
    const first = Date.parse(`${coverage.from}T00:00:00Z`) - 24 * 60 * 60_000;
    while (result.length < count && cursor.getTime() >= first) {
      if (cursor.getTime() + 30_000 <= now && isExpectedBarEnd(cursor, market, interval, symbol)) {
        result.push(new Date(cursor));
      }
      cursor.setUTCMinutes(cursor.getUTCMinutes() - 1);
    }
  }
  return result.reverse();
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
