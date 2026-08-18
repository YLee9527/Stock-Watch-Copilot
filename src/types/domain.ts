export type MarketType = "SZ" | "SH" | "HK" | "US" | "ETF" | "FUTURES";

export type MarketProviderId = "mock" | "sina" | "tencent";

export type FloatingWindowInitialPosition = "topLeft" | "topRight" | "bottomLeft" | "bottomRight";

export type AiAnalysisProviderId = "openai-compatible";

export type AiAnalysisProviderType = "cli" | "openai-compatible" | "anthropic-compatible";

export type AiProviderStatusValue = "available" | "unavailable" | "checking" | "error";

export type AiAnalysisType = "quick" | "deep";

export type AiAnalysisHorizon = "short" | "medium" | "long";

export type AiAnalysisDepth = "quick" | "deep";

export type AiAnalysisReportStatus = "success" | "failed";

export type AiRiskLevel = "low" | "medium" | "high" | "veryHigh" | "unknown";

export type QuoteStatus = "ok" | "stale" | "not_found" | "error";

export type StockCardStatus = "watching" | "near_buy_price" | "near_sell_price" | "stale" | "error";

export type AlertKind = "near_buy" | "near_sell";

export type AlertStateStatus = "near" | "not_near";

export type StockIdentity = {
  market: MarketType;
  symbol: string;
};

