import type { DataSourceKind, Holding, ProviderSettings, Quote, WatchEvent, WatchGroup, WatchlistItem } from "../domain/types";
import { calculateStatus, detectCockpitEvents, persistCockpitEvents, type RuntimeWatchEvent } from "../engine/watchEventEngine";
import { disclaimer, focusItems as mockFocusItems, holdings as mockHoldings, quotes as mockQuotes } from "../mocks/marketMock";
import {
  archiveTradePlan,
  deleteHolding,
  deleteWatchCondition,
  deleteWatchlistItem,
  listDailyReviews,
  listHoldings,
  listKLines,
  listLatestQuotesForSymbols,
  listProviderSettings,
  listRecentQuoteSnapshots,
  listTradePlans,
  listWatchConditions,
  listWatchEvents,
  listWatchGroups,
  listWatchlistItems,
  saveAiInterpretation,
  saveDailyReview,
  saveHolding,
  saveKLines,
  saveProviderSettings,
  saveQuoteSnapshot,
  saveTradePlan,
  saveUserFeedback,
  saveWatchCondition,
  saveWatchGroup,
  saveWatchlistItem,
  saveZoneAnalysis,
} from "../persistence/repositories";
import { marketService } from "./marketService";
import { interpretAi } from "./aiService";
import { createHoldingDraft, createTradePlanDraft } from "./portfolioService";
import { generateDailyReview } from "./reviewService";
import type { CockpitDataState, CockpitHolding, CockpitQuote, HoldingInput, IntradayEvidence, TradePlanInput, WatchConditionInput, WatchGroupInput, WatchItemInput } from "./cockpitServiceTypes";
import { generateZoneAnalysis } from "./zoneAnalysisService";

const DEFAULT_SYMBOL = "sz002463";

export function getCockpitSnapshot() {
  const quotes = mockQuotes.map(mockQuoteToCockpitQuote);
  const holdings = mockHoldings.map(mockHoldingToCockpitHolding);
  const events = detectCockpitEvents(quotes, holdings);
  const selectedQuote = quotes[0];
  const zoneAnalysis = generateZoneAnalysis({ quote: selectedQuote.sourceQuote });
  const dailyReview = generateDailyReview(events, holdings, []);

  return {
    disclaimer,
    events,
    focusItems: mockFocusItems,
    holdings,
    quotes,
    providers: [],
    intradayEvidence: mockIntradayEvidence(),
    zoneAnalysis,
    dailyReview,
  };
}

