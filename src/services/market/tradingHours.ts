import type { AutoRefreshMode, MarketProviderSettings, MarketType, StockCard } from "../../types/domain";
import { TradingSessionCalendarRegistry, type TradingSessionSegment } from "./TradingSessionCalendar";
import { getLocalDate, getMarketLocalParts } from "./barTime";

export function isAnyMarketTrading(markets: MarketType[], date = new Date()): boolean {
  return [...new Set(markets)].some((market) => isMarketTrading(market, date));
}

export function getAutoRefreshMode(settings: Pick<MarketProviderSettings, "autoRefreshMode" | "autoRefreshEnabled">): AutoRefreshMode {
  const mode = settings.autoRefreshMode;
  return mode === "off" || mode === "on" || mode === "smart" ? mode : settings.autoRefreshEnabled ? "on" : "off";
}

export function isQuoteAutoRefreshActive(mode: AutoRefreshMode, cards: Pick<StockCard, "market" | "symbol">[], date = new Date()): boolean {
  if (mode !== "smart") return mode === "on";
  const markets = new Set<MarketType>();
  for (const { market, symbol } of cards) {
    if (market === "FUTURES") {
      if (isMarketTrading(market, date, symbol)) return true;
    } else {
      markets.add(market);
    }
  }
  return isAnyMarketTrading([...markets], date);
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
