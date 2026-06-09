import type { MarketProviderId } from "../../types/domain";

export function formatMarketProviderName(providerId: MarketProviderId | undefined): string {
  switch (providerId) {
    case "sina":
      return "行情源S";
    case "tencent":
      return "行情源T";
    case "mock":
      return "模拟";
    default:
      return "--";
  }
}