export type StockLane = {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type StockCard = StockIdentity & {
  id: string;
  laneId: string;
  name: string;
  plannedBuyPrice: number | null;
  plannedSellPrice: number | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type StockTradeSide = "buy" | "sell";

export type StockTrade = {
  id: string;
  stockCardId: string;
  side: StockTradeSide;
  quantity: string;
  unitPrice: string;
  amount: string;
  executedAt: string;
  note: string;
  realizedProfit: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StockTradeMutation = Omit<StockTrade, "realizedProfit">;

export type StockPositionSummary = {
  stockCardId: string;
  hasTransactions: boolean;
  isClosed: boolean;
  positionQuantity: string;
  remainingCost: string;
  averageCost: string | null;
  realizedProfit: string;
  totalBuyAmount: string;
  totalSellAmount: string;
};

export type StockTradingContext = {
  card: StockCard;
  quote?: NormalizedQuote;
  trades: StockTrade[];
  summary: StockPositionSummary;
};

export type NormalizedQuote = StockIdentity & {
  providerSymbol: string;
  providerId: MarketProviderId;
  name: string;
  price: number | null;
  previousClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  changeAmount: number | null;
  changePercent: number | null;
  volume: number | null;
  turnoverAmount: number | null;
  currency?: string;
  tradingDate?: string;
  tradingTime?: string;
  updatedAt: string;
  status: QuoteStatus;
  raw?: string;
  errorMessage?: string;
};

export type KLineInterval = 5 | 15 | 30 | 60 | 240;

export type KLineRequest = {
  interval: KLineInterval;
  limit: number;
};

export type KLinePoint = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};

export type NormalizedKLineSeries = StockIdentity & {
  providerSymbol: string;
  providerId: MarketProviderId;
  interval: KLineInterval;
  points: KLinePoint[];
  updatedAt: string;
  status: QuoteStatus;
  errorMessage?: string;
};

export type ProviderCapability = {
  supportsBatch: boolean;
  supportsKLine: boolean;
  supportsAStock: boolean;
  supportsETF: boolean;
  supportsHK: boolean;
  supportsUS: boolean;
  supportsFutures: boolean;
  supportsRealtime: boolean;
  requiresApiKey: boolean;
  unofficial: boolean;
};

export type ProviderHealthStatus = "healthy" | "degraded" | "offline" | "unknown";

export type ProviderHealth = {
  providerId: MarketProviderId;
  status: ProviderHealthStatus;
  latencyMs?: number;
  checkedAt: string;
  message?: string;
};

export type MarketProviderDescriptor = {
  id: MarketProviderId;
  name: string;
  description: string;
  capability: ProviderCapability;
  enabled: boolean;
};

export type MarketProviderSettings = {
  activeProviderId: MarketProviderId;
  fallbackProviderIds: MarketProviderId[];
  autoRefreshEnabled: boolean;
  refreshIntervalMs: number;
  requestTimeoutMs: number;
  nearPriceThreshold: number;
  notificationsEnabled: boolean;
  notificationCooldownMs: number;
  notifyNearBuyEnabled: boolean;
  notifyNearSellEnabled: boolean;
  maxBatchSize: number;
  enableFallback: boolean;
  enableCacheFallback: boolean;
  staleAfterMs: number;
  launchAtLoginEnabled: boolean;
  floatingWindowInitialPosition: FloatingWindowInitialPosition;
  aiAnalysisProviderId: AiAnalysisProviderId;
  openaiCompatibleBaseUrl: string;
  openaiCompatibleModel: string;
  aiAnalysisTimeoutMs: number;
  defaultAnalysisType: AiAnalysisType;
  defaultAnalysisHorizon: AiAnalysisHorizon;
};

export type AiProviderStatus = {
  providerId: AiAnalysisProviderId;
  displayName: string;
  status: AiProviderStatusValue;
  version: string | null;
  executablePath: string | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
};

export type AiProviderConfig = {
  providerId: AiAnalysisProviderId;
  providerType: AiAnalysisProviderType;
  displayName: string;
  baseUrl?: string;
  model?: string;
  apiKeyRef?: string;
  timeoutMs: number;
  enabled: boolean;
};

export type AiNewsItem = {
  sourceName: string;
  title: string;
  url: string | null;
  publishedAt: string | null;
  summary: string;
  relevance: string | null;
};

export type AiNewsSnapshot = {
  hasNewsData: boolean;
  newsDataUpdatedAt: string | null;
  unavailableReason: string | null;
  items: AiNewsItem[];
};

export type AiAnalysisResult = {
  quoteJudgments: string[];
  newsJudgments: string[];
  aiReasoning: string[];
  referenceBuyRange: {
    low: number | null;
    high: number | null;
  };
  referenceSellRange: {
    low: number | null;
    high: number | null;
  };
  riskLevel: AiRiskLevel;
  summary: string;
  keyReasons: string[];
  mainRisks: string[];
  watchPoints: string[];
  disclaimer: string;
  limitations: string[];
  newsSnapshot: AiNewsSnapshot;
};

export type StockAnalysisReport = {
  id: string;
  stockCardId: string;
  market: MarketType;
  symbol: string;
  stockName: string;
  analysisProvider: AiAnalysisProviderId;
  analysisType: AiAnalysisType;
  analysisHorizon: AiAnalysisHorizon;
  analysisDepth: AiAnalysisDepth;
  inputSnapshotJson: string;
  newsSnapshotJson: string;
  resultJson: string;
  summary: string;
  riskLevel: AiRiskLevel;
  referenceBuyLow: number | null;
  referenceBuyHigh: number | null;
  referenceSellLow: number | null;
  referenceSellHigh: number | null;
  hasNewsData: boolean;
  newsDataUpdatedAt: string | null;
  quoteUpdatedAt: string | null;
  analysisStartedAt: string;
  analysisCompletedAt: string | null;
  status: AiAnalysisReportStatus;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AnalyzedStock = {
  stockCardId: string;
  market: MarketType;
  symbol: string;
  stockName: string;
  latestReportId: string;
  latestAnalysisCompletedAt: string | null;
  riskLevel: AiRiskLevel;
  hasNewsData: boolean;
  reportCount: number;
};

export type StockAnalysisRequest = {
  stockCardId: string;
  market: MarketType;
  symbol: string;
  stockName: string;
  currentQuote: NormalizedQuote | null;
  quoteUpdatedAt: string | null;
  plannedBuyPrice: number | null;
  plannedSellPrice: number | null;
  nearPriceThreshold: number;
  activeProviderId: MarketProviderId;
  recentQuoteCache: NormalizedQuote[];
  analysisProviderId: AiAnalysisProviderId;
  analysisType: AiAnalysisType;
  analysisHorizon: AiAnalysisHorizon;
  analysisDepth: AiAnalysisDepth;
  timeoutMs: number;
  latestAnalysisResult?: StockAnalysisReport | null;
};

export type QuoteError = StockIdentity & {
  providerId: MarketProviderId;
  code: "timeout" | "network" | "parse_error" | "not_found" | "unsupported_market" | "unknown";
  message: string;
};

export type QuoteRefreshResult = {
  providerId: MarketProviderId;
  effectiveProviderId: MarketProviderId;
  requested: number;
  succeeded: number;
  failed: number;
  quotes: NormalizedQuote[];
  errors: QuoteError[];
  startedAt: string;
  finishedAt: string;
};

export type AppState = {
  schemaVersion: 2;
  lanes: StockLane[];
  cards: StockCard[];
  settings: MarketProviderSettings;
};

export type AlertState = {
  stockCardId: string;
  alertKind: AlertKind;
  targetPrice: number;
  lastState: AlertStateStatus;
  lastNotifiedAt: string | null;
  lastEnteredAt: string | null;
  updatedAt: string;
};

export type AlertEvent = {
  id: string;
  stockCardId: string;
  market: MarketType;
  symbol: string;
  alertKind: AlertKind;
  targetPrice: number;
  currentPrice: number;
  message: string;
  notifiedAt: string;
  createdAt: string;
};

export type TraySummary = {
  activeProviderId: MarketProviderId;
  effectiveProviderId: MarketProviderId;
  autoRefreshEnabled: boolean;
  notificationsEnabled: boolean;
  nearBuyCount: number;
  nearSellCount: number;
  errorCount: number;
  lastUpdatedAt: string;
  floatingPinnedCount: number;
};

export type FloatingStockWindow = {
  stockCardId: string;
  isPinned: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
};

export type SharedFloatingWindowState = {
  isVisible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  updatedAt: string;
};

export type FloatingStockSnapshot = {
  stockCardId: string;
  card: StockCard;
  quote?: NormalizedQuote;
  status: StockCardStatus;
  nearPriceThreshold: number;
  language?: string;
};

export type ContextMenuState = {
  cardId: string;
  x: number;
  y: number;
};
