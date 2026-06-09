import type { NormalizedQuote, StockIdentity } from "../../../types/domain";
import { computeChange, createErrorQuote, parseNumber } from "./providerUtils";
import { toProviderSymbol } from "./symbolMapper";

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
      return createErrorQuote(input, "sina", `行情源S quote not found for ${providerSymbol}`, "not_found");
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
      providerId: "sina",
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
      errorMessage: price === null ? "行情源S quote price is unavailable" : undefined
    };
  });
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
    providerId: "sina",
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
    errorMessage: price === null ? "行情源S futures quote price is unavailable" : undefined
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
