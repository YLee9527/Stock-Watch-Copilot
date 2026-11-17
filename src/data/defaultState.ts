import type { AppState, MarketProviderSettings, StockCard, StockLane } from "../types/domain";
import { isAnyMarketTrading } from "../services/market/tradingHours";
import { toAshareInstrumentId } from "../services/market/securityIdentity";

const now = "2026-06-02T00:00:00.000Z";

export const defaultMarketProviderSettings: MarketProviderSettings = {
  quoteProviderId: "sina",
  quoteFallbackProviderIds: ["tencent"],
  chartProviderId: "sina",
  chartFallbackProviderIds: [],
  autoRefreshEnabled: false,
  refreshIntervalMs: 3000,
  requestTimeoutMs: 5000,
  nearPriceThreshold: 0.01,
  notificationsEnabled: false,
  notificationCooldownMs: 1800000,
  notifyNearBuyEnabled: true,
  notifyNearSellEnabled: true,
  notifyTaskCompletedEnabled: true,
  maxBatchSize: 50,
  enableQuoteFallback: true,
  enableChartFallback: true,
  enableCacheFallback: true,
  staleAfterMs: 15000,
  launchAtLoginEnabled: false,
  floatingWindowInitialPosition: "topRight",
  aiAnalysisProviderId: "openai-compatible",
  openaiCompatibleBaseUrl: "",
  openaiCompatibleModel: "",
  aiAnalysisPrompt: "",
  technicalAiPrompt: "",
  technicalAiIncludeChartImage: false,
  aiAnalysisTimeoutMs: 90000,
  defaultAnalysisType: "quick",
  defaultAnalysisHorizon: "short"
};

export const defaultLanes: StockLane[] = [
  { id: "lane-new-energy", name: "新能源", sortOrder: 0, createdAt: now, updatedAt: now },
  { id: "lane-ai", name: "AI / 算力", sortOrder: 1, createdAt: now, updatedAt: now },
  { id: "lane-etf", name: "ETF", sortOrder: 2, createdAt: now, updatedAt: now },
  { id: "lane-hk", name: "港股", sortOrder: 3, createdAt: now, updatedAt: now },
  { id: "lane-us", name: "美股", sortOrder: 4, createdAt: now, updatedAt: now }
];

export const defaultCards: StockCard[] = [
  createDefaultCard("card-300750", "lane-new-energy", "SZ", "300750", 0, null, 203.4, true),
  createDefaultCard("card-002050", "lane-new-energy", "SZ", "002050", 1, 45, null, true),
  createDefaultCard("card-002594", "lane-new-energy", "SZ", "002594", 2),
  createDefaultCard("card-300274", "lane-new-energy", "SZ", "300274", 3),
  createDefaultCard("card-300308", "lane-ai", "SZ", "300308", 0, null, 188, true),
  createDefaultCard("card-300502", "lane-ai", "SZ", "300502", 1),
  createDefaultCard("card-601138", "lane-ai", "SH", "601138", 2),
  createDefaultCard("card-000977", "lane-ai", "SZ", "000977", 3, 41.5, null, true),
  createDefaultCard("card-510300", "lane-etf", "SH", "510300", 0),
  createDefaultCard("card-513100", "lane-etf", "SH", "513100", 1, null, 1.49),
  createDefaultCard("card-588000", "lane-etf", "SH", "588000", 2, 0.92, null, true),
  createDefaultCard("card-159915", "lane-etf", "SZ", "159915", 3),
  createDefaultCard("card-00700", "lane-hk", "HK", "00700", 0, null, null, true),
  createDefaultCard("card-01810", "lane-hk", "HK", "01810", 1),
  createDefaultCard("card-03690", "lane-hk", "HK", "03690", 2, null, null, true),
  createDefaultCard("card-aapl", "lane-us", "US", "AAPL", 0),
  createDefaultCard("card-nvda", "lane-us", "US", "NVDA", 1, null, 910, true),
  createDefaultCard("card-msft", "lane-us", "US", "MSFT", 2)
];

export const defaultAppState: AppState = createDefaultAppState();

export function createDefaultAppState(date = new Date()): AppState {
  const cards = defaultCards.map((card) => ({ ...card }));

  return {
    schemaVersion: 2,
    lanes: defaultLanes.map((lane) => ({ ...lane })),
    cards,
    settings: {
      ...defaultMarketProviderSettings,
      autoRefreshEnabled: isAnyMarketTrading(
        cards.map((card) => card.market),
        date
      )
    }
  };
}

function createDefaultCard(
  id: string,
  laneId: string,
  market: StockCard["market"],
  symbol: string,
  sortOrder: number,
  plannedBuyPrice: number | null = null,
  plannedSellPrice: number | null = null,
  _legacyPinned = false
): StockCard {
  return {
    id,
    instrumentId: toAshareInstrumentId({ market, symbol }),
    laneId,
    market,
    symbol,
    name: `${market} ${symbol}`,
    plannedBuyPrice,
    plannedSellPrice,
    sortOrder,
    createdAt: now,
    updatedAt: now
  };
}
