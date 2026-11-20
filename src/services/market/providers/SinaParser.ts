import type {
  ChartInterval,
  KLinePoint,
  KLineSeries,
  NormalizedQuote,
  ProviderResult,
  StockIdentity
} from "../../../types/domain";
import { computeChange, createErrorQuote, createProviderError, failure, parseNumber, success } from "./providerUtils";
import { toProviderSymbol } from "./symbolMapper";
import { normalizeBarEndTime } from "../barTime";

export function parseSinaQuotes(text: string, inputs: StockIdentity[]): NormalizedQuote[] {
  const rows = parseSinaRows(text);
  const updatedAt = new Date().toISOString();

  return inputs.map((input) => {
    let providerSymbol: string;
    try {
      providerSymbol = toProviderSymbol(input, "sina");
    } catch (error) {
      return createErrorQuote(input, "sina", error instanceof Error ? error.message : "Unsupported market");
    }

    const fields = rows.get(providerSymbol);
    if (!fields || !fields[0]) {
      return createErrorQuote(input, "sina", `新浪财经 quote not found for ${providerSymbol}`, "not_found");
    }

    if (input.market === "FUTURES") {
      return parseSinaFuturesQuote(input, providerSymbol, fields, updatedAt);
    }

    const price = parseNumber(fields[3]);
    const previousClose = parseNumber(fields[2]);
    const change = computeChange(price, previousClose);

    return {
      market: input.market,
      symbol: input.symbol.trim().toUpperCase(),
      providerSymbol,
      quoteProviderId: "sina",
      name: fields[0],
      price,
      previousClose,
      open: parseNumber(fields[1]),
      high: parseNumber(fields[4]),
      low: parseNumber(fields[5]),
      changeAmount: change.changeAmount,
      changePercent: change.changePercent,
      volume: parseNumber(fields[8]),
      turnoverAmount: parseNumber(fields[9]),
      currency: "CNY",
      tradingDate: fields[30],
      tradingTime: fields[31],
      updatedAt,
      status: price === null ? "error" : "ok",
      raw: fields.join(","),
      errorMessage: price === null ? "新浪财经 quote price is unavailable" : undefined
    };
  });
}

export function parseSinaKLines(
  text: string,
  input: StockIdentity,
  interval: ChartInterval
): ProviderResult<KLineSeries> {
  const providerSymbol = toProviderSymbol(input, "sina");
  let rows: unknown;
  try {
    rows = JSON.parse(text);
  } catch {
    return failure(createProviderError(input, "sina", "chart", "parse_error", "新浪财经 K line response is invalid JSON"));
  }

  if (!Array.isArray(rows)) {
    return failure(createProviderError(input, "sina", "chart", "parse_error", "新浪财经 K line response is unavailable"));
  }

  const points = rows.map((row) => parseKLinePoint(row, input, interval)).filter((point): point is KLinePoint => point !== null);
  if (points.length === 0) {
    return failure(createProviderError(input, "sina", "chart", "not_found", `新浪财经 K line not found for ${providerSymbol}`));
  }

  return success({
    kind: "kline",
    market: input.market,
    symbol: input.symbol.trim().toUpperCase(),
    providerSymbol,
    chartProviderId: "sina",
    interval,
    points,
    updatedAt: new Date().toISOString(),
  });
}

function parseKLinePoint(row: unknown, input: StockIdentity, interval: ChartInterval): KLinePoint | null {
  if (!row || typeof row !== "object") {
    return null;
  }

  const record = row as Record<string, unknown>;
  const rawTime = typeof record.day === "string" ? record.day.trim() : "";
  const time = normalizeBarEndTime(rawTime, input.market, interval, input.symbol);
  const open = parseNumber(String(record.open ?? ""));
  const high = parseNumber(String(record.high ?? ""));
  const low = parseNumber(String(record.low ?? ""));
  const close = parseNumber(String(record.close ?? ""));
  const volume = parseNumber(String(record.volume ?? ""));
  if (!time || open === null || high === null || low === null || close === null) {
    return null;
  }

  return { time, open, high, low, close, volume };
}

function parseSinaFuturesQuote(
  input: StockIdentity,
  providerSymbol: string,
  fields: string[],
  updatedAt: string
): NormalizedQuote {
  const price = parseNumber(fields[8]);
  const previousClose = parseNumber(fields[10]);
  const change = computeChange(price, previousClose);

  return {
    market: input.market,
    symbol: input.symbol.trim().toUpperCase(),
    providerSymbol,
    quoteProviderId: "sina",
    name: fields[0],
    price,
    previousClose,
    open: parseNumber(fields[2]),
    high: parseNumber(fields[3]),
    low: parseNumber(fields[4]),
    changeAmount: change.changeAmount,
    changePercent: change.changePercent,
    volume: parseNumber(fields[13]),
    turnoverAmount: null,
    currency: "CNY",
    tradingDate: fields[17],
    tradingTime: fields[1],
    updatedAt,
    status: price === null ? "error" : "ok",
    raw: fields.join(","),
    errorMessage: price === null ? "新浪财经 futures quote price is unavailable" : undefined
  };
}

function parseSinaRows(text: string): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  const pattern = /var hq_str_([^=]+)="([^"]*)";/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    rows.set(match[1], match[2].split(","));
  }

  return rows;
}
