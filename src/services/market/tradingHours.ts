import type { MarketType } from "../../types/domain";
import { TradingSessionCalendarRegistry, type TradingSessionSegment } from "./TradingSessionCalendar";
import { getLocalDate, getMarketLocalParts } from "./barTime";

export type TradingSession = Pick<TradingSessionSegment, "start" | "end">;
export type MarketTradingHours = { timeZone: string; sessions: TradingSession[] };

export function getMarketTradingHours(market: MarketType, symbol = "", date = new Date()): MarketTradingHours {
  const timeZone = TradingSessionCalendarRegistry.getTimeZone(market, symbol) ?? "UTC";
  const resolution = TradingSessionCalendarRegistry.resolve(market, symbol, getLocalDate(date, timeZone));
  return {
    timeZone,
    sessions: resolution.status === "open"
      ? resolution.sessions.filter((session) => session.phase === "continuous").map(({ start, end }) => ({ start, end }))
      : []
  };
}

export function getMarketTimeZone(market: MarketType, symbol = ""): string {
  return TradingSessionCalendarRegistry.getTimeZone(market, symbol) ?? "UTC";
}

export function isAnyMarketTrading(markets: MarketType[], date = new Date()): boolean {
  return [...new Set(markets)].some((market) => isMarketTrading(market, date));
}

export function isMarketTrading(market: MarketType, date = new Date(), symbol = ""): boolean {
  const timeZone = TradingSessionCalendarRegistry.getTimeZone(market, symbol);
  if (!timeZone) return false;
  const localDate = getLocalDate(date, timeZone);
  const local = getMarketLocalParts(date, market, symbol);
  const minute = local.hour * 60 + local.minute;
  return [addIsoDays(localDate, -1), localDate, addIsoDays(localDate, 1)].some((tradingDate) => {
    const resolution = TradingSessionCalendarRegistry.resolve(market, symbol, tradingDate);
    if (resolution.status !== "open") return false;
    const localMinute = dayDifference(tradingDate, localDate) * 1440 + minute;
    return resolution.sessions.some((session) => session.phase === "continuous" && isTimeInSession(localMinute, session));
  });
}

function isTimeInSession(minutes: number, session: TradingSessionSegment): boolean {
  const start = toMinutes(session.start) + session.startDayOffset * 1440;
  const end = toMinutes(session.end) + session.endDayOffset * 1440;
  return minutes >= start && minutes < end;
}

function toMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function addIsoDays(value: string, offset: number): string {
  const date = new Date(`${value}T12:00:00.000Z`); date.setUTCDate(date.getUTCDate() + offset); return date.toISOString().slice(0,10);
}
function dayDifference(base: string, value: string): number {
  return Math.round((Date.parse(`${value}T12:00:00.000Z`) - Date.parse(`${base}T12:00:00.000Z`)) / 86_400_000);
}
