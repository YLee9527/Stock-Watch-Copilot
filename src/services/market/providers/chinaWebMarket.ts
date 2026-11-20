import type { ChartInterval, IntradayPoint, IntradaySeries, KLinePoint, KLineSeries, StockIdentity } from "../../../types/domain";
import { getLocalDate, normalizeBarEndTime } from "../barTime";
import { toAshareInstrumentId } from "../securityIdentity";
import { fetchMarketText } from "../marketTransport";
import { httpErrorCode, parseNumber } from "./providerUtils";

type Source = "eastmoney" | "tonghuashun" | "tencent";
export type WebRow = Record<string, unknown>;

export function asRow(value: unknown): WebRow | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as WebRow : undefined;
}

export function numberField(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" ? parseNumber(value) : null;
}

export function positive(value: unknown): number | null {
  const parsed = numberField(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

export function timestampFromEpoch(value: unknown): string | undefined {
  const seconds = positive(value);
  const date = new Date((seconds ?? 0) * 1000);
  return seconds !== null && Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export function quoteDateTime(timestamp: string) {
  const date = new Date(timestamp);
  return {
    tradingDate: getLocalDate(date, "Asia/Shanghai"),
    tradingTime: date.toLocaleTimeString("en-GB", { timeZone: "Asia/Shanghai", hour12: false })
  };
}

export function chinaSymbol(input: StockIdentity): string | null {
  const symbol = input.symbol.trim();
  return input.market === "ETF" ? (/^[15]\d{5}$/.test(symbol) ? symbol : null) : (toAshareInstrumentId(input) ? symbol : null);
}

export function chinaDate(value: string): string {
  return value.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
}

export function bar(input: StockIdentity, interval: ChartInterval, stamp: string, values: unknown[], volumeMultiplier = 1): KLinePoint | null {
  const time = normalizeBarEndTime(chinaDate(stamp), input.market, interval, input.symbol);
  const [open, high, low, close] = values.map(positive);
  if (!time || open == null || high == null || low == null || close == null || high < Math.max(open, low, close) || low > Math.min(open, close)) return null;
  const volume = numberField(values[4]);
  return { time, open, high, low, close, volume: volume !== null && volume >= 0 ? volume * volumeMultiplier : null };
}

export function intradayPoint(input: StockIdentity, stamp: string, priceValue: unknown, average: unknown, volumeValue: unknown, volumeMultiplier = 1): IntradayPoint | null {
  // This chart's x-axis represents the regular continuous session.
  if (!/^\d{4}-\d{2}-\d{2} (?:09:[3-5]\d|10:[0-5]\d|11:(?:[0-2]\d|30)|1[34]:[0-5]\d|15:00)$/.test(stamp)) return null;
  const time = normalizeBarEndTime(stamp, input.market, "5m", input.symbol);
  const price = positive(priceValue);
  const volume = numberField(volumeValue);
  return time && price !== null ? { time, price, averagePrice: positive(average), volume: volume !== null && volume >= 0 ? volume * volumeMultiplier : null } : null;
}

function ordered<T extends { time: string }>(points: (T | null)[]): T[] {
  const valid = points.filter((point): point is T => point !== null);
  return [...new Map(valid.map(point => [point.time, point])).values()].sort((a, b) => a.time.localeCompare(b.time));
}

export function lineSeries(input: StockIdentity, source: Source, providerSymbol: string, interval: ChartInterval, samples: (KLinePoint | null)[], limit: number): KLineSeries | null {
  const points = ordered(samples).slice(-Math.max(1, Math.floor(limit)));
  return points.length ? { ...input, kind: "kline", providerSymbol, chartProviderId: source, interval, points, updatedAt: new Date().toISOString() } : null;
}

export function intradaySeries(input: StockIdentity, source: Source, providerSymbol: string, tradingDate: string, previousClose: number | null, samples: (IntradayPoint | null)[]): IntradaySeries | null {
  const points = ordered(samples);
  const last = points.at(-1);
  return last ? { ...input, kind: "intraday", providerSymbol, chartProviderId: source, tradingDate, previousClose, points, updatedAt: last.time } : null;
}

export class ChinaWebError extends Error {
  constructor(readonly statusCode: number) {
    super(`HTTP ${statusCode}`);
  }
  get code() {
    // These public feeds have no credentials to repair when access is refused.
    return this.statusCode === 403 ? "network" : httpErrorCode(this.statusCode);
  }
}

export async function fetchChinaWeb(url: string, referer: string, timeoutMs: number) {
  const response = await fetchMarketText({ url, timeoutMs, headers: [{ name: "Referer", value: referer }] });
  if (response.statusCode < 200 || response.statusCode >= 300) throw new ChinaWebError(response.statusCode);
  return response.text;
}
