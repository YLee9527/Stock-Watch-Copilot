import type { MarketProviderSettings } from "../../types/domain";

export function runtimeMarketSettings(settings: MarketProviderSettings): MarketProviderSettings {
  return import.meta.env.VITE_E2E === "1"
    ? {
        ...settings,
        quoteProviderId: "mock",
        quoteFallbackProviderIds: [],
        chartProviderId: "mock",
        chartFallbackProviderIds: []
      }
    : settings;
}

