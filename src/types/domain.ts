export type MarketType = "SZ" | "SH" | "BJ" | "HK" | "US" | "ETF" | "FUTURES";

export type MarketProviderId = "mock" | "sina" | "tencent" | "eastmoney" | "tonghuashun";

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
  rowVersion?: number;
};

export type StockCard = StockIdentity & {
  id: string;
  instrumentId?: string;
  laneId: string;
  name: string;
  plannedBuyPrice: number | null;
  plannedSellPrice: number | null;
  plannedBuyQuantity?: string | null;
  plannedSellQuantity?: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  rowVersion?: number;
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
  quoteProviderId: MarketProviderId;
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

export type ChartInterval = "5m" | "15m" | "30m" | "60m" | "1d" | "1w" | "1mo";

export type ChartRequest =
  | { kind: "kline"; interval: ChartInterval; limit: number }
  | { kind: "intraday"; limit: number };

export type KLinePoint = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};

export type KLineSeries = StockIdentity & {
  kind: "kline";
  providerSymbol: string;
  chartProviderId: MarketProviderId;
  interval: ChartInterval;
  points: KLinePoint[];
  updatedAt: string;
};

export type IntradayPoint = {
  time: string;
  price: number;
  averagePrice: number | null;
  volume: number | null;
};

export type IntradaySeries = StockIdentity & {
  kind: "intraday";
  providerSymbol: string;
  chartProviderId: MarketProviderId;
  points: IntradayPoint[];
  updatedAt: string;
  tradingDate: string;
  previousClose: number | null;
};

export type NormalizedChartSeries = KLineSeries | IntradaySeries;

export type ProviderOperation = "quote" | "chart";

export type ProviderErrorCode =
  | "timeout"
  | "network"
  | "rate_limited"
  | "server_error"
  | "parse_error"
  | "not_found"
  | "unsupported_market"
  | "unsupported_capability"
  | "invalid_request"
  | "auth_error"
  | "cancelled"
  | "unknown";

export type ProviderError = StockIdentity & {
  operation: ProviderOperation;
  providerId: MarketProviderId;
  code: ProviderErrorCode;
  message: string;
  retryAfterMs?: number;
};

export type ProviderResult<T> = { ok: true; data: T } | { ok: false; error: ProviderError };

export type ChartLoadResult = {
  requestedChartProviderId: MarketProviderId;
  effectiveChartProviderId: MarketProviderId;
  series: NormalizedChartSeries | null;
  error?: ProviderError;
  attempts: ProviderError[];
};

export type MetricResult<T> =
  | { status: "available"; value: T }
  | {
      status: "unavailable";
      reason: "insufficient_data" | "invalid_data";
      requiredPoints: number;
      actualPoints: number;
    };

export type TechnicalDirection = "up" | "flat" | "down";
export type TechnicalStrength = "very_bullish" | "bullish" | "neutral" | "bearish" | "very_bearish";
export type TechnicalFactor = "shortTrend" | "mediumTrend" | "macd" | "rsi" | "structure" | "volume";

export type MovingAverageValue = {
  period: 5 | 10 | 20 | 60;
  value: number;
  baseValue: number;
  slopeLookbackBars: number;
  percentPerBar: number;
  atrPerBar: number | null;
  direction: TechnicalDirection;
};

export type MacdValue = {
  dif: number;
  dea: number;
  histogram: number;
  previousHistogram: number;
  cross: "golden" | "death" | "none";
};

export type RsiValue = {
  value: number;
  zone: "oversold" | "weak" | "neutral" | "strong" | "overbought";
};

export type AtrValue = {
  value: number;
  percent: number;
  percentile: number | null;
  volatility: "low" | "medium" | "high";
};

export type VolumeValue = {
  current: number;
  average20: number;
  ratio: number;
  state: "expanding" | "normal" | "contracting";
  priceDirection: TechnicalDirection;
  relation: "price_up_volume_up" | "price_down_volume_up" | "price_up_volume_down" | "price_down_volume_down" | "neutral";
};

export type TrendValue = {
  direction: TechnicalDirection;
  strength: "strong" | "moderate" | "weak";
  evidence: string[];
};

