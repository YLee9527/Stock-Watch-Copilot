import type { ChartInterval, KLinePoint, KLineSeries } from "../../types/domain";
import { getLocalDate, getMarketLocalParts, isLongChartInterval } from "../market/barTime";
import { TradingSessionCalendarRegistry } from "../market/TradingSessionCalendar";

type AlertInterval = Exclude<ChartInterval, "1w" | "1mo">;

const COMPLETION_GRACE_MS: Record<AlertInterval, number> = {
  "5m": 30_000,
  "15m": 30_000,
  "30m": 30_000,
  "60m": 30_000,
  "1d": 120_000
};

export class CompletedBarResolver {
  resolve(series: KLineSeries, now = new Date()): KLinePoint[] {
    return this.resolveWithStatus(series, now).points;
  }

  resolveWithStatus(series: KLineSeries, now = new Date()): CompletedBarResolution {
    const { interval } = series;
    if (isLongChartInterval(interval)) return { status: "ready", points: [], calendarVersion: null };
    const byTime = new Map<string, KLinePoint>();
    let calendarVersion: string | null = null;
    let calendarUnavailable = false;
    for (const point of series.points) {
      const end = new Date(point.time);
      if (!Number.isFinite(end.getTime())) continue;
      if (end.getTime() + COMPLETION_GRACE_MS[interval] > now.getTime()) continue;
      const expected = resolveExpectedBarEnd(end, series.market, series.symbol, interval);
      if (expected.status === "unavailable") {
        calendarUnavailable = true;
        continue;
      }
      if (!expected.expected) continue;
      calendarVersion = expected.calendarVersion;
      byTime.set(end.toISOString(), { ...point, time: end.toISOString() });
    }
    const points = [...byTime.values()].sort((left, right) => left.time.localeCompare(right.time));
    return calendarUnavailable && points.length === 0
      ? { status: "calendar_unavailable", points, calendarVersion: null }
      : { status: "ready", points, calendarVersion };
  }
}

export type CompletedBarResolution =
  | { status: "ready"; points: KLinePoint[]; calendarVersion: string | null }
  | { status: "calendar_unavailable"; points: KLinePoint[]; calendarVersion: null };

export function isExpectedBarEnd(date: Date, market: KLineSeries["market"], interval: ChartInterval, symbol = ""): boolean {
  if (isLongChartInterval(interval)) return false;
  const result = resolveExpectedBarEnd(date, market, symbol, interval);
  return result.status === "ready" && result.expected;
}

function resolveExpectedBarEnd(date: Date, market: KLineSeries["market"], symbol: string, interval: AlertInterval):
  | { status: "ready"; expected: boolean; calendarVersion: string | null }
  | { status: "unavailable" } {
  const timeZone = TradingSessionCalendarRegistry.getTimeZone(market, symbol);
  if (!timeZone) return { status: "unavailable" };
  const local = getMarketLocalParts(date, market, symbol);
  const localDate = getLocalDate(date, timeZone);
  const minuteOfDay = local.hour * 60 + local.minute;
  let foundCoveredCalendar = false;
  for (const tradingDate of [addIsoDays(localDate, -1), localDate, addIsoDays(localDate, 1)]) {
    const resolution = TradingSessionCalendarRegistry.resolve(market, symbol, tradingDate);
    if (resolution.status === "uncovered" || resolution.status === "unsupported") continue;
    foundCoveredCalendar = true;
    if (resolution.status !== "open") continue;
    const localMinute = dayDifference(tradingDate, localDate) * 1440 + minuteOfDay;
    const sessions = resolution.sessions.filter((session) => session.phase === "continuous");
    const expected = interval === "1d"
      ? sessions.at(-1) != null && localMinute === toMinutes(sessions.at(-1)!.end) + sessions.at(-1)!.endDayOffset * 1440
      : sessions.some((session) => {
          const start = toMinutes(session.start) + session.startDayOffset * 1440;
          const end = toMinutes(session.end) + session.endDayOffset * 1440;
          return localMinute > start && localMinute <= end && (localMinute - start) % intervalMinutes(interval) === 0;
        });
    if (expected) return { status: "ready", expected: true, calendarVersion: resolution.calendarVersion };
  }
  return foundCoveredCalendar
    ? { status: "ready", expected: false, calendarVersion: null }
    : { status: "unavailable" };
}

function intervalMinutes(interval: Exclude<AlertInterval, "1d">): number {
  return Number(interval.slice(0, -1));
}

function toMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function addIsoDays(value: string, offset: number): string {
  const date = new Date(`${value}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function dayDifference(base: string, value: string): number {
  return Math.round((Date.parse(`${value}T12:00:00.000Z`) - Date.parse(`${base}T12:00:00.000Z`)) / 86_400_000);
}
