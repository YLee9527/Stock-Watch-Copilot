import type { ChartInterval, KLinePoint, KLineSeries } from "../../types/domain";
import { getMarketLocalParts } from "../market/barTime";
import { getMarketTradingHours } from "../market/tradingHours";

const COMPLETION_GRACE_MS: Record<ChartInterval, number> = {
  "5m": 30_000,
  "15m": 30_000,
  "30m": 30_000,
  "60m": 30_000,
  "1d": 120_000
};

export class CompletedBarResolver {
  resolve(series: KLineSeries, now = new Date()): KLinePoint[] {
    const byTime = new Map<string, KLinePoint>();
    for (const point of series.points) {
      const end = new Date(point.time);
      if (!Number.isFinite(end.getTime())) continue;
      if (end.getTime() + COMPLETION_GRACE_MS[series.interval] > now.getTime()) continue;
      if (!isExpectedBarEnd(end, series.market, series.interval)) continue;
      byTime.set(end.toISOString(), { ...point, time: end.toISOString() });
    }
    return [...byTime.values()].sort((left, right) => left.time.localeCompare(right.time));
  }
}

export function isExpectedBarEnd(date: Date, market: KLineSeries["market"], interval: ChartInterval): boolean {
  const local = getMarketLocalParts(date, market);
  if (local.weekday > 5) return false;
  const hours = getMarketTradingHours(market);
  const minuteOfDay = local.hour * 60 + local.minute;
  if (interval === "1d") {
    return minuteOfDay === toMinutes(hours.sessions.at(-1)?.end ?? "00:00");
  }
  const minutes = intervalMinutes(interval);
  return hours.sessions.some((session) => {
    const start = toMinutes(session.start);
    const end = toMinutes(session.end);
    return minuteOfDay > start && minuteOfDay <= end && (minuteOfDay - start) % minutes === 0;
  });
}

function intervalMinutes(interval: Exclude<ChartInterval, "1d">): number {
  return Number(interval.slice(0, -1));
}

function toMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
