import type { MarketProviderId } from "../../types/domain";

export function formatMarketProviderName(providerId: MarketProviderId | undefined): string {
  switch (providerId) {
    case "sina":
      return "行情源S";
    case "tencent":
      return "行情源T";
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
