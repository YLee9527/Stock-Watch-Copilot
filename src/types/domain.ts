export type MarketType = "SZ" | "SH" | "HK" | "US" | "ETF";

export type MarketProviderId = "mock" | "sina" | "tencent";

export type FloatingWindowInitialPosition = "topLeft" | "topRight" | "bottomLeft" | "bottomRight";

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

export type ProviderCapability = {
  supportsBatch: boolean;
  supportsAStock: boolean;
  supportsETF: boolean;
  supportsHK: boolean;
  supportsUS: boolean;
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
