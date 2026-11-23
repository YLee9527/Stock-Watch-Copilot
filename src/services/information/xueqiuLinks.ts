import type { StockIdentity } from "../../types/domain";

const origin = "https://www.xueqiu.com";

export const xueqiuWebsiteUrl = `${origin}/`;
export const xueqiuHotStocksUrl = `${origin}/hot/stock`;

export function xueqiuDiscussionUrl({ market, symbol }: StockIdentity): string | null {
  if (!["SH", "SZ", "BJ"].includes(market) || !/^\d{6}$/.test(symbol)) return null;
  return `${origin}/S/${market}${symbol}/hots`;
}

export const xueqiuNoteTag = "雪球";

export function normalizeXueqiuPostUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password
    || !["xueqiu.com", "www.xueqiu.com"].includes(url.hostname)) return null;

  const path = url.pathname.replace(/\/$/, "");
  if (!/^\/(?:-1|\d{1,20}|S\/(?:SH|SZ|BJ)\d{6})\/\d{1,20}$/.test(path)) return null;
  return `${origin}${path}`;
}
