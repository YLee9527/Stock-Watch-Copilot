import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { NormalizedQuote, StockIdentity } from "../types/domain";
import { CardIntradayCache, type CardIntradayResult } from "../services/market/CardIntradayCache";
import { buildSparkline } from "../services/market/sparkline";
import { useI18n } from "../services/i18n/useI18n";
import { isMarketTrading } from "../services/market/tradingHours";

export const CardIntradayContext = createContext<{ cache: CardIntradayCache; enabled: boolean; autoRefresh: boolean } | null>(null);
export function StockSparkline({ stock, quote }: { stock: StockIdentity; quote?: NormalizedQuote }) {
  const source = useContext(CardIntradayContext), { language } = useI18n();
  const zh = language === "zh-CN", id = useId().replace(/:/g, "");
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState<CardIntradayResult | null>(null);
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
      void source.cache.get(stock).then(result => { if (!stopped) setData(result); });
    };
    load();
    const timer = source.autoRefresh ? setInterval(() => { if (isMarketTrading(stock.market, new Date(), stock.symbol)) load(); }, 30_000) : undefined;
    const resume = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", resume);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [source?.cache, source?.enabled, source?.autoRefresh, visible, stock.market, stock.symbol, quote?.updatedAt]);
  const series = data?.series;
  const geometry = useMemo(() => series && buildSparkline(series, quote), [series, quote?.previousClose, quote?.tradingDate]);
  if (!source || stock.market === "FUTURES") return null;
  const stale = !!data?.stale || (!!quote?.tradingDate && !!series && quote.tradingDate !== series.tradingDate);
  const title = series ? `${zh ? "当日分时" : "Intraday"} · ${series.tradingDate} · ${series.chartProviderId}${stale ? (zh ? " · 缓存数据" : " · Cached") : ""}` : (zh ? "暂无分时数据" : "Intraday unavailable");
  return <div ref={root} className={`stock-sparkline ${geometry?.direction ?? "flat"} ${stale ? "stale" : ""}`} title={title}>
    {geometry ? <svg viewBox="0 0 120 52" role="img" aria-label={title}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
      {geometry.baseline !== null && <line className="sparkline-baseline" x1="3" x2="117" y1={geometry.baseline} y2={geometry.baseline} />}
      <path d={geometry.area} fill={`url(#${id})`} />
      <path d={geometry.line} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={geometry.lastX} cy={geometry.lastY} r="1.8" fill="currentColor" />
    </svg> : <span>{data ? (zh ? "分时暂无数据" : "No intraday data") : (zh ? "分时加载中" : "Loading intraday")}</span>}
    {stale && <small>{zh ? "缓存" : "Cached"}</small>}
  </div>;
}