export async function loadCockpitData(selectedSymbol = DEFAULT_SYMBOL): Promise<CockpitDataState> {
  const fallback = getCockpitSnapshot();
  const warnings: string[] = [];
  const persistenceErrors: string[] = [];
  let quotesSource: DataSourceKind = "mock";
  let eventsSource: DataSourceKind = "mock";
  let holdingsSource: DataSourceKind = "mock";
  let intradayEvidenceSource: DataSourceKind = "mock";
  let providerHealthSource: DataSourceKind = "mock";
  let reviewSource: DataSourceKind = "mock";

  const watchData = await loadWatchlistData(fallback.quotes, warnings, persistenceErrors);
  const watchGroups = watchData.groups;
  const watchlistItems = watchData.items;
  const symbolSeeds = watchlistItems.map((item) => item.symbol);
  const symbols = Array.from(new Set(symbolSeeds));
  const quoteResult = await loadQuotes(symbols, warnings, persistenceErrors);
  const quotes = attachWatchlistGroups(quoteResult.quotes, watchGroups, watchlistItems);
  quotesSource = quoteResult.source;
  const symbol = selectedSymbol || quotes[0]?.symbol || DEFAULT_SYMBOL;
  const selectedQuote = quotes.find((quote) => quote.symbol === symbol) ?? quotes[0];

  const holdingsResult = await loadHoldings(quotes, warnings);
  const holdings = holdingsResult.holdings.length > 0 ? holdingsResult.holdings : fallback.holdings;
  holdingsSource = holdingsResult.source;

  const tradePlans = await safeRead(() => listTradePlans(), [], warnings, "读取交易计划失败");
  const watchConditions = await safeRead(() => listWatchConditions(), [], warnings, "读取观察条件失败");

  const quoteHistory = await safeRead(() => listRecentQuoteSnapshots(symbols, 12), [], warnings, "读取行情历史窗口失败");
  const runtimeEvents = detectCockpitEvents(quotes, holdings, quoteHistory.map((quote) => ({
    symbol: quote.symbol,
    price: quote.price,
    amount: quote.amount,
    high: quote.high,
    low: quote.low,
    receivedAt: quote.receivedAt,
  })));
  eventsSource = quotesSource === "real" ? "real" : quotesSource === "cached" ? "cached" : "mock";
  try {
    await persistCockpitEvents(runtimeEvents);
  } catch (error) {
    persistenceErrors.push(`事件写入失败：${stringifyError(error)}`);
  }
  const persistedEvents = await safeRead(() => listWatchEvents(50), [], warnings, "读取事件时间轴失败");
  const events = persistedEvents.length > 0 ? mergeEvents(runtimeEvents, persistedEvents) : runtimeEvents;
  if (persistedEvents.length > 0 && eventsSource !== "real") eventsSource = "mixed";

  const klineResult = selectedQuote ? await loadKLines(selectedQuote.symbol, warnings, persistenceErrors) : { lines: [], source: "mock" as DataSourceKind };
  const intradayResult = selectedQuote ? await loadIntradayEvidence(selectedQuote, warnings) : { evidence: fallback.intradayEvidence, source: "mock" as DataSourceKind };
  intradayEvidenceSource = intradayResult.source;
  const zoneAnalysis = selectedQuote
    ? generateZoneAnalysis({
        quote: selectedQuote.sourceQuote,
        klines: klineResult.lines,
        priceDistribution: intradayResult.evidence.priceDistribution,
        largeBillSummary: intradayResult.evidence.largeBillSummary,
      })
    : fallback.zoneAnalysis;
  await safeWrite(() => saveZoneAnalysis(zoneAnalysis), persistenceErrors, "区间分析写入失败");

  const dailyReview = generateDailyReview(events, holdings, tradePlans);
  await safeWrite(() => saveDailyReview({
    id: `daily-${new Date().toISOString().slice(0, 10)}`,
    tradeDate: new Date().toISOString().slice(0, 10),
    summary: dailyReview.summary,
    strongestSymbol: events.find((event) => event.status === "strong")?.symbol,
    largestRiskSymbol: events.find((event) => event.status === "risk")?.symbol,
    watchPoints: dailyReview.watchPoints,
    markdown: dailyReview.markdown,
    createdAt: new Date().toISOString(),
  }), persistenceErrors, "复盘写入失败");
  reviewSource = eventsSource === "mock" && holdingsSource === "mock" ? "mock" : "mixed";

  const providerHealth = await safeRead(() => marketService.getProviderHealth(), [], warnings, "读取 Provider 健康状态失败");
  providerHealthSource = providerHealth.length > 0 ? "real" : "mock";
  const providerSettings = await loadProviderSettings(warnings, persistenceErrors);
  const dailyReviews = await safeRead(() => listDailyReviews(8), [], warnings, "读取历史复盘失败");

  const insightInput = {
    targetType: events[0] ? "event" : "review",
    targetId: events[0]?.id ?? "cockpit",
    title: events[0]?.title ?? "当前状态摘要",
    summary: events[0]?.summary ?? dailyReview.summary,
    severity: events[0]?.status === "risk" ? "risk" : events[0]?.status === "watch" ? "watch" : "info",
    reasons: events.slice(0, 3).map((event) => event.summary),
    risks: events.filter((event) => event.status === "risk").map((event) => event.risk),
    watchPoints: dailyReview.watchPoints,
  } as const;
  const insightResult = await interpretAi(insightInput, providerSettings);
  if (insightResult.warning) warnings.push(insightResult.warning);
  const insight = insightResult.interpretation;
  await safeWrite(() => saveAiInterpretation(insight), persistenceErrors, "AI 解读写入失败");
  const zoneInsight = await interpretAi({
    targetType: "zone",
    targetId: zoneAnalysis.id,
    title: `${zoneAnalysis.symbol} 区间观察解释`,
    summary: `观察区 ${zoneAnalysis.observeZone}，压力区 ${zoneAnalysis.pressureZone}，风险区 ${zoneAnalysis.riskZone}。`,
    severity: "watch",
    reasons: zoneAnalysis.reasons,
    risks: [`风险区 ${zoneAnalysis.riskZone}`],
    watchPoints: [`观察区 ${zoneAnalysis.observeZone}`, `无优势区 ${zoneAnalysis.noAdvantageZone}`],
  }, providerSettings);
  if (zoneInsight.warning) warnings.push(zoneInsight.warning);
  await safeWrite(() => saveAiInterpretation(zoneInsight.interpretation), persistenceErrors, "区间 AI 解读写入失败");
  const reviewInsight = await interpretAi({
    targetType: "review",
    targetId: `daily-${new Date().toISOString().slice(0, 10)}`,
    title: dailyReview.title,
    summary: dailyReview.summary,
    severity: dailyReview.largestRisk === "暂无主要风险" ? "info" : "watch",
    reasons: dailyReview.watchPoints,
    risks: dailyReview.largestRisk === "暂无主要风险" ? [] : [dailyReview.largestRisk],
    watchPoints: dailyReview.watchPoints,
  }, providerSettings);
  if (reviewInsight.warning) warnings.push(reviewInsight.warning);
  await safeWrite(() => saveAiInterpretation(reviewInsight.interpretation), persistenceErrors, "复盘 AI 解读写入失败");

  const moduleSources = [quotesSource, eventsSource, holdingsSource, intradayEvidenceSource, providerHealthSource, reviewSource];
  const source = moduleSources.every((item) => item === "real") ? "real" : moduleSources.every((item) => item === "mock") ? "mock" : "mixed";
  const error = warnings[0];

  return {
    quotes,
    events,
    holdings,
    tradePlans,
    watchConditions,
    watchGroups,
    watchlistItems,
    selectedGroupId: watchGroups[0]?.id,
    providerSettings,
    dailyReviews,
    providerHealth,
    selectedSymbol: selectedQuote?.symbol ?? symbol,
    selectedQuote,
    klines: klineResult.lines,
    intradayEvidence: intradayResult.evidence,
    zoneAnalysis,
    dailyReview,
    insight,
    dashboardMetrics: buildDashboardMetrics(quotes, holdings, events),
    loading: false,
    error,
    stale: source !== "real",
    lastUpdated: new Date().toISOString(),
    source,
    quotesSource,
    eventsSource,
    holdingsSource,
    intradayEvidenceSource,
    providerHealthSource,
    reviewSource,
    warnings,
    persistenceErrors,
  };
}

