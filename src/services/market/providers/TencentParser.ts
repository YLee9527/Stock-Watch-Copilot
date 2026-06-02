import type { NormalizedQuote, StockIdentity } from "../../../types/domain";
import { computeChange, createErrorQuote, parseNumber, splitTencentTimestamp } from "./providerUtils";
import { toProviderSymbol } from "./symbolMapper";

export function parseTencentQuotes(text: string, inputs: StockIdentity[]): NormalizedQuote[] {
  const rows = parseTencentRows(text);
  const updatedAt = new Date().toISOString();

  return inputs.map((input) => {
    const providerSymbol = toProviderSymbol(input, "tencent");
    const fields = rows.get(providerSymbol);

    if (!fields || fields.length < 35) {
      return createErrorQuote(input, "tencent", `Tencent quote not found for ${providerSymbol}`, "not_found");
    }

    const price = parseNumber(fields[3]);
    const previousClose = parseNumber(fields[4]);
    const change = computeChange(price, previousClose);
    const timestamp = splitTencentTimestamp(fields[30]);
    const name = fields[1]?.trim() || `${input.market} ${input.symbol.toUpperCase()}`;

    return {
      market: input.market,
      symbol: input.symbol.trim().toUpperCase(),
      providerSymbol,
      providerId: "tencent",
      name,
      price,
      previousClose,
      open: parseNumber(fields[5]),
      high: parseNumber(fields[33]),
      low: parseNumber(fields[34]),
      changeAmount: parseNumber(fields[31]) ?? change.changeAmount,
      changePercent: parseNumber(fields[32]) ?? change.changePercent,
      volume: parseNumber(fields[36]),
      turnoverAmount: parseNumber(fields[37]),
      currency: currencyForMarket(input.market),
      tradingDate: timestamp.tradingDate,
      tradingTime: timestamp.tradingTime,
      updatedAt,
      status: price === null ? "error" : "ok",
      raw: fields.join("~"),
      errorMessage: price === null ? "Tencent quote price is unavailable" : undefined
    };
  });
}

function parseTencentRows(text: string): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  const pattern = /v_([^=]+)="([^"]*)";/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    rows.set(match[1], match[2].split("~"));
  }

  return rows;
}

function currencyForMarket(market: StockIdentity["market"]): string {
  switch (market) {
    case "HK":
      return "HKD";
    case "US":
      return "USD";
    default:
      return "CNY";
  }
}
