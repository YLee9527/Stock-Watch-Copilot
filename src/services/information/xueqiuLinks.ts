import type { StockIdentity } from "../../types/domain";

const origin = "https://www.xueqiu.com";

export const xueqiuWebsiteUrl = `${origin}/`;
export const xueqiuHotStocksUrl = `${origin}/hot/stock`;

export function xueqiuDiscussionUrl({ market, symbol }: StockIdentity): string | null {
  if (!["SH", "SZ", "BJ"].includes(market) || !/^\d{6}$/.test(symbol)) return null;
  return `${origin}/S/${market}${symbol}/hots`;
}