export async function saveCockpitHolding(input: HoldingInput) {
  await saveHolding(createHoldingDraft(input));
}

export async function saveCockpitTradePlan(input: TradePlanInput) {
  await saveTradePlan(createTradePlanDraft(input));
}

export async function removeCockpitHolding(id: string) {
  await deleteHolding(id);
}

export async function archiveCockpitTradePlan(id: string) {
  await archiveTradePlan(id);
}

export async function addCockpitWatchItem(input: WatchItemInput) {
  const now = new Date().toISOString();
  const groups = await listWatchGroups();
  const group = input.groupId ? groups.find((item) => item.id === input.groupId) : groups[0];
  const groupId = group?.id ?? "group-default";
  if (!group) {
    await saveWatchGroup({ id: groupId, name: "默认自选", sortOrder: 0, createdAt: now });
  }
  await saveWatchlistItem({
    id: `watch-${input.symbol}-${Date.now()}`,
    symbol: input.symbol,
    name: input.name || input.symbol,
    groupId,
    pinned: false,
    sortOrder: Date.now(),
    createdAt: now,
  });
}

export async function removeCockpitWatchItem(id: string) {
  await deleteWatchlistItem(id);
}

export async function saveCockpitWatchGroup(input: WatchGroupInput) {
  const now = new Date().toISOString();
  await saveWatchGroup({ id: `group-${Date.now()}`, name: input.name, sortOrder: Date.now(), createdAt: now });
}

