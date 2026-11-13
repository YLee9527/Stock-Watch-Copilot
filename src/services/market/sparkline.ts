import type { IntradaySeries, NormalizedQuote } from "../../types/domain";
import { TradingSessionCalendarRegistry } from "./TradingSessionCalendar";
import { normalizeBarEndTime } from "./barTime";

export function buildSparkline(series: IntradaySeries, quote?: Pick<NormalizedQuote, "previousClose" | "tradingDate">) {
  const points = series.points.filter(p => Number.isFinite(p.price) && p.price > 0 && Number.isFinite(Date.parse(p.time)));
  if (!points.length) return null;
  const previous = series.previousClose ?? (quote?.tradingDate === series.tradingDate ? quote.previousClose : null);
  const baselinePrice = previous && previous > 0 ? previous : null;
  const values = points.map(p => p.price);
  if (baselinePrice !== null) values.push(baselinePrice);
  const low = Math.min(...values), high = Math.max(...values), pad = Math.max((high - low) * .08, high * .0005);
  const y = (price: number) => 49 - ((price - low + pad) / (high - low + 2 * pad)) * 46;
  const calendar = TradingSessionCalendarRegistry.resolve(series.market, series.symbol, series.tradingDate);
  const sessions = calendar.status === "open" ? calendar.sessions.filter(s => s.phase === "continuous").map(s => {
    const start = normalizeBarEndTime(`${series.tradingDate} ${s.start}:00`, series.market, "5m", series.symbol);
    const end = normalizeBarEndTime(`${series.tradingDate} ${s.end}:00`, series.market, "5m", series.symbol);
    return { start: Date.parse(start ?? ""), end: Date.parse(end ?? "") };
  }).filter(s => Number.isFinite(s.start) && s.end > s.start) : [];
  const duration = sessions.reduce((sum, s) => sum + s.end - s.start, 0);
  const firstTime = Date.parse(points[0].time), lastTime = Date.parse(points.at(-1)!.time);
  const x = (time: string) => {
    const stamp = Date.parse(time);
    // Remove the lunch break while retaining blank space for the untraded day.
    const elapsed = sessions.reduce((sum, s) => sum + Math.max(0, Math.min(stamp, s.end) - s.start), 0);
    const fraction = duration ? elapsed / duration : (stamp - firstTime) / Math.max(1, lastTime - firstTime);
    return 3 + Math.max(0, Math.min(1, fraction)) * 114;
  };
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.time).toFixed(2)},${y(p.price).toFixed(2)}`).join(" ");
  const last = points.at(-1)!;
  return {
    line, area: `${line} L${x(last.time).toFixed(2)},52 L${x(points[0].time).toFixed(2)},52 Z`,
    lastX: x(last.time), lastY: y(last.price), baseline: baselinePrice === null ? null : y(baselinePrice),
    direction: baselinePrice === null || last.price === baselinePrice ? "flat" : last.price > baselinePrice ? "up" : "down",
  };
}
