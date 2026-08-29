import type { StockIdentity } from "../../types/domain";

export function toAshareInstrumentId(identity: StockIdentity): string | undefined {
  const symbol = identity.symbol.trim().toUpperCase();
  if (!/^\d{6}$/.test(symbol)) return undefined;
  if (identity.market === "SH" && symbol.startsWith("6")) return `CN:SH:${symbol}`;
  if (identity.market === "SZ" && /^(0|3)/.test(symbol)) return `CN:SZ:${symbol}`;
  if (identity.market === "BJ" && /^(4|8|9)/.test(symbol)) return `CN:BJ:${symbol}`;
  return undefined;
}