export async function saveCockpitWatchCondition(input: WatchConditionInput) {
  await saveWatchCondition({
    id: `condition-${input.symbol}-${Date.now()}`,
    planId: input.planId ?? `manual-${input.symbol}`,
    symbol: input.symbol,
    conditionType: input.conditionType,
    operator: input.operator,
    threshold: input.threshold,
    enabled: input.enabled ?? true,
    createdAt: new Date().toISOString(),
  });
}

export async function removeCockpitWatchCondition(id: string) {
  await deleteWatchCondition(id);
}

export async function updateCockpitProviderSettings(settings: ProviderSettings) {
  await saveProviderSettings({ ...settings, updatedAt: new Date().toISOString() });
}

export async function saveCockpitFeedback(targetType: string, targetId: string, feedbackType: string, note?: string) {
  await saveUserFeedback({
    id: `feedback-${targetType}-${targetId}-${Date.now()}`,
    targetType,
    targetId,
    feedbackType,
    note,
    createdAt: new Date().toISOString(),
  });
}

async function loadQuotes(symbols: string[], warnings: string[], persistenceErrors: string[]) {
  if (symbols.length === 0) return { quotes: [], source: "cached" as DataSourceKind };
  try {
    const real = await marketService.getQuotesWithProvider(symbols);
    if (real?.quotes.length) {
      for (const quote of real.quotes) {
        try {
          await saveQuoteSnapshot(quote);
        } catch (error) {
          persistenceErrors.push(`行情快照写入失败：${quote.symbol} ${stringifyError(error)}`);
        }
      }
      return { quotes: real.quotes.map(domainQuoteToCockpitQuote), source: real.providerId === "sina" ? "real" as DataSourceKind : real.providerId === "local-cache" ? "cached" as DataSourceKind : "mock" as DataSourceKind };
    }
  } catch (error) {
    warnings.push(`实时行情读取失败：${stringifyError(error)}`);
  }

  const cached = await safeRead(() => listLatestQuotesForSymbols(symbols), [], warnings, "读取本地行情缓存失败");
  if (cached.length > 0) return { quotes: cached.map(domainQuoteToCockpitQuote), source: "cached" as DataSourceKind };
  return { quotes: getCockpitSnapshot().quotes, source: "mock" as DataSourceKind };
}

async function loadWatchlistData(fallbackQuotes: CockpitQuote[], warnings: string[], persistenceErrors: string[]) {
  const storedGroups = await safeRead(() => listWatchGroups(), [], warnings, "读取自选分组失败");
  const storedItems = await safeRead(() => listWatchlistItems(), [], warnings, "读取自选股失败");
  if (storedGroups.length > 0 || storedItems.length > 0) {
    return { groups: storedGroups.length > 0 ? storedGroups : [{ id: "group-default", name: "默认自选", sortOrder: 0, createdAt: new Date().toISOString() }], items: storedItems };
  }

  const group: WatchGroup = { id: "group-default", name: "默认自选", sortOrder: 0, createdAt: new Date().toISOString() };
  const seeded = fallbackQuotes.map((quote, index): WatchlistItem => ({
    id: `seed-${quote.symbol}`,
    symbol: quote.symbol,
    name: quote.name,
    groupId: group.id,
    pinned: index === 0,
    sortOrder: index,
    createdAt: group.createdAt,
  }));
  await safeWrite(async () => {
    await saveWatchGroup(group);
    for (const item of seeded) await saveWatchlistItem(item);
  }, persistenceErrors, "自选股种子写入失败");
  return { groups: [group], items: seeded };
}

function attachWatchlistGroups(quotes: CockpitQuote[], groups: WatchGroup[], items: WatchlistItem[]) {
  const groupById = new Map(groups.map((group) => [group.id, group.name]));
  const itemBySymbol = new Map(items.map((item) => [item.symbol, item]));
  return quotes.map((quote) => {
    const item = itemBySymbol.get(quote.symbol);
    return {
      ...quote,
      name: quote.name || item?.name || quote.symbol,
      group: groupById.get(item?.groupId ?? "") ?? quote.group,
    };
  });
}

