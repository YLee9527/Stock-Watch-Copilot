import type { AiInterpretation, Holding, KLine, ProviderSettings, Quote, TradePlan, WatchCondition, WatchEvent, WatchGroup, WatchlistItem, ZoneAnalysis } from "../domain/types";
import { getAppDatabase } from "./database";

type DatabaseRecord = Record<string, unknown>;

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown) {
  return typeof value === "number" ? value : Number(value ?? 0);
}

function jsonValue(value: unknown): unknown {
  if (typeof value !== "string" || value.length === 0) return {};
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return {};
  }
}

function jsonRecord(value: unknown) {
  const parsed = jsonValue(value);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
}

function jsonArray(value: unknown) {
  const parsed = jsonValue(value);
  return Array.isArray(parsed) ? parsed : [];
}

function rowToQuote(row: DatabaseRecord): Quote {
  return {
    symbol: text(row.symbol),
    name: text(row.name),
    price: numberValue(row.price),
    open: numberValue(row.open),
    prevClose: numberValue(row.prev_close),
    high: numberValue(row.high),
    low: numberValue(row.low),
    bid: row.bid == null ? undefined : numberValue(row.bid),
    ask: row.ask == null ? undefined : numberValue(row.ask),
    volumeShares: numberValue(row.volume_shares),
    amount: numberValue(row.amount),
    change: numberValue(row.change_value),
    changePercent: numberValue(row.change_percent),
    tradeDate: text(row.trade_date),
    tradeTime: text(row.trade_time),
    providerId: text(row.provider_id) as Quote["providerId"],
    receivedAt: text(row.received_at),
  };
}

export async function saveQuoteSnapshot(quote: Quote) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT INTO quote_snapshots
      (symbol, name, price, open, prev_close, high, low, bid, ask, volume_shares, amount, change_value, change_percent, trade_date, trade_time, provider_id, received_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      quote.symbol,
      quote.name,
      quote.price,
      quote.open,
      quote.prevClose,
      quote.high,
      quote.low,
      quote.bid ?? null,
      quote.ask ?? null,
      quote.volumeShares,
      quote.amount,
      quote.change,
      quote.changePercent,
      quote.tradeDate,
      quote.tradeTime,
      quote.providerId,
      quote.receivedAt,
    ],
  );
}

export async function listLatestQuotes(): Promise<Quote[]> {
  const db = await getAppDatabase();
  const rows = await db.select<DatabaseRecord[]>(
    `SELECT q.*
     FROM quote_snapshots q
     INNER JOIN (
       SELECT symbol, MAX(received_at) AS received_at
       FROM quote_snapshots
       GROUP BY symbol
     ) latest ON latest.symbol = q.symbol AND latest.received_at = q.received_at
     ORDER BY q.symbol`,
  );

  return rows.map(rowToQuote);
}

export async function listLatestQuotesForSymbols(symbols: string[]): Promise<Quote[]> {
  const all = await listLatestQuotes();
  const requested = new Set(symbols);
  return requested.size > 0 ? all.filter((quote) => requested.has(quote.symbol)) : all;
}

export async function listRecentQuoteSnapshots(symbols: string[], limitPerSymbol = 12): Promise<Quote[]> {
  const db = await getAppDatabase();
  const result: Quote[] = [];
  for (const symbol of symbols) {
    const rows = await db.select<DatabaseRecord[]>(
      `SELECT * FROM quote_snapshots WHERE symbol = ? ORDER BY received_at DESC LIMIT ?`,
      [symbol, limitPerSymbol],
    );
    result.push(...rows.reverse().map(rowToQuote));
  }
  return result;
}

export async function saveWatchGroup(group: WatchGroup) {
  const db = await getAppDatabase();
  await db.execute(
    "INSERT OR REPLACE INTO watch_groups (id, name, sort_order, created_at) VALUES (?, ?, ?, ?)",
    [group.id, group.name, group.sortOrder, group.createdAt],
  );
}

export async function listWatchGroups(): Promise<WatchGroup[]> {
  const db = await getAppDatabase();
  const rows = await db.select<DatabaseRecord[]>("SELECT * FROM watch_groups ORDER BY sort_order ASC, created_at ASC");
  return rows.map((row) => ({
    id: text(row.id),
    name: text(row.name),
    sortOrder: numberValue(row.sort_order),
    createdAt: text(row.created_at),
  }));
}