export type SwingPoint = {
  kind: "high" | "low";
  time: string;
  price: number;
  index: number;
};

export type MarketStructureValue = {
  state: "higher_high_higher_low" | "lower_high_lower_low" | "mixed";
  recentHighs: SwingPoint[];
  recentLows: SwingPoint[];
};

export type PriceZone = {
  id: string;
  side: "support" | "resistance";
  low: number;
  high: number;
  center: number;
  touches: number;
  lastTouchedAt: string;
  basis: Array<"pivot" | "range_extreme" | "moving_average">;
};

export type CandlePattern = {
  id: string;
  type: "doji" | "hammer" | "shooting_star" | "bullish_engulfing" | "bearish_engulfing";
  bias: "bullish" | "neutral" | "bearish";
  time: string;
};

export type TechnicalAnalysisStatus = "ready" | "partial" | "insufficient_data";

export type TechnicalAnalysisResult = StockIdentity & {
  version: 1;
  status: TechnicalAnalysisStatus;
  rulesVersion: string;
  interval: ChartInterval;
  chartProviderId: MarketProviderId;
  sourceFingerprint: string;
  pointCount: number;
  firstPointTime: string | null;
  lastPointTime: string | null;
  currentClose: number | null;
  movingAverages: {
    ma5: MetricResult<MovingAverageValue>;
    ma10: MetricResult<MovingAverageValue>;
    ma20: MetricResult<MovingAverageValue>;
    ma60: MetricResult<MovingAverageValue>;
  };
  macd: MetricResult<MacdValue>;
  rsi14: MetricResult<RsiValue>;
  atr14: MetricResult<AtrValue>;
  volume: MetricResult<VolumeValue>;
  shortTrend: MetricResult<TrendValue>;
  mediumTrend: MetricResult<TrendValue>;
  marketStructure: MetricResult<MarketStructureValue>;
  supports: PriceZone[];
  resistances: PriceZone[];
  patterns: CandlePattern[];
  warnings: string[];
};

export type TechnicalMessage = {
  code: string;
  params: Record<string, string | number>;
  evidenceIds: string[];
};

export type PlanPriceRelation =
  | "inside_support"
  | "inside_resistance"
  | "near_support"
  | "near_resistance"
  | "above_resistance"
  | "below_support"
  | "between_zones"
  | "no_reference";

export type PlanPriceAssessment = {
  side: "buy" | "sell";
  price: number;
  distanceAmount: number;
  distancePercent: number;
  relation: PlanPriceRelation;
  matchedZoneId: string | null;
};

export type TechnicalWatchCondition = {
  id: string;
  kind: "resistance_breakout" | "support_hold" | "support_breakdown";
  interval: ChartInterval;
  zone: PriceZone;
  trigger: {
    field: "close" | "low";
    operator: "crosses_above" | "enters_zone_then_closes_above" | "crosses_below";
    value: number;
    confirmationBars: number;
    minimumVolumeRatio: number | null;
  };
  message: TechnicalMessage;
};

export type TechnicalAlertMatchState = "armed" | "matched";
export type TechnicalAlertEvaluationStatus = "ready" | "unsupported_version" | "data_unavailable" | "calendar_unavailable" | "provider_error" | "paused";
export type TechnicalAlertCrossDirection = "golden" | "death" | "both";
export type TechnicalMovingAveragePeriod = 5 | 10 | 20 | 60;

export type TechnicalAlertCondition =
  | { kind: "resistance_breakout"; zone: PriceZone; minimumVolumeRatio: number }
  | { kind: "support_hold"; zone: PriceZone; confirmationBars: number }
  | { kind: "support_breakdown"; zone: PriceZone; minimumVolumeRatio: number }
  | { kind: "volume_expansion"; minimumVolumeRatio: number }
  | { kind: "macd_cross"; direction: TechnicalAlertCrossDirection }
  | {
      kind: "ma_cross";
      fastPeriod: TechnicalMovingAveragePeriod;
      slowPeriod: TechnicalMovingAveragePeriod;
      direction: TechnicalAlertCrossDirection;
    };