async function loadProviderSettings(warnings: string[], persistenceErrors: string[]) {
  const stored = await safeRead(() => listProviderSettings(), [], warnings, "读取 Provider 设置失败");
  if (stored.length > 0) return await normalizeProviderSettings(stored, persistenceErrors);
  const defaults: ProviderSettings[] = [
    { id: "sina", kind: "market-data", enabled: true, priority: 1, configJson: {}, updatedAt: new Date().toISOString() },
    { id: "local-cache", kind: "market-data", enabled: true, priority: 2, configJson: {}, updatedAt: new Date().toISOString() },
    { id: "mock", kind: "market-data", enabled: true, priority: 3, configJson: {}, updatedAt: new Date().toISOString() },
    { id: "custom", kind: "market-data", enabled: false, priority: 4, configJson: {}, updatedAt: new Date().toISOString() },
    { id: "template", kind: "ai", enabled: true, priority: 1, configJson: { mode: "template" }, updatedAt: new Date().toISOString() },
    { id: "openai", kind: "ai", enabled: false, priority: 2, configJson: { mode: "api-key", model: "gpt-5.2", timeoutMs: 20_000 }, updatedAt: new Date().toISOString() },
    { id: "anthropic", kind: "ai", enabled: false, priority: 3, configJson: { mode: "api-key", model: "claude-sonnet-4-20250514", timeoutMs: 20_000 }, updatedAt: new Date().toISOString() },
    { id: "codex", kind: "ai", enabled: false, priority: 4, configJson: { mode: "cli", model: "gpt-5.2", timeoutMs: 20_000 }, updatedAt: new Date().toISOString() },
    { id: "claude-code", kind: "ai", enabled: false, priority: 5, configJson: { mode: "cli", model: "claude-sonnet-4-20250514", timeoutMs: 20_000 }, updatedAt: new Date().toISOString() },
  ];
  await safeWrite(async () => {
    for (const setting of defaults) await saveProviderSettings(setting);
  }, persistenceErrors, "Provider 默认设置写入失败");
  return defaults;
}

async function normalizeProviderSettings(stored: ProviderSettings[], persistenceErrors: string[]) {
  const now = new Date().toISOString();
  const legacyCodexId = `codex-${"cli"}`;
  const legacyClaudeId = `claude-code-${"cli"}`;
  const normalized: ProviderSettings[] = stored
    .filter((setting) => String(setting.id) !== legacyCodexId && String(setting.id) !== legacyClaudeId)
    .map((setting) => ({
      ...setting,
      configJson: {
        ...defaultAiConfig(setting.id),
        ...setting.configJson,
      },
    }));
  const ids = new Set(normalized.map((setting) => setting.id));
  const candidates: ProviderSettings[] = [
    { id: "codex", kind: "ai", enabled: false, priority: 4, configJson: { mode: "cli", model: "gpt-5.2", timeoutMs: 20_000 }, updatedAt: now },
    { id: "claude-code", kind: "ai", enabled: false, priority: 5, configJson: { mode: "cli", model: "claude-sonnet-4-20250514", timeoutMs: 20_000 }, updatedAt: now },
  ];
  const additions = candidates.filter((setting) => !ids.has(setting.id));
  if (additions.length > 0) {
    await safeWrite(async () => {
      for (const setting of additions) await saveProviderSettings(setting);
    }, persistenceErrors, "AI Provider 设置迁移写入失败");
  }
  return [...normalized, ...additions].sort((a, b) => a.priority - b.priority);
}

function defaultAiConfig(id: ProviderSettings["id"]) {
  if (id === "openai") return { mode: "api-key", model: "gpt-5.2", timeoutMs: 20_000 };
  if (id === "anthropic") return { mode: "api-key", model: "claude-sonnet-4-20250514", timeoutMs: 20_000 };
  if (id === "codex") return { mode: "cli", model: "gpt-5.2", timeoutMs: 20_000 };
  if (id === "claude-code") return { mode: "cli", model: "claude-sonnet-4-20250514", timeoutMs: 20_000 };
  if (id === "template") return { mode: "template" };
  return {};
}

