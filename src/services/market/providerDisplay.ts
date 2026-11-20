import type { MarketProviderId } from "../../types/domain";

export function formatMarketProviderName(providerId: MarketProviderId | undefined): string {
  switch (providerId) {
    case "sina":
      return "新浪财经";
    case "tencent":
      return "腾讯财经";
    case "eastmoney":
      return "东方财富";
    case "tonghuashun":
      return "同花顺";
    case "mock":
      return "模拟";
    default:
      return "--";
  }
}

export function marketProviderIcon(providerId: string): string | undefined {
  return ["sina", "tencent", "eastmoney", "tonghuashun"].includes(providerId)
    ? `${import.meta.env.BASE_URL}market-logos/${providerId}.png`
    : undefined;
}
