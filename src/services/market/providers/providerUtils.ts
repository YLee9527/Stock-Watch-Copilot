import type {
  MarketProviderId,
  NormalizedQuote,
  ProviderError,
  ProviderErrorCode,
  ProviderOperation,
  ProviderResult,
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
    quoteProviderId: providerId,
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

export function createProviderError(
  input: StockIdentity,
  providerId: MarketProviderId,
  operation: ProviderOperation,
  code: ProviderErrorCode,
  message: string
): ProviderError {
  return {
    market: input.market,
    symbol: input.symbol.trim().toUpperCase(),
    providerId,
    operation,
    code,
    message
  };
}

export function success<T>(data: T): ProviderResult<T> {
  return { ok: true, data };
}

export function failure<T>(error: ProviderError): ProviderResult<T> {
  return { ok: false, error };
}

export function errorCodeFromQuote(quote: NormalizedQuote): ProviderErrorCode {
  if (quote.status === "not_found") {
    return "not_found";
  }
  if (quote.errorMessage?.includes("does not support")) {
    return "unsupported_market";
  }
  return "parse_error";
}

export function classifyRequestError(error: unknown): ProviderErrorCode {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("timeout") || message.includes("timed out")) {
    return "timeout";
  }
  if (message.includes("cancel")) {
    return "cancelled";
  }
  if (message.includes("network") || message.includes("request failed") || message.includes("fetch")) {
    return "network";
  }
  return "unknown";
}

export function httpErrorCode(statusCode: number): ProviderErrorCode {
  if (statusCode === 401 || statusCode === 403) return "auth_error";
  if (statusCode === 404) return "not_found";
  if (statusCode === 429) return "rate_limited";
  if (statusCode >= 500) return "server_error";
  return "invalid_request";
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
