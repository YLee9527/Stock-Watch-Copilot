import { openUrl } from "@tauri-apps/plugin-opener";
import { normalizeXueqiuPostUrl } from "./xueqiuLinks";
import { canUseTauriTransport } from "../market/marketTransport";

const ALLOWED_EXTERNAL_HOSTS = new Set([
  "finance.sina.com.cn",
  "vip.stock.finance.sina.com.cn",
  "stock.finance.sina.com.cn",
  "cj.sina.cn",
  "finance.eastmoney.com",
  "www.cninfo.com.cn",
  "static.cninfo.com.cn",
  "www.sse.com.cn",
  "www.szse.cn",
  "disc.static.szse.cn",
  "www.bse.cn",
  "stock.eastmoney.com",
  "data.eastmoney.com",
  "so.eastmoney.com",
  "gu.qq.com",
  "stockpage.10jqka.com.cn",
  "news.10jqka.com.cn"
]);

export function normalizeExternalUrl(value: string | null | undefined, baseUrl: string): string | null {
  if (!value?.trim()) return null;
  try {
    const normalized = new URL(value.trim().replace(/&amp;/gi, "&"), baseUrl);
    const xueqiuPage = normalized.origin === "https://www.xueqiu.com"
      && !normalized.search && !normalized.hash
      && (normalized.pathname === "/" || normalized.pathname === "/hot/stock" || /^\/S\/(SH|SZ|BJ)\d{6}\/hots$/.test(normalized.pathname));
    if (normalized.protocol !== "https:" || (!ALLOWED_EXTERNAL_HOSTS.has(normalized.hostname) && !xueqiuPage)) {
      return null;
    }
    normalized.username = "";
    normalized.password = "";
    return normalized.toString();
  } catch {
    return null;
  }
}

export async function openValidatedExternalUrl(value: string): Promise<boolean> {
  const normalized = normalizeXueqiuPostUrl(value) ?? normalizeExternalUrl(value, "https://finance.sina.com.cn/");
  if (!normalized) return false;
  if (canUseTauriTransport()) {
    await openUrl(normalized);
  } else if (typeof window !== "undefined") {
    return window.open(normalized, "_blank", "noopener,noreferrer") !== null;
  }
  return true;
}