export type TechnicalAlertSubscriptionRevision = {
  id: string;
  subscriptionId: string;
  revisionNumber: number;
  interval: ChartInterval;
  condition: TechnicalAlertCondition;
  technicalRulesVersion: string;
  alertEvaluatorContractVersion: string;
  createdAt: string;
};

export type TechnicalAlertSubscription = StockIdentity & {
  id: string;
  stockCardId: string;
  enabled: boolean;
  currentRevisionId: string;
  currentRevision: TechnicalAlertSubscriptionRevision;
  matchState: TechnicalAlertMatchState;
  evaluationStatus: TechnicalAlertEvaluationStatus;
  signatureVersion: string;
  conditionSignature: string;
  marketCalendarVersion: string | null;
  lastEvaluationAttemptAt: string | null;
  consecutiveFailures: number;
  lastEvaluationErrorCode: string | null;
  lastEvaluationErrorMessage: string | null;
  nextEvaluationAt: string | null;
  lastEvaluatedBarTime: string | null;
  lastTriggeredAt: string | null;
  lastNotifiedAt: string | null;
  recoveryGapFrom: string | null;
  recoveryGapTo: string | null;
  recoveryGapReason: string | null;
  recoveryGapProviderId: MarketProviderId | null;
  recoveryGapFirstDetectedAt: string | null;
  recoveryGapLastAttemptedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TechnicalAlertEvidence = {
  previousClose: number | null;
  close: number;
  low: number;
  volumeRatio: number | null;
  macdDif: number | null;
  macdDea: number | null;
  fastMa: number | null;
  slowMa: number | null;
};

export type TechnicalAlertEvent = StockIdentity & {
  id: string;
  idempotencyKey: string;
  subscriptionId: string;
  revisionId: string;
  stockCardId: string;
  interval: ChartInterval;
  conditionMatchKey: string;
  condition: TechnicalAlertCondition;
  technicalRulesVersion: string;
  alertEvaluatorContractVersion: string;
  marketCalendarVersion: string | null;
  completedBarTime: string;
  evidence: TechnicalAlertEvidence;
  messageCode: string;
  messageParams: Record<string, string | number>;
  evaluationMode: "live" | "catch_up";
  notificationStatus: "not_requested" | "pending" | "sent" | "suppressed" | "failed";
  notificationError: string | null;
  triggeredAt: string;
  createdAt: string;
};

export type TechnicalIndicatorPoint = {
  time: string;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
  ma60: number | null;
  macdDif: number | null;
  macdDea: number | null;
  macdHistogram: number | null;
  rsi14: number | null;
  volumeAverage20: number | null;
  volumeRatio: number | null;
};

export type TechnicalIndicatorSeries = {
  points: TechnicalIndicatorPoint[];
};

export type ChartDisplayPreferences = {
  stockCardId: string;
  interval: ChartInterval;
  ma5: boolean;
  ma10: boolean;
  ma20: boolean;
  ma60: boolean;
  priceLevels: boolean;
  plannedPrices: boolean;
  includeFarPlannedPrices: boolean;
  volume: boolean;
  macd: boolean;
  rsi: boolean;
  updatedAt: string;
};

export type StockTimelineSourceType =
  | "trade"
  | "plan_price_change"
  | "technical_alert"
  | "price_alert"
  | "technical_ai_report"
  | "ai_report"
  | "review_note";

export type StockTimelineCursor = {
  occurredAt: string;
  sourceRank: number;
  sourceId: string;
};

export type StockTimelineItem = {
  stockCardId: string;
  sourceType: StockTimelineSourceType;
  sourceId: string;
  sourceRank: number;
  occurredAt: string;
  titleCode: string;
  titleParams: Record<string, string | number>;
  detailCode: string;
  detailParams: Record<string, string | number>;
  payloadJson: string;
  tags: string[];
};

export type StockTimelinePage = {
  items: StockTimelineItem[];
  nextCursor: StockTimelineCursor | null;
};

export type StockReviewNote = {
  id: string;
  stockCardId: string;
  content: string;
  tags: string[];
  occurredAt: string;
  createdAt: string;
  updatedAt: string;
};

export type TechnicalInterpretationResult = StockIdentity & {
  version: 1;
  rulesVersion: string;
  interval: ChartInterval;
  sourceFingerprint: string;
  analysisInputFingerprint: string;
  overall: MetricResult<TechnicalStrength>;
  trend: MetricResult<TechnicalStrength>;
  momentum: MetricResult<TechnicalStrength>;
  volume: MetricResult<"confirming" | "diverging" | "normal" | "contracting">;
  volatility: MetricResult<"low" | "medium" | "high">;
  supports: PriceZone[];
  resistances: PriceZone[];
  plannedBuy: PlanPriceAssessment | null;
  plannedSell: PlanPriceAssessment | null;
  summary: TechnicalMessage[];
  signals: TechnicalMessage[];
  risks: TechnicalMessage[];
  watchConditions: TechnicalWatchCondition[];
  limitations: string[];
};

export type TechnicalAiQuoteSnapshot = {
  price: number | null;
  previousClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  changeAmount: number | null;
  changePercent: number | null;
  volume: number | null;
  turnoverAmount: number | null;
  quoteProviderId: MarketProviderId;
  tradingDate: string | null;
  tradingTime: string | null;
};

export type TechnicalAiChartImage = {
  mimeType: "image/png";
  dataUrl: string;
  width: number;
  height: number;
  sourceFingerprint: string;
};

export type TechnicalAiStatement = {
  text: string;
  evidenceIds: string[];
};

export type TechnicalAiResult = {
  summary: TechnicalAiStatement;
  reasons: TechnicalAiStatement[];
  plannedBuyCommentary: TechnicalAiStatement | null;
  plannedSellCommentary: TechnicalAiStatement | null;
  watchPoints: TechnicalAiStatement[];
  risks: TechnicalAiStatement[];
  limitations: string[];
  disclaimer: string;
};

export type TechnicalAiRequest = StockIdentity & {
  stockCardId: string;
  stockName: string;
  interval: ChartInterval;
  chartProviderId: MarketProviderId;
  analysisProviderId: AiAnalysisProviderId;
  model: string;
  outputLanguage: "zh-CN" | "en-US";
  timeoutMs: number;
  rulesVersion: string;
  aiContractVersion: string;
  sourceFingerprint: string;
  analysisInputFingerprint: string;
  aiInputFingerprint: string;
  quote: TechnicalAiQuoteSnapshot;
  chartImage?: TechnicalAiChartImage;
  plannedBuyPrice: number | null;
  plannedSellPrice: number | null;
  analysis: TechnicalAnalysisResult;
  interpretation: TechnicalInterpretationResult;
  evidenceIds: string[];
};

export type TechnicalAiReport = StockIdentity & {
  id: string;
  stockCardId: string;
  stockName: string;
  interval: ChartInterval;
  chartProviderId: MarketProviderId;
  analysisProviderId: AiAnalysisProviderId;
  model: string;
  rulesVersion: string;
  aiContractVersion: string;
  sourceFingerprint: string;
  analysisInputFingerprint: string;
  aiInputFingerprint: string;
  quoteSnapshotJson: string;
  inputSnapshotJson: string;
  resultJson: string;
  summary: string;
  status: AiAnalysisReportStatus;
  errorMessage: string | null;
  analysisStartedAt: string;
  analysisCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TechnicalReportStaleReason =
  | "chart_data_changed"
  | "quote_changed"
  | "plan_price_changed"
  | "technical_rules_changed"
  | "ai_contract_changed"
  | "ai_provider_config_changed";

export type TechnicalReportStaleness =
  | { status: "current" }
  | { status: "stale"; reasons: TechnicalReportStaleReason[] }
  | { status: "unknown"; reason: "current_input_unavailable" };

export type ProviderCapability = {
  supportsBatch: boolean;
  supportsQuote: boolean;
  supportsKLine: boolean;
  supportsIntraday: boolean;
  supportsAStock: boolean;
  supportsETF: boolean;
  supportsHK: boolean;
  supportsUS: boolean;
  supportsFutures: boolean;
  supportsRealtime: boolean;
  requiresApiKey: boolean;
  unofficial: boolean;
  features: Partial<Record<ProviderFeatureId, ProviderFeatureCapability>>;
};

export type ProviderFeatureId =
  | "quote"
  | "kline"
  | "intraday"
  | "marketUniverse"
  | "companyInfo"
  | "fundamentals"
  | "events"
  | "research";

export type ProviderFeatureCapability = {
  supportedMarkets: MarketType[];
  supportsBatch: boolean;
  realtime: boolean;
  unofficial: boolean;
};

export type MarketMetricStatus = "valid" | "negative" | "missing" | "invalid";
export type MarketTradingStatus = "Trading" | "Suspended" | "PreOpen" | "Closed" | "Unknown";
export type MarketFreshness = "Fresh" | "Aging" | "Stale";

export type MarketMetricValue = {
  status: MarketMetricStatus;
  value: number | null;
  basis: "sourceReported";
};

export type MarketScreenRow = {
  instrumentId: string;
  market: "SH" | "SZ" | "BJ";
  symbol: string;
  name: string;
  providerSymbol: string;
  price: number | null;
  previousClose: number | null;
  changeAmount: number | null;
  changePercent: number | null;
  volume: number | null;
  amount: number | null;
  turnoverRate: number | null;
  pe: MarketMetricValue;
  pb: MarketMetricValue;
  marketCap: number | null;
  floatMarketCap: number | null;
  tradingStatus: MarketTradingStatus;
  freshness: MarketFreshness;
  sourceUpdatedAt: string | null;
  fetchedAt: string;
};

export type MarketUniverseNode = {
  providerId: string;
  nodeId: string;
  parentId: string | null;
  name: string;
  kind: "market" | "board" | "industry" | "concept" | "region" | string;
  path: string[];
  fetchedAt: string;
};

export type MarketPageResponse = {
  rows: MarketScreenRow[];
  fetchedAt: string;
  sourceCount: number;
  page: number;
  pageSize: number;
  cacheKey: string;
  consistency: "bestEffort";
  cached: boolean;
};

export type MarketBreadth = {
  instrumentCount: number;
  validQuoteCount: number;
  missingQuoteCount: number;
  suspendedCount: number;
  advanceCount: number;
  declineCount: number;
  flatCount: number;
  totalAmount: number;
  medianChangePercent: number | null;
};

export type MarketUniverseSummary = {
  providerId: string;
  nodeId: string;
  quoteGenerationId: string;
  membershipGenerationId: string;
  codeSetHash: string;
  completedAt: string;
  breadth: MarketBreadth;
};

export type NumericRange = { min?: number; max?: number };

export type MarketSnapshotQuery = {
  quoteGenerationId: string;
  text?: string;
  markets?: string[];
  price?: NumericRange;
  changePercent?: NumericRange;
  turnoverRate?: NumericRange;
  amount?: NumericRange;
  pe?: NumericRange;
  pb?: NumericRange;
  marketCap?: NumericRange;
  floatMarketCap?: NumericRange;
  sortBy?: string;
  sortDirection?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

export type MarketSnapshotPage = {
  rows: MarketScreenRow[];
  total: number;
  page: number;
  pageSize: number;
  quoteGenerationId: string;
  membershipGenerationId: string;
  nodeId: string;
};

export type MarketApiError = {
  code: "Network" | "Timeout" | "RateLimited" | "Decode" | "SchemaMismatch" | "IncompleteSnapshot" | "CountChanged" | "DuplicateInstrument" | "Cancelled";
  message: string;
  providerId: string;
  operation: string;
  retryable: boolean;
};

export type MarketSyncStatus = {
  taskId: string;
  providerId: string;
  nodeId: string;
  syncState: "running" | "cancelling" | "failed" | "complete";
  pagesCompleted: number;
  totalPages: number;
  recordsLoaded: number;
  sourceCount: number | null;
  error: MarketApiError | null;
  updatedAt: string;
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

export type AutoRefreshMode = "off" | "on" | "smart";

export type MarketProviderSettings = {
  quoteProviderId: MarketProviderId;
  quoteFallbackProviderIds: MarketProviderId[];
  chartProviderId: MarketProviderId;
  chartFallbackProviderIds: MarketProviderId[];
  autoRefreshEnabled: boolean;
  autoRefreshMode?: AutoRefreshMode;
  refreshIntervalMs: number;
  requestTimeoutMs: number;
  nearPriceThreshold: number;
  notificationsEnabled: boolean;
  notificationCooldownMs: number;
  notifyNearBuyEnabled: boolean;
  notifyNearSellEnabled: boolean;
  notifyTaskCompletedEnabled: boolean;
  maxBatchSize: number;
  enableQuoteFallback: boolean;
  enableChartFallback: boolean;
  enableCacheFallback: boolean;
  staleAfterMs: number;
  launchAtLoginEnabled: boolean;
  floatingWindowInitialPosition: FloatingWindowInitialPosition;
  aiAnalysisProviderId: AiAnalysisProviderId;
  openaiCompatibleBaseUrl: string;
  openaiCompatibleModel: string;
  aiAnalysisPrompt: string;
  technicalAiPrompt: string;
  technicalAiIncludeChartImage: boolean;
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

export type CompanyInformationProviderId = "sina" | "eastmoney" | "tencent" | "tonghuashun";

export type CompanyInformationKind = "companyNews" | "companyAnnouncement" | "researchReport";

export type CompanyInformationState = "fresh" | "cached" | "empty" | "error" | "unsupported";

export type CompanyInformationItem = {
  kind: CompanyInformationKind;
  sourceName: string;
  title: string;
  url: string | null;
  publishedAt: string | null;
  summary: string;
  relevance: string | null;
  reportType: string | null;
  organization: string | null;
  analyst: string | null;
};

export type CompanyInformationSourceSnapshot = {
  kind: CompanyInformationKind;
  state: CompanyInformationState;
  fetchedAt: string | null;
  items: CompanyInformationItem[];
  errorMessage: string | null;
  overviewUrl: string | null;
};

export type CompanyInformationSnapshot = StockIdentity & {
  createdAt: string;
  sources: Record<CompanyInformationKind, CompanyInformationSourceSnapshot>;
};

export type AiNewsItem = {
  category: CompanyInformationKind | null;
  cacheState: "fresh" | "cached" | null;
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
  sources: Array<{
    category: CompanyInformationKind;
    state: CompanyInformationState;
    fetchedAt: string | null;
    errorMessage: string | null;
  }>;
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
  quoteProviderId: MarketProviderId;
  recentQuoteCache: NormalizedQuote[];
  analysisProviderId: AiAnalysisProviderId;
  outputLanguage: "zh-CN" | "en-US";
  analysisType: AiAnalysisType;
  analysisHorizon: AiAnalysisHorizon;
  analysisDepth: AiAnalysisDepth;
  timeoutMs: number;
  newsSnapshot: AiNewsSnapshot;
  latestAnalysisResult?: StockAnalysisReport | null;
};

export type QuoteError = ProviderError & { operation: "quote" };

export type QuoteRefreshResult = {
  requestedQuoteProviderId: MarketProviderId;
  effectiveQuoteProviderId: MarketProviderId;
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
  requestedQuoteProviderId: MarketProviderId;
  effectiveQuoteProviderId: MarketProviderId;
  autoRefreshEnabled: boolean;
  autoRefreshMode?: AutoRefreshMode;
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
  intraday?: { series: IntradaySeries | null; stale: boolean };
  stockCardId: string;
  card: StockCard;
  quote?: NormalizedQuote;
  status: StockCardStatus;
  nearPriceThreshold: number;
  language?: string;
};

/** Stable versioned file protocol shared by the Rust host and macOS WidgetKit reader. */
export type WidgetSnapshot = {
  version: 1;
  generatedAt: number;
  stocks: WidgetStockSnapshot[];
};

export type WidgetStockSnapshot = {
  stockCardId: string;
  name: string;
  market: string;
  symbol: string;
  price: number | null;
  changePercent: number | null;
  quoteUpdatedAt: number | null;
  stale: boolean;
  freshnessValidUntil: number;
};

export type ContextMenuState = {
  cardId: string;
  x: number;
  y: number;
};