async function loadKLines(symbol: string, warnings: string[], persistenceErrors: string[]) {
  try {
    const real = await marketService.getKLinesWithProvider(symbol, 5, 80);
    if (real?.lines.length) {
      try {
        await saveKLines(real.lines);
      } catch (error) {
        persistenceErrors.push(`K 线写入失败：${stringifyError(error)}`);
      }
      return { lines: real.lines, source: real.providerId === "sina" ? "real" as DataSourceKind : "mock" as DataSourceKind };
    }
  } catch (error) {
    warnings.push(`K 线读取失败：${stringifyError(error)}`);
  }
  const cached = await safeRead(() => listKLines(symbol, 5, 80), [], warnings, "读取本地 K 线缓存失败");
  if (cached.length > 0) return { lines: cached, source: "cached" as DataSourceKind };
  return { lines: [], source: "mock" as DataSourceKind };
}

async function loadIntradayEvidence(quote: CockpitQuote, warnings: string[]) {
  try {
    const evidence = await marketService.getIntradayEvidence(quote.symbol, quote.sourceQuote.tradeDate || "2026-05-22");
    if (evidence) {
      return {
        source: evidence.providerId === "sina" ? "real" as DataSourceKind : "mock" as DataSourceKind,
        evidence: buildIntradayEvidence(evidence),
      };
    }
  } catch (error) {
    warnings.push(`盘中证据读取失败：${stringifyError(error)}`);
  }
  return { source: "mock" as DataSourceKind, evidence: mockIntradayEvidence() };
}

async function loadHoldings(quotes: CockpitQuote[], warnings: string[]) {
  const stored = await safeRead(() => listHoldings(), [], warnings, "读取持仓失败");
  if (stored.length > 0) {
    return { holdings: stored.map((holding) => domainHoldingToCockpitHolding(holding, quotes)), source: "cached" as DataSourceKind };
  }
  return { holdings: getCockpitSnapshot().holdings, source: "mock" as DataSourceKind };
}

async function safeRead<T>(read: () => Promise<T>, fallback: T, warnings: string[], message: string): Promise<T> {
  try {
    return await read();
  } catch (error) {
    warnings.push(`${message}：${stringifyError(error)}`);
    return fallback;
  }
}

async function safeWrite(write: () => Promise<void>, persistenceErrors: string[], message: string) {
  try {
    await write();
  } catch (error) {
    persistenceErrors.push(`${message}：${stringifyError(error)}`);
  }
}

function domainQuoteToCockpitQuote(quote: Quote): CockpitQuote {
  const seed = mockQuotes.find((item) => item.symbol === quote.symbol);
  const tags = seed?.tags ?? [quote.changePercent >= 0 ? "实时刷新" : "风险提醒"];
  return {
    symbol: quote.symbol,
    name: quote.name || seed?.name || quote.symbol,
    group: seed?.group ?? "自选",
    price: quote.price,
    changePercent: quote.changePercent,
    amountText: formatAmount(quote.amount),
    updatedAt: quote.tradeTime || quote.receivedAt,
    status: calculateStatus({ changePercent: quote.changePercent, tags }),
    tags,
    sourceQuote: quote,
  };
}

function mockQuoteToCockpitQuote(quote: (typeof mockQuotes)[number]): CockpitQuote {
  return {
    ...quote,
    sourceQuote: {
      symbol: quote.symbol,
      name: quote.name,
      price: quote.price,
      open: quote.price / (1 + quote.changePercent / 100),
      prevClose: quote.price / (1 + quote.changePercent / 100),
      high: quote.price * 1.01,
      low: quote.price * 0.99,
      volumeShares: 0,
      amount: Number(quote.amountText.replace(/[^0-9.]/g, "")) * 100_000_000,
      change: quote.price - quote.price / (1 + quote.changePercent / 100),
      changePercent: quote.changePercent,
      tradeDate: "2026-05-22",
      tradeTime: quote.updatedAt,
      providerId: "mock",
      receivedAt: new Date().toISOString(),
    },
  };
}

function domainHoldingToCockpitHolding(holding: Holding, quotes: CockpitQuote[]): CockpitHolding {
  const quote = quotes.find((item) => item.symbol === holding.symbol);
  const price = quote?.price ?? holding.costPrice;
  const riskLine = holding.riskLine ?? holding.costPrice * 0.94;
  const target = holding.targetPrice ?? holding.costPrice * 1.08;
  return {
    id: holding.id,
    symbol: holding.symbol,
    name: holding.name,
    cost: holding.costPrice,
    price,
    target,
    riskLine,
    plan: holding.note ?? "持仓计划已保存到本地 SQLite。",
    status: price <= riskLine * 1.03 ? "risk" : price >= target * 0.96 ? "watch" : "calm",
    quantity: holding.quantity,
    note: holding.note,
  };
}

