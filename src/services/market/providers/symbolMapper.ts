import type { MarketProviderId, StockIdentity } from "../../../types/domain";

export function toProviderSymbol(input: StockIdentity, providerId: MarketProviderId): string {
  const symbol = input.symbol.trim().toUpperCase();

  if (providerId === "sina") {
    return toSinaSymbol(input.market, symbol);
  }

  if (providerId === "tencent") {
    return toTencentSymbol(input.market, symbol);
  }

  return `${input.market}:${symbol}`;
}

function toSinaSymbol(market: StockIdentity["market"], symbol: string): string {
  switch (market) {
    case "SH":
      return `sh${symbol}`;
    case "SZ":
      return `sz${symbol}`;
    case "BJ":
      return `bj${symbol}`;
    case "ETF":
      return `${inferAStockExchange(symbol)}${symbol}`;
    case "FUTURES":
      return `nf_${symbol}`;
    case "HK":
    case "US":
      throw new Error(`行情源S does not support ${market} in this MVP`);
    default:
      return symbol;
  }
}

function toTencentSymbol(market: StockIdentity["market"], symbol: string): string {
  switch (market) {
    case "SH":
      return `sh${symbol}`;
    case "SZ":
      return `sz${symbol}`;
    case "BJ":
      return `bj${symbol}`;
    case "ETF":
      return `${inferAStockExchange(symbol)}${symbol}`;
    case "HK":
      return `hk${symbol.padStart(5, "0")}`;
    case "US":
      return `us${symbol}`;
    case "FUTURES":
      return symbol;
    default:
      return symbol;
  }
}

function inferAStockExchange(symbol: string): "sh" | "sz" {
  if (symbol.startsWith("5") || symbol.startsWith("6")) {
    return "sh";
  }

  return "sz";
}
