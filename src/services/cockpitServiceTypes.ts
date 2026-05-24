import type { AiInterpretation, BasicVariables, DataSourceKind, IntradayPageSummary, KLine, LargeBillSummary, PriceDistributionRow, ProviderSettings, Quote, StockStatus, TradePlan, TransactionHtmlSummary, WatchCondition, WatchGroup, WatchlistItem } from "../domain/types";
import type { RuntimeWatchEvent, EventQuoteInput, EventHoldingInput } from "../engine/watchEventEngine";
import type { ProviderHealth } from "../providers/marketDataProvider";
import type { DailyReview } from "./reviewService";

export interface CockpitQuote extends EventQuoteInput {
  group: string;
  sourceQuote: Quote;
}

export interface CockpitHolding extends EventHoldingInput {
  id?: string;
  quantity?: number;
  note?: string;
}

export interface IntradayEvidence {
  pageCount: number;
  estimatedTradeRows: number;
  largeBillCount: number;
  largeBillAmountText: string;
  priceDistributionPeak: string;
  basicVariableNote: string;
  providerId?: string;
  priceDistribution: PriceDistributionRow[];
  largeBillSummary?: LargeBillSummary;
  intradayPageSummary?: IntradayPageSummary;
  transactionHtmlSummary?: TransactionHtmlSummary;
  basicVariables?: BasicVariables;
}

export interface DashboardMetrics {
  marketTemperature: number;
  marketState: string;
  upCount: number;
  downCount: number;
  activeThemes: string[];
  holdingRiskCount: number;
  focusItems: string[];
}

export interface CockpitDataState {
  quotes: CockpitQuote[];
  events: RuntimeWatchEvent[];
  holdings: CockpitHolding[];
  tradePlans: TradePlan[];
  watchConditions: WatchCondition[];
  watchGroups: WatchGroup[];
  watchlistItems: WatchlistItem[];
  selectedGroupId?: string;
  providerSettings: ProviderSettings[];
  dailyReviews: Array<{
    id: string;
    tradeDate: string;
    summary: string;
    markdown: string;
    createdAt: string;
  }>;
  providerHealth: ProviderHealth[];
  selectedSymbol: string;
  selectedQuote?: CockpitQuote;
  klines: KLine[];
  intradayEvidence: IntradayEvidence;
  zoneAnalysis: {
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
  };
  dailyReview: DailyReview;
  insight: AiInterpretation;
  dashboardMetrics: DashboardMetrics;
  loading: boolean;
  error?: string;
  stale: boolean;
  lastUpdated?: string;
  source: DataSourceKind;
  quotesSource: DataSourceKind;
  eventsSource: DataSourceKind;
  holdingsSource: DataSourceKind;
  intradayEvidenceSource: DataSourceKind;
  providerHealthSource: DataSourceKind;
  reviewSource: DataSourceKind;
  warnings: string[];
  persistenceErrors: string[];
}

export interface HoldingInput {
  id?: string;
  symbol: string;
  name: string;
  quantity: number;
  costPrice: number;
  riskLine?: number;
  targetPrice?: number;
  note?: string;
}

export interface TradePlanInput {
  id?: string;
  symbol: string;
  title: string;
  thesis: string;
  observeZone?: string;
  riskZone?: string;
  pressureZone?: string;
  status?: "active" | "archived";
}

export interface WatchItemInput {
  symbol: string;
  name: string;
  groupId?: string;
}

export interface WatchGroupInput {
  name: string;
}

export interface WatchConditionInput {
  planId?: string;
  symbol: string;
  conditionType: string;
  operator: string;
  threshold: number;
  enabled?: boolean;
}

export function sourceTone(source: DataSourceKind): StockStatus {
  if (source === "real") return "strong";
  if (source === "cached" || source === "mixed") return "watch";
  return "calm";
}