function mockHoldingToCockpitHolding(holding: (typeof mockHoldings)[number]): CockpitHolding {
  return holding;
}

function mergeEvents(runtime: RuntimeWatchEvent[], stored: WatchEvent[]) {
  const storedRuntime = stored.map((event): RuntimeWatchEvent => ({
    id: event.id,
    symbol: event.symbol,
    name: event.symbol,
    time: event.occurredAt.slice(11, 16) || "--:--",
    title: event.title,
    summary: event.summary,
    risk: typeof event.metadata?.risk === "string" ? event.metadata.risk : "记录到复盘时间轴。",
    status: event.status,
    changePercent: 0,
    tags: Array.isArray(event.metadata?.tags) ? event.metadata.tags.map(String) : [event.type],
  }));
  const byId = new Map<string, RuntimeWatchEvent>();
  [...runtime, ...storedRuntime].forEach((event) => byId.set(event.id, event));
  return Array.from(byId.values()).slice(0, 12);
}

function buildIntradayEvidence(evidence: NonNullable<Awaited<ReturnType<typeof marketService.getIntradayEvidence>>>): IntradayEvidence {
  const peak = evidence.priceDistribution[0];
  return {
    pageCount: evidence.intradayPageSummary?.pageCount ?? 0,
    estimatedTradeRows: evidence.transactionHtmlSummary?.estimatedRowCount ?? 0,
    largeBillCount: evidence.largeBillCount ?? 0,
    largeBillAmountText: evidence.largeBillSummary ? formatAmount(evidence.largeBillSummary.totalAmount) : "暂无",
    priceDistributionPeak: peak ? peak.trade.toFixed(2) : "暂无",
    basicVariableNote: evidence.basicVariables?.stockName
      ? `${evidence.basicVariables.stockName} / ${evidence.basicVariables.stockType ?? "A"} / EPS ${evidence.basicVariables.epsTtm ?? "-"}`
      : "基础变量暂不可用",
    providerId: evidence.providerId,
    priceDistribution: evidence.priceDistribution,
    largeBillSummary: evidence.largeBillSummary,
    intradayPageSummary: evidence.intradayPageSummary,
    transactionHtmlSummary: evidence.transactionHtmlSummary,
    basicVariables: evidence.basicVariables,
  };
}

function mockIntradayEvidence(): IntradayEvidence {
  return {
    pageCount: 18,
    estimatedTradeRows: 720,
    largeBillCount: 296,
    largeBillAmountText: "13.19 亿",
    priceDistributionPeak: "54.17",
    basicVariableNote: "流通股本、EPS、每股净资产已预留为基础变量能力。",
    priceDistribution: [],
  };
}

function buildDashboardMetrics(quotes: CockpitQuote[], holdings: CockpitHolding[], events: RuntimeWatchEvent[]) {
  const upCount = quotes.filter((quote) => quote.changePercent > 0).length;
  const downCount = quotes.filter((quote) => quote.changePercent < 0).length;
  const averageChange = quotes.length ? quotes.reduce((sum, quote) => sum + quote.changePercent, 0) / quotes.length : 0;
  const marketTemperature = Math.max(0, Math.min(100, Math.round(50 + averageChange * 8 + events.length * 2)));
  const activeThemes = Array.from(new Set(quotes.filter((quote) => quote.changePercent > 0).map((quote) => quote.group))).slice(0, 3);
  return {
    marketTemperature,
    marketState: marketTemperature >= 75 ? "过热" : marketTemperature >= 62 ? "偏热" : marketTemperature >= 42 ? "中性" : "偏冷",
    upCount,
    downCount,
    activeThemes,
    holdingRiskCount: holdings.filter((holding) => holding.status === "risk").length,
    focusItems: events.slice(0, 3).map((event) => `${event.name}：${event.title}`),
  };
}

function formatAmount(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "暂无";
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(2)} 亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(2)} 万`;
  return value.toFixed(0);
}

function stringifyError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
