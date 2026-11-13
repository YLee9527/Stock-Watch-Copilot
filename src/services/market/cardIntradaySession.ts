import type { IntradaySeries, StockIdentity } from "../../types/domain";
import { getLocalDate, normalizeBarEndTime } from "./barTime";
import { TradingSessionCalendarRegistry } from "./TradingSessionCalendar";

export type CardSession = { date: string; phase: "nonTrading" | "beforeOpen" | "trading" | "break" | "afterClose" | "unknown"; closesAt: number | null };
export function cardIntradaySession(stock: StockIdentity, now = new Date()): CardSession {
  const zone = TradingSessionCalendarRegistry.getTimeZone(stock.market, stock.symbol);
  const date = getLocalDate(now, zone ?? "UTC");
  const day = TradingSessionCalendarRegistry.resolve(stock.market, stock.symbol, date);
  if (day.status === "closed") return { date, phase: "nonTrading", closesAt: null };
  if (day.status !== "open") return { date, phase: "unknown", closesAt: null };
  const sessions = day.sessions.filter(s => s.phase === "continuous").map(s => ({
    start: Date.parse(normalizeBarEndTime(`${date} ${s.start}:00`, stock.market, "5m", stock.symbol) ?? ""),
    end: Date.parse(normalizeBarEndTime(`${date} ${s.end}:00`, stock.market, "5m", stock.symbol) ?? ""),
  }));
  const opensAt = sessions[0]?.start, closesAt = sessions.at(-1)?.end;
  if (opensAt === undefined || closesAt === undefined || !Number.isFinite(opensAt) || !Number.isFinite(closesAt)) return { date, phase: "unknown", closesAt: null };
  const stamp = now.getTime();
  const phase = stamp < opensAt ? "beforeOpen" : stamp >= closesAt ? "afterClose"
    : sessions.some(s => stamp >= s.start && stamp < s.end) ? "trading" : "break";
  return { date, phase, closesAt };
}
export function completeIntraday(series: IntradaySeries | null | undefined, session: CardSession): boolean {
  return session.phase === "afterClose" && series?.tradingDate === session.date && session.closesAt !== null
    && Date.parse(series.points.at(-1)?.time ?? "") >= session.closesAt - 60_000;
}
