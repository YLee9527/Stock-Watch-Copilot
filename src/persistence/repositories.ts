import type { AiInterpretation, Holding, KLine, ProviderSettings, Quote, TradePlan, WatchEvent, WatchGroup, WatchlistItem, ZoneAnalysis } from "../domain/types";
import { getAppDatabase } from "./database";

type DatabaseRecord = Record<string, unknown>;

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown) {
  return typeof value === "number" ? value : Number(value ?? 0);
}

function jsonValue(value: unknown) {
  if (typeof value !== "string" || value.length === 0) return {};
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return {};
  }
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

  return rows.map((row) => ({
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
  }));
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
    metadata: jsonValue(row.metadata_json),
  }));
}

export type RepositoryEntity =
  | WatchGroup
  | WatchlistItem
  | Holding
  | TradePlan
  | ZoneAnalysis
  | AiInterpretation
  | ProviderSettings;
