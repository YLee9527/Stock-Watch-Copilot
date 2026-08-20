import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

const ALLOWED_EXTERNAL_HOSTS = new Set([
  "finance.sina.com.cn",
  "vip.stock.finance.sina.com.cn",
  "stock.finance.sina.com.cn",
  "cj.sina.cn"
]);

export function normalizeExternalUrl(value: string | null | undefined, baseUrl: string): string | null {
  if (!value?.trim()) return null;
  try {
    const normalized = new URL(value.trim().replace(/&amp;/gi, "&"), baseUrl);
    if (normalized.protocol !== "https:" || !ALLOWED_EXTERNAL_HOSTS.has(normalized.hostname)) {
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
  const normalized = normalizeExternalUrl(value, "https://finance.sina.com.cn/");
  if (!normalized) return false;
  if (isTauri()) {
    await openUrl(normalized);
  } else if (typeof window !== "undefined") {
    window.open(normalized, "_blank", "noopener,noreferrer");
  }
  return true;
}
