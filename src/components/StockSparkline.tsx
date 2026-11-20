import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { NormalizedQuote, StockIdentity } from "../types/domain";
import { CardIntradayCache, type CardIntradayResult } from "../services/market/CardIntradayCache";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { buildSparkline } from "../services/market/sparkline";
import { useI18n } from "../services/i18n/useI18n";
import { subscribeIntradayClock } from "../services/market/intradayClock";
import { cardIntradaySession, completeIntraday } from "../services/market/cardIntradaySession";

export const CardIntradayContext = createContext<{ cache: CardIntradayCache; enabled: boolean; autoRefresh: boolean } | null>(null);
export function StockSparkline({ stock, quote, snapshotData }: { stock: StockIdentity; quote?: NormalizedQuote; snapshotData?: CardIntradayResult | null }) {
  const source = useContext(CardIntradayContext), { language } = useI18n();
  const zh = language === "zh-CN", id = useId().replace(/:/g, "");
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState<CardIntradayResult | null>(null);
  const [, refreshSession] = useState(0);
  // Compute from the current clock on every render, including native overlay reveals.
  const session = cardIntradaySession(stock);
  const result = snapshotData === undefined ? data : snapshotData;
  useEffect(() => {
    if (!visible || (!source?.enabled && snapshotData === undefined)) return;
    return subscribeIntradayClock(() => refreshSession(value => value + 1));
  }, [visible, source?.enabled, snapshotData !== undefined]);
  useEffect(() => {
    if (!root.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setData(null);
  }, [source?.cache, stock.market, stock.symbol]);
  useEffect(() => {
    if (!source?.enabled || !visible) return;
    let stopped = false;
    const load = () => {
      if (document.hidden) return;
      refreshSession(value => value + 1);
      void source.cache.restore(stock).then(result => { if (!stopped && result) setData(result); });
      void source.cache.get(stock, quote?.updatedAt).then(result => { if (!stopped) setData(result); });
    };
    load();
    const timer = source.autoRefresh ? setInterval(load, 30_000) : undefined;
    const resume = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", resume);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [source?.cache, source?.enabled, source?.autoRefresh, visible, stock.market, stock.symbol, quote?.updatedAt, session.date, session.phase]);
  const series = result?.series?.tradingDate === session.date ? result.series : null;
  const geometry = useMemo(() => series && buildSparkline(series, quote), [series, quote?.previousClose, quote?.tradingDate]);
  if ((!source && snapshotData === undefined) || stock.market === "FUTURES") return null;
  const flat = session.phase === "nonTrading" || session.phase === "beforeOpen";
  const stale = !!series && !!result?.stale;
  const incomplete = !!series && session.phase === "afterClose" && !completeIntraday(series, session);
  const title = flat ? (session.phase === "nonTrading" ? (zh ? "非交易日" : "Non-trading day") : (zh ? "尚未开盘" : "Before market open"))
    : series ? `${zh ? "当日分时" : "Intraday"} · ${series.tradingDate} · ${formatMarketProviderName(series.chartProviderId)}${stale ? (zh ? " · 刷新失败，暂保留当天已有走势" : " · Refresh failed; retaining today's data") : ""}${incomplete ? (zh ? " · 收盘数据尚未完整" : " · Closing data incomplete") : ""}`
    : (result ? (zh ? "分时获取失败，将在下次刷新重试" : "Intraday request failed; retry on refresh") : (zh ? "正在获取当天分时" : "Loading today's intraday data"));
  return <div ref={root} className={`stock-sparkline ${flat ? "flat" : geometry?.direction ?? "flat"}`} title={title}>
    {flat ? <svg viewBox="0 0 120 52" role="img" aria-label={title}><line x1="3" x2="117" y1="26" y2="26" stroke="currentColor" strokeWidth="1.4" strokeDasharray="5 4" /></svg>
    : geometry ? <svg viewBox="0 0 120 52" role="img" aria-label={title}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
      {geometry.baseline !== null && <line className="sparkline-baseline" x1="3" x2="117" y1={geometry.baseline} y2={geometry.baseline} />}
      <path d={geometry.area} fill={`url(#${id})`} />
      <path d={geometry.line} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={geometry.lastX} cy={geometry.lastY} r="1.8" fill="currentColor" />
    </svg> : <svg viewBox="0 0 120 52" role="img" aria-label={title} className="sparkline-pending">
      {result ? <g fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M60 18l9 16H51z M60 23v5 M60 31v1" /></g>
        : <g fill="currentColor"><circle cx="54" cy="26" r="1.5"/><circle cx="60" cy="26" r="1.5"/><circle cx="66" cy="26" r="1.5"/></g>}
    </svg>}
  </div>;
}