export async function deleteWatchGroup(id: string) {
  const db = await getAppDatabase();
  await db.execute("DELETE FROM watchlist_items WHERE group_id = ?", [id]);
  await db.execute("DELETE FROM watch_groups WHERE id = ?", [id]);
}

export async function saveWatchlistItem(item: WatchlistItem) {
  const db = await getAppDatabase();
  await db.execute(
    "INSERT OR REPLACE INTO watchlist_items (id, symbol, name, group_id, pinned, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [item.id, item.symbol, item.name, item.groupId, item.pinned ? 1 : 0, item.sortOrder, item.createdAt],
  );
}

export async function listWatchlistItems(groupId?: string): Promise<WatchlistItem[]> {
  const db = await getAppDatabase();
  const rows = groupId
    ? await db.select<DatabaseRecord[]>("SELECT * FROM watchlist_items WHERE group_id = ? ORDER BY pinned DESC, sort_order ASC, created_at ASC", [groupId])
    : await db.select<DatabaseRecord[]>("SELECT * FROM watchlist_items ORDER BY pinned DESC, sort_order ASC, created_at ASC");
  return rows.map((row) => ({
    id: text(row.id),
    symbol: text(row.symbol),
    name: text(row.name),
    groupId: text(row.group_id),
    pinned: Boolean(numberValue(row.pinned)),
    sortOrder: numberValue(row.sort_order),
    createdAt: text(row.created_at),
  }));
}

export async function deleteWatchlistItem(id: string) {
  const db = await getAppDatabase();
  await db.execute("DELETE FROM watchlist_items WHERE id = ?", [id]);
}

