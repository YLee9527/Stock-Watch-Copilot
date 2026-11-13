import type { MarketType, ProviderCapability, ProviderFeatureId } from "../../types/domain";

const A_SHARE_MARKETS: MarketType[] = ["SH", "SZ", "BJ"];

export const SINA_CAPABILITY: ProviderCapability = {
  supportsBatch: true,
  supportsQuote: true,
  supportsKLine: true,
  supportsIntraday: false,
  supportsAStock: true,
  supportsETF: true,
  supportsHK: false,
  supportsUS: false,
  supportsFutures: true,
  supportsRealtime: true,
  requiresApiKey: false,
  unofficial: true,
  features: {
    quote: feature([...A_SHARE_MARKETS, "ETF", "FUTURES"], true, true, true),
    kline: feature([...A_SHARE_MARKETS, "ETF"], false, false, true),
    intraday: feature([], false, true, true),
    marketUniverse: feature(A_SHARE_MARKETS, true, true, true),
    companyInfo: feature(["SH", "SZ"], false, false, true),
    fundamentals: feature([], false, false, true),
    events: feature([], false, false, true),
    research: feature(["SH", "SZ"], false, false, true)
  }
};

export const TENCENT_CAPABILITY: ProviderCapability = {
  supportsBatch: true,
  supportsQuote: true,
  supportsKLine: false,
  supportsIntraday: true,
  supportsAStock: true,
  supportsETF: true,
  supportsHK: true,
  supportsUS: true,
  supportsFutures: false,
  supportsRealtime: true,
  requiresApiKey: false,
  unofficial: true,
  features: {
    quote: feature([...A_SHARE_MARKETS, "ETF", "HK", "US"], true, true, true),
    intraday: feature([...A_SHARE_MARKETS, "ETF", "HK", "US"], false, true, true)
  }
};

export const MOCK_CAPABILITY: ProviderCapability = {
  supportsBatch: true,
  supportsQuote: true,
  supportsKLine: true,
  supportsIntraday: false,
  supportsAStock: true,
  supportsETF: true,
  supportsHK: true,
  supportsUS: true,
  supportsFutures: true,
  supportsRealtime: false,
  requiresApiKey: false,
  unofficial: false,
  features: {
    quote: feature([...A_SHARE_MARKETS, "ETF", "HK", "US", "FUTURES"], true, false, false),
    kline: feature([...A_SHARE_MARKETS, "ETF", "HK", "US", "FUTURES"], false, false, false)
  }
};

export function supportsProviderFeature(
  capability: ProviderCapability,
  featureId: ProviderFeatureId,
  market: MarketType
): boolean {
  return capability.features[featureId]?.supportedMarkets.includes(market) ?? false;
}

function feature(
  supportedMarkets: MarketType[],
  supportsBatch: boolean,
  realtime: boolean,
  unofficial: boolean
) {
  return { supportedMarkets, supportsBatch, realtime, unofficial };
}
