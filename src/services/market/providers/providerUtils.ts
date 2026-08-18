import type {
  KLineInterval,
  MarketProviderId,
  NormalizedKLineSeries,
  NormalizedQuote,
  StockIdentity
} from "../../../types/domain";

export function createErrorQuote(
  input: StockIdentity,
  providerId: MarketProviderId,
  message: string,
  status: NormalizedQuote["status"] = "error"
): NormalizedQuote {
  const symbol = input.symbol.trim().toUpperCase();

  return {
    market: input.market,
    symbol,
    providerSymbol: `${input.market}:${symbol}`,
    providerId,
    name: `${input.market} ${symbol}`,
    price: null,
    previousClose: null,
    open: null,
    high: null,
    low: null,
    changeAmount: null,
    changePercent: null,
    volume: null,
    turnoverAmount: null,
    updatedAt: new Date().toISOString(),
    status,
    errorMessage: message
  };
}

export function createErrorKLineSeries(
  input: StockIdentity,
  providerId: MarketProviderId,
  interval: KLineInterval,
  errorMessage: string
): NormalizedKLineSeries {
  return {
    market: input.market,
    symbol: input.symbol.trim().toUpperCase(),
    providerSymbol: `${providerId}:${input.market}:${input.symbol.trim().toUpperCase()}`,
    providerId,
    interval,
    points: [],
    updatedAt: new Date().toISOString(),
    status: "error",
    errorMessage
  };
}

export function parseNumber(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function computeChange(price: number | null, previousClose: number | null) {
  if (price === null || previousClose === null || previousClose <= 0) {
    return {
      changeAmount: null,
      changePercent: null
    };
  }

  const changeAmount = price - previousClose;
  return {
    changeAmount,
    changePercent: (changeAmount / previousClose) * 100
  };
}

export function splitTencentTimestamp(raw: string | undefined): { tradingDate?: string; tradingTime?: string } {
  if (!raw) {
    return {};
  }

  if (/^\d{14}$/.test(raw)) {
    return {
      tradingDate: `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`,
      tradingTime: `${raw.slice(8, 10)}:${raw.slice(10, 12)}:${raw.slice(12, 14)}`
    };
  }

  const [date, time] = raw.replaceAll("/", "-").split(" ");
  return {
    tradingDate: date,
    tradingTime: time
  };
}
