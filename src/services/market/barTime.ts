import type { ChartInterval, MarketType } from "../../types/domain";
import { getMarketTimeZone, getMarketTradingHours } from "./tradingHours";

type LocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
};

export function normalizeBarEndTime(raw: string, market: MarketType, interval: ChartInterval): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return null;
  const [, year, month, day, rawHour, rawMinute, rawSecond] = match;
  let hour = Number(rawHour ?? 0);
  let minute = Number(rawMinute ?? 0);
  const second = Number(rawSecond ?? 0);
  if (interval === "1d") {
    const close = getMarketTradingHours(market).sessions.at(-1)?.end ?? "00:00";
    [hour, minute] = close.split(":").map(Number);
  }
  const date = zonedLocalToUtc({
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour,
    minute,
    second,
    weekday: 0
  }, getMarketTimeZone(market));
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function getMarketLocalParts(date: Date, market: MarketType): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: getMarketTimeZone(market),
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
