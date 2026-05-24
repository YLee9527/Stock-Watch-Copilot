export type ProviderId = "sina" | "local-cache" | "mock" | "custom";
export type StockMarket = "sh" | "sz";
export type StockStatus = "strong" | "watch" | "risk" | "calm";
export type EventSeverity = "info" | "watch" | "risk";
export type AiProviderId = "template" | "openai" | "anthropic" | "codex" | "claude-code";
export type DataSourceKind = "real" | "cached" | "mock" | "mixed";

export interface UnifiedSymbol {
  symbol: string;
  market: StockMarket;
  code: string;
  name: string;
}

export interface Quote {
  symbol: string;
  name: string;
  price: number;
  open: number;
  prevClose: number;
  high: number;
  low: number;
  bid?: number;
  ask?: number;
  volumeShares: number;
  amount: number;
  change: number;
  changePercent: number;
  tradeDate: string;
  tradeTime: string;
  providerId: ProviderId;
  receivedAt: string;
}

export interface KLine {
  symbol: string;
  scaleMinutes: number;
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  providerId: ProviderId;
}

export interface IntradayPageSummary {
  symbol: string;
  tradeDate: string;
  pageCount: number;
  firstWindow?: string;
  lastWindow?: string;
  providerId: ProviderId;
}

export interface TransactionHtmlSummary {
  symbol: string;
  tradeDate: string;
  page: number;
  estimatedRowCount: number;
  providerId: ProviderId;
}

export interface LargeBillSummary {
  symbol: string;
  name: string;
  tradeDate: string;
  minVolume: number;
  totalVolume: number;
  totalAmount: number;
  averagePrice: number;
  buyVolume: number;
  buyAmount: number;
  sellVolume: number;
  sellAmount: number;
  stockVolume: number;
  stockAmount: number;
  providerId: ProviderId;
}

export interface PriceDistributionRow {
  symbol: string;
  trade: number;
  volume: number;
  percent: number;
  providerId: ProviderId;
}

export interface BasicVariables {
  symbol: string;
  stockName?: string;
  stockType?: string;
  totalCapital?: number;
  currentCapital?: number;
  epsTtm?: number;
  netAssetPerShare?: number;
  correlatedHkStock?: string;
  providerId: ProviderId;
}

export interface WatchGroup {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: string;
}

export interface WatchlistItem {
  id: string;
  symbol: string;
  name: string;
  groupId: string;
  pinned: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface WatchEvent {
  id: string;
  symbol: string;
  type: string;
  title: string;
  summary: string;
  severity: EventSeverity;
  status: StockStatus;
  occurredAt: string;
  quoteSnapshotId?: string;
  metadata?: Record<string, unknown>;
}

export interface WatchCondition {
  id: string;
  planId: string;
  symbol: string;
  conditionType: string;
  operator: string;
  threshold: number;
  enabled: boolean;
  createdAt: string;
}

export interface Holding {
  id: string;
  symbol: string;
  name: string;
  quantity: number;
  costPrice: number;
  riskLine?: number;
  targetPrice?: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TradePlan {
  id: string;
  symbol: string;
  title: string;
  thesis: string;
  observeZone?: string;
  riskZone?: string;
  pressureZone?: string;
  stopCondition?: string;
  targetCondition?: string;
  status: "active" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface ZoneAnalysis {
  id: string;
  symbol: string;
  currentPrice: number;
  observeZone: string;
  pressureZone: string;
  riskZone: string;
  noAdvantageZone: string;
  reasons: string[];
  generatedAt: string;
  disclaimer: string;
}

export interface AiInterpretation {
  id: string;
  providerId: AiProviderId;
  targetType: "event" | "zone" | "holding" | "review";
  targetId: string;
  title: string;
  summary: string;
  severity: EventSeverity;
  reasons: string[];
  risks: string[];
  watchPoints: string[];
  disclaimer: string;
  createdAt: string;
  sourceProviderId?: AiProviderId;
  fallbackReason?: string;
}

export interface ProviderSettings {
  id: ProviderId | AiProviderId;
  kind: "market-data" | "ai";
  enabled: boolean;
  priority: number;
  configJson: Record<string, unknown>;
  updatedAt: string;
}
