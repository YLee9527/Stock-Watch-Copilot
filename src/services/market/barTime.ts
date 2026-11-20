import type { ChartInterval, MarketType } from "../../types/domain";
import { TradingSessionCalendarRegistry } from "./TradingSessionCalendar";

type LocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
};

export function isLongChartInterval(interval: ChartInterval): interval is "1w" | "1mo" {
  return interval === "1w" || interval === "1mo";
}

export function normalizeBarEndTime(raw: string, market: MarketType, interval: ChartInterval, symbol = ""): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return null;
  const [, year, month, day, rawHour, rawMinute, rawSecond] = match;
  let hour = Number(rawHour ?? 0);
  let minute = Number(rawMinute ?? 0);
  const second = Number(rawSecond ?? 0);
  if (interval === "1d" || isLongChartInterval(interval)) {
    const tradingDate = `${year}-${month}-${day}`;
    const resolution = TradingSessionCalendarRegistry.resolve(market, symbol, tradingDate);
    if (interval === "1d" && resolution.status !== "open") return null;
    const close = resolution.status === "open"
      ? resolution.sessions.filter((session) => session.phase === "continuous").at(-1)?.end
      : TradingSessionCalendarRegistry.getRegularClose(market, symbol);
    if (!close) return null;
    if (isLongChartInterval(interval)) {
      // Preserve the provider's period date even when the alert calendar doesn't cover that year.
      const date = new Date(`${tradingDate}T00:00:00Z`);
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== tradingDate) return null;
    }
    [hour, minute] = close.split(":").map(Number);
  }
  const timeZone = TradingSessionCalendarRegistry.getTimeZone(market, symbol);
  if (!timeZone) return null;
  const date = zonedLocalToUtc({
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour,
    minute,
    second,
    weekday: 0
  }, timeZone);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function getMarketLocalParts(date: Date, market: MarketType, symbol = ""): LocalParts {
  const timeZone = TradingSessionCalendarRegistry.getTimeZone(market, symbol) ?? "UTC";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23"
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "0";
  return {
    year: Number(part("year")),
    month: Number(part("month")),
    day: Number(part("day")),
    hour: Number(part("hour")),
    minute: Number(part("minute")),
    second: Number(part("second")),
    weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(part("weekday")) + 1
  };
}

export function getLocalDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function zonedLocalToUtc(target: LocalParts, timeZone: string): Date {
  const targetUtc = Date.UTC(target.year, target.month - 1, target.day, target.hour, target.minute, target.second);
  let candidate = targetUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = formatZoneParts(new Date(candidate), timeZone);
    const represented = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const delta = represented - targetUtc;
    if (delta === 0) break;
    candidate -= delta;
  }
  return new Date(candidate);
}

function formatZoneParts(date: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23"
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "0";
  return {
    year: Number(part("year")),
    month: Number(part("month")),
    day: Number(part("day")),
    hour: Number(part("hour")),
    minute: Number(part("minute")),
    second: Number(part("second")),
    weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(part("weekday")) + 1
  };
}