export async function saveKLines(lines: KLine[]) {
  const db = await getAppDatabase();
  for (const line of lines) {
    await db.execute(
      `INSERT OR REPLACE INTO klines
        (symbol, scale_minutes, time, open, high, low, close, volume, provider_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [line.symbol, line.scaleMinutes, line.time, line.open, line.high, line.low, line.close, line.volume, line.providerId],
    );
  }
}

export async function listKLines(symbol: string, scaleMinutes: number, limit = 80): Promise<KLine[]> {
  const db = await getAppDatabase();
  const rows = await db.select<DatabaseRecord[]>(
    `SELECT * FROM klines WHERE symbol = ? AND scale_minutes = ? ORDER BY time DESC LIMIT ?`,
    [symbol, scaleMinutes, limit],
  );
  return rows.reverse().map((row) => ({
    symbol: text(row.symbol),
    scaleMinutes: numberValue(row.scale_minutes),
    time: text(row.time),
    open: numberValue(row.open),
    high: numberValue(row.high),
    low: numberValue(row.low),
    close: numberValue(row.close),
    volume: numberValue(row.volume),
    providerId: text(row.provider_id) as KLine["providerId"],
  }));
}

export async function saveWatchEvent(event: WatchEvent) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT OR REPLACE INTO watch_events
      (id, symbol, type, title, summary, severity, status, occurred_at, quote_snapshot_id, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      event.id,
      event.symbol,
      event.type,
      event.title,
      event.summary,
      event.severity,
      event.status,
      event.occurredAt,
      event.quoteSnapshotId ?? null,
      JSON.stringify(event.metadata ?? {}),
    ],
  );
}

export async function listWatchEvents(limit = 50): Promise<WatchEvent[]> {
  const db = await getAppDatabase();
  const rows = await db.select<DatabaseRecord[]>(
    `SELECT * FROM watch_events ORDER BY occurred_at DESC LIMIT ?`,
    [limit],
  );

  return rows.map((row) => ({
    id: text(row.id),
    symbol: text(row.symbol),
    type: text(row.type),
    title: text(row.title),
    summary: text(row.summary),
    severity: text(row.severity) as WatchEvent["severity"],
    status: text(row.status) as WatchEvent["status"],
    occurredAt: text(row.occurred_at),
    quoteSnapshotId: row.quote_snapshot_id == null ? undefined : text(row.quote_snapshot_id),
    metadata: jsonRecord(row.metadata_json),
  }));
}

export async function saveHolding(holding: Holding) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT OR REPLACE INTO holdings
      (id, symbol, name, quantity, cost_price, risk_line, target_price, note, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      holding.id,
      holding.symbol,
      holding.name,
      holding.quantity,
      holding.costPrice,
      holding.riskLine ?? null,
      holding.targetPrice ?? null,
      holding.note ?? null,
      holding.createdAt,
      holding.updatedAt,
    ],
  );
}

export async function listHoldings(): Promise<Holding[]> {
  const db = await getAppDatabase();
  const rows = await db.select<DatabaseRecord[]>("SELECT * FROM holdings ORDER BY updated_at DESC");
  return rows.map((row) => ({
    id: text(row.id),
    symbol: text(row.symbol),
    name: text(row.name),
    quantity: numberValue(row.quantity),
    costPrice: numberValue(row.cost_price),
    riskLine: row.risk_line == null ? undefined : numberValue(row.risk_line),
    targetPrice: row.target_price == null ? undefined : numberValue(row.target_price),
    note: row.note == null ? undefined : text(row.note),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }));
}

export async function deleteHolding(id: string) {
  const db = await getAppDatabase();
  await db.execute("DELETE FROM holdings WHERE id = ?", [id]);
}

export async function saveTradePlan(plan: TradePlan) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT OR REPLACE INTO trade_plans
      (id, symbol, title, thesis, observe_zone, risk_zone, pressure_zone, stop_condition, target_condition, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      plan.id,
      plan.symbol,
      plan.title,
      plan.thesis,
      plan.observeZone ?? null,
      plan.riskZone ?? null,
      plan.pressureZone ?? null,
      plan.stopCondition ?? null,
      plan.targetCondition ?? null,
      plan.status,
      plan.createdAt,
      plan.updatedAt,
    ],
  );
}

export async function listTradePlans(symbol?: string): Promise<TradePlan[]> {
  const db = await getAppDatabase();
  const rows = symbol
    ? await db.select<DatabaseRecord[]>("SELECT * FROM trade_plans WHERE symbol = ? ORDER BY updated_at DESC", [symbol])
    : await db.select<DatabaseRecord[]>("SELECT * FROM trade_plans ORDER BY updated_at DESC");
  return rows.map((row) => ({
    id: text(row.id),
    symbol: text(row.symbol),
    title: text(row.title),
    thesis: text(row.thesis),
    observeZone: row.observe_zone == null ? undefined : text(row.observe_zone),
    riskZone: row.risk_zone == null ? undefined : text(row.risk_zone),
    pressureZone: row.pressure_zone == null ? undefined : text(row.pressure_zone),
    stopCondition: row.stop_condition == null ? undefined : text(row.stop_condition),
    targetCondition: row.target_condition == null ? undefined : text(row.target_condition),
    status: text(row.status) as TradePlan["status"],
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }));
}

export async function archiveTradePlan(id: string) {
  const db = await getAppDatabase();
  await db.execute("UPDATE trade_plans SET status = 'archived', updated_at = ? WHERE id = ?", [new Date().toISOString(), id]);
}

export async function saveWatchCondition(condition: WatchCondition) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT OR REPLACE INTO watch_conditions
      (id, plan_id, symbol, condition_type, operator, threshold, enabled, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      condition.id,
      condition.planId,
      condition.symbol,
      condition.conditionType,
      condition.operator,
      condition.threshold,
      condition.enabled ? 1 : 0,
      condition.createdAt,
    ],
  );
}

export async function listWatchConditions(symbol?: string): Promise<WatchCondition[]> {
  const db = await getAppDatabase();
  const rows = symbol
    ? await db.select<DatabaseRecord[]>("SELECT * FROM watch_conditions WHERE symbol = ? ORDER BY created_at DESC", [symbol])
    : await db.select<DatabaseRecord[]>("SELECT * FROM watch_conditions ORDER BY created_at DESC");
  return rows.map((row) => ({
    id: text(row.id),
    planId: text(row.plan_id),
    symbol: text(row.symbol),
    conditionType: text(row.condition_type),
    operator: text(row.operator),
    threshold: numberValue(row.threshold),
    enabled: Boolean(numberValue(row.enabled)),
    createdAt: text(row.created_at),
  }));
}

export async function deleteWatchCondition(id: string) {
  const db = await getAppDatabase();
  await db.execute("DELETE FROM watch_conditions WHERE id = ?", [id]);
}

export async function saveAiInterpretation(interpretation: AiInterpretation) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT OR REPLACE INTO ai_interpretations
      (id, provider_id, target_type, target_id, title, summary, severity, reasons_json, risks_json, watch_points_json, disclaimer, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      interpretation.id,
      interpretation.providerId,
      interpretation.targetType,
      interpretation.targetId,
      interpretation.title,
      interpretation.summary,
      interpretation.severity,
      JSON.stringify(interpretation.reasons),
      JSON.stringify(interpretation.risks),
      JSON.stringify(interpretation.watchPoints),
      interpretation.disclaimer,
      interpretation.createdAt,
    ],
  );
}

export async function saveZoneAnalysis(analysis: ZoneAnalysis) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT OR REPLACE INTO zone_analysis
      (id, symbol, current_price, observe_zone, pressure_zone, risk_zone, no_advantage_zone, reasons_json, generated_at, disclaimer)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      analysis.id,
      analysis.symbol,
      analysis.currentPrice,
      analysis.observeZone,
      analysis.pressureZone,
      analysis.riskZone,
      analysis.noAdvantageZone,
      JSON.stringify(analysis.reasons),
      analysis.generatedAt,
      analysis.disclaimer,
    ],
  );
}

export interface DailyReviewRecord {
  id: string;
  tradeDate: string;
  summary: string;
  strongestSymbol?: string;
  largestRiskSymbol?: string;
  watchPoints: string[];
  markdown: string;
  createdAt: string;
}

export async function saveDailyReview(review: DailyReviewRecord) {
  const db = await getAppDatabase();
  await db.execute(
    `INSERT OR REPLACE INTO daily_reviews
      (id, trade_date, summary, strongest_symbol, largest_risk_symbol, watch_points_json, markdown, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      review.id,
      review.tradeDate,
      review.summary,
      review.strongestSymbol ?? null,
      review.largestRiskSymbol ?? null,
      JSON.stringify(review.watchPoints),
      review.markdown,
      review.createdAt,
    ],
  );
}

export async function listDailyReviews(limit = 20): Promise<DailyReviewRecord[]> {
  const db = await getAppDatabase();
  const rows = await db.select<DatabaseRecord[]>("SELECT * FROM daily_reviews ORDER BY created_at DESC LIMIT ?", [limit]);
  return rows.map((row) => ({
    id: text(row.id),
    tradeDate: text(row.trade_date),
    summary: text(row.summary),
    strongestSymbol: row.strongest_symbol == null ? undefined : text(row.strongest_symbol),
    largestRiskSymbol: row.largest_risk_symbol == null ? undefined : text(row.largest_risk_symbol),
    watchPoints: jsonArray(row.watch_points_json).map(String),
    markdown: text(row.markdown),
    createdAt: text(row.created_at),
  }));
}

export async function saveProviderSettings(settings: ProviderSettings) {
  const db = await getAppDatabase();
  await db.execute(
    "INSERT OR REPLACE INTO provider_settings (id, kind, enabled, priority, config_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    [settings.id, settings.kind, settings.enabled ? 1 : 0, settings.priority, JSON.stringify(settings.configJson), settings.updatedAt],
  );
}

export async function listProviderSettings(): Promise<ProviderSettings[]> {
  const db = await getAppDatabase();
  const rows = await db.select<DatabaseRecord[]>("SELECT * FROM provider_settings ORDER BY kind ASC, priority ASC");
  return rows.map((row) => ({
    id: text(row.id) as ProviderSettings["id"],
    kind: text(row.kind) as ProviderSettings["kind"],
    enabled: Boolean(numberValue(row.enabled)),
    priority: numberValue(row.priority),
    configJson: jsonRecord(row.config_json),
    updatedAt: text(row.updated_at),
  }));
}

export async function saveUserFeedback(input: { id: string; targetType: string; targetId: string; feedbackType: string; note?: string; createdAt: string }) {
  const db = await getAppDatabase();
  await db.execute(
    "INSERT OR REPLACE INTO user_feedback (id, target_type, target_id, feedback_type, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [input.id, input.targetType, input.targetId, input.feedbackType, input.note ?? null, input.createdAt],
  );
}

export type RepositoryEntity =
  | WatchGroup
  | WatchlistItem
  | WatchCondition
  | Holding
  | TradePlan
  | ZoneAnalysis
  | AiInterpretation
  | ProviderSettings;
