import { useEffect, useMemo, useRef, useState } from "react";
import type { ChartDisplayPreferences, KLinePoint, StockCard, TechnicalAnalysisResult, TechnicalIndicatorPoint } from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { DETAIL_CHART_VISIBLE_POINTS } from "../services/technical/TechnicalAnalysisConfig";
import { buildTechnicalIndicatorSeries } from "../services/technical/TechnicalIndicatorSeries";
import { movingAverageLabel } from "../services/technical/TechnicalIndicatorPresenter";
import { StorageService } from "../services/storage/StorageService";
import { isLongChartInterval } from "../services/market/barTime";

const storage = new StorageService();

export function TechnicalKLineChart({
  points,
  analysis,
  card,
  language
}: {
  points: KLinePoint[];
  analysis: TechnicalAnalysisResult | null;
  card: StockCard;
  language: SupportedLanguage;
}) {
  const [preferences, setPreferences] = useState(() => defaultPreferences(card.id, analysis?.interval ?? "5m"));
  const interval = analysis?.interval ?? "5m";
  useEffect(() => {
    let active = true;
    setPreferences(defaultPreferences(card.id, interval));
    void storage.loadChartDisplayPreferences(card.id, interval).then((saved) => {
      if (active && saved) setPreferences(saved);
    });
    return () => { active = false; };
  }, [card.id, interval]);
  const fullIndicators = useMemo(() => buildTechnicalIndicatorSeries(points).points, [points]);
  const visiblePoints = useMemo(() => points.slice(-DETAIL_CHART_VISIBLE_POINTS), [points]);
  const visibleIndicators = useMemo(() => fullIndicators.slice(-visiblePoints.length), [fullIndicators, visiblePoints.length]);
  if (visiblePoints.length === 0) return null;

  const toggle = (key: PreferenceKey) => {
    const next = { ...preferences, [key]: !preferences[key], updatedAt: new Date().toISOString() };
    setPreferences(next);
    void storage.saveChartDisplayPreferences(next);
  };

  return (
    <div className="technical-chart-wrap">
      <div className="chart-indicator-legend">
        {legendItems(language, interval).map(([key, label]) => (
          <button className={preferences[key] ? `active indicator-${key}` : ""} type="button" key={key} onClick={() => toggle(key)}>{label}</button>
        ))}
      </div>
      <ChartSvg
        points={visiblePoints}
        indicators={visibleIndicators}
        preferences={preferences}
        analysis={analysis}
        card={card}
        language={language}
      />
    </div>
  );
}

type PreferenceKey = Exclude<keyof ChartDisplayPreferences, "stockCardId" | "interval" | "updatedAt">;

function ChartSvg({ points, indicators, preferences, analysis, card, language }: {
  points: KLinePoint[];
  indicators: TechnicalIndicatorPoint[];
  preferences: ChartDisplayPreferences;
  analysis: TechnicalAnalysisResult | null;
  card: StockCard;
  language: SupportedLanguage;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const chartRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (pinned === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const dialog = event.target instanceof Element ? event.target.closest('[aria-modal="true"]') : null;
      if (dialog && !dialog.contains(chartRef.current)) return;
      event.preventDefault();
      setPinned(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [pinned]);
  const width = 820; const left = 14; const right = 68; const mainTop = 18; const mainBottom = 258;
  const volumeTop = 278; const volumeBottom = preferences.volume ? 348 : 278;
  const macdTop = volumeBottom + (preferences.volume ? 22 : 0); const macdBottom = macdTop + (preferences.macd ? 78 : 0);
  const rsiTop = macdBottom + (preferences.macd ? 22 : 0); const rsiBottom = rsiTop + (preferences.rsi ? 74 : 0);
  const height = rsiBottom + (preferences.rsi ? 28 : 22);
  const chartWidth = width - left - right;
  const step = chartWidth / points.length;
  const levelPrices = [...(analysis?.supports.flatMap((zone) => [zone.low, zone.high]) ?? []),
    ...(analysis?.resistances.flatMap((zone) => [zone.low, zone.high]) ?? [])].filter((value): value is number => value !== null);
  const plannedPrices = preferences.plannedPrices
    ? [card.plannedBuyPrice, card.plannedSellPrice].filter((value): value is number => value !== null)
    : [];
  const scale = resolveChartPriceRange(points, levelPrices, plannedPrices, preferences.includeFarPlannedPrices);
  const rawMin = scale.min;
  const rawMax = scale.max;
  const padding = Math.max((rawMax - rawMin) * 0.06, rawMax * 0.001, 0.001);
  const min = rawMin - padding; const max = rawMax + padding; const range = max - min;
  const priceY = (value: number) => mainTop + (max - value) / range * (mainBottom - mainTop);
  const x = (index: number) => left + step * (index + 0.5);
  const maxVolume = Math.max(...points.map((point) => point.volume ?? 0), 1);
  const histValues = indicators.map((item) => item.macdHistogram ?? 0);
  const macdRange = Math.max(...histValues.map(Math.abs), ...indicators.flatMap((item) => [Math.abs(item.macdDif ?? 0), Math.abs(item.macdDea ?? 0)]), 0.001);
  const macdY = (value: number) => macdTop + (macdRange - value) / (macdRange * 2) * (macdBottom - macdTop);
  const rsiY = (value: number) => rsiTop + (100 - value) / 100 * (rsiBottom - rsiTop);
  const bodyWidth = Math.max(1.5, Math.min(8, step * 0.58));
  const activeIndex = pinned ?? hovered;
  const hover = activeIndex === null ? null : { point: points[activeIndex], metric: indicators[activeIndex], x: x(activeIndex) };
  const staticLayer = useMemo(() => <>
      {[0,1,2,3,4].map((index) => { const value=max-range*index/4; const y=priceY(value); return <g key={index}><line className="chart-grid-line" x1={left} x2={width-right} y1={y} y2={y}/><text className="chart-axis-label" x={width-right+7} y={y+4}>{axisPrice(value)}</text></g>; })}
      {preferences.priceLevels && analysis ? <>
        {analysis.supports.map((zone) => <rect className="price-zone support-zone" key={zone.id} x={left} width={chartWidth} y={priceY(zone.high)} height={Math.max(1,priceY(zone.low)-priceY(zone.high))}/>) }
        {analysis.resistances.map((zone) => <rect className="price-zone resistance-zone" key={zone.id} x={left} width={chartWidth} y={priceY(zone.high)} height={Math.max(1,priceY(zone.low)-priceY(zone.high))}/>) }
      </> : null}
      {preferences.plannedPrices ? <>
        {card.plannedBuyPrice !== null && !scale.farPrices.includes(card.plannedBuyPrice) ? <HorizontalLine value={card.plannedBuyPrice} y={priceY(card.plannedBuyPrice)} left={left} right={width-right} className="planned-buy-line" label={language === "zh-CN" ? "计划买" : "Plan buy"}/> : null}
        {card.plannedSellPrice !== null && !scale.farPrices.includes(card.plannedSellPrice) ? <HorizontalLine value={card.plannedSellPrice} y={priceY(card.plannedSellPrice)} left={left} right={width-right} className="planned-sell-line" label={language === "zh-CN" ? "计划卖" : "Plan sell"}/> : null}
        {scale.farPrices.map((value, index) => <PlanPriceEdgeMarker key={`${value}-${index}`} value={value} min={rawMin} max={rawMax} left={left} top={mainTop} bottom={mainBottom} language={language}/>) }
      </> : null}
      {points.map((point,index) => { const openY=priceY(point.open);const closeY=priceY(point.close);const up=point.close>=point.open;return <g className={`candle ${up?"up":"down"}`} key={point.time}><line className="candle-wick" x1={x(index)} x2={x(index)} y1={priceY(point.high)} y2={priceY(point.low)}/><rect className="candle-body" x={x(index)-bodyWidth/2} y={Math.min(openY,closeY)} width={bodyWidth} height={Math.max(1,Math.abs(closeY-openY))}/></g>; })}
      {([5,10,20,60] as const).map((period) => preferences[`ma${period}`] ? <path className={`indicator-line ma${period}`} key={period} d={linePath(indicators.map((item) => item[`ma${period}`]),x,priceY)}/> : null)}
      {preferences.volume ? <>
        <line className="panel-zero-line" x1={left} x2={width-right} y1={volumeBottom} y2={volumeBottom}/>
        {points.map((point,index)=><rect className={`volume-panel-bar ${point.close>=point.open?"up":"down"}`} key={point.time} x={x(index)-bodyWidth/2} y={volumeBottom-(point.volume??0)/maxVolume*(volumeBottom-volumeTop)} width={bodyWidth} height={(point.volume??0)/maxVolume*(volumeBottom-volumeTop)}/>) }
      </> : null}
      {preferences.macd ? <>
        <line className="panel-zero-line" x1={left} x2={width-right} y1={macdY(0)} y2={macdY(0)}/>
        {indicators.map((item,index)=>item.macdHistogram===null?null:<rect className={`macd-bar ${(item.macdHistogram??0)>=0?"up":"down"}`} key={item.time} x={x(index)-bodyWidth/2} y={Math.min(macdY(item.macdHistogram),macdY(0))} width={bodyWidth} height={Math.max(1,Math.abs(macdY(item.macdHistogram)-macdY(0)))}/>) }
        <path className="indicator-line macd-dif" d={linePath(indicators.map((item)=>item.macdDif),x,macdY)}/><path className="indicator-line macd-dea" d={linePath(indicators.map((item)=>item.macdDea),x,macdY)}/>
      </> : null}
      {preferences.rsi ? <>
        {[30,70].map((value)=><line className="rsi-guide" key={value} x1={left} x2={width-right} y1={rsiY(value)} y2={rsiY(value)}/>) }
        <path className="indicator-line rsi-line" d={linePath(indicators.map((item)=>item.rsi14),x,rsiY)}/>
      </> : null}
      {[...new Set([0,Math.floor((points.length-1)/2),points.length-1])].map((index)=><text className="chart-axis-label chart-time-label" key={index} x={x(index)} y={height-6} textAnchor="middle">{formatChartTime(points[index].time, preferences.interval, language, false)}</text>)}
    </>, [analysis, card, height, indicators, language, points, preferences, rawMin, rawMax, range]);
  return (
    <svg ref={chartRef} className="kline-chart technical-kline-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="K line technical chart"
      onClick={() => setPinned(null)} onMouseLeave={() => setHovered(null)} onMouseMove={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const svgX = (event.clientX - bounds.left) / bounds.width * width;
        setHovered(Math.max(0, Math.min(points.length - 1, Math.floor((svgX - left) / step))));
      }}>
      {staticLayer}
      {points.map((point,index)=><rect className="candle-hit-area" key={point.time} x={left+step*index} y={mainTop} width={step} height={mainBottom-mainTop} onClick={(event)=>{event.stopPropagation();setPinned(pinned===index?null:index);}}/>)}
      {pinned !== null ? <rect className="candle-pin-highlight" x={left+step*pinned} y={mainTop} width={step} height={mainBottom-mainTop}/> : null}
      {hover ? <><line className="chart-crosshair" x1={hover.x} x2={hover.x} y1={mainTop} y2={rsiBottom}/><ChartTooltip point={hover.point} metric={hover.metric} interval={analysis?.interval ?? "5m"} x={hover.x > width/2 ? left+8 : width-right-314} y={mainTop+8} language={language}/></> : null}
    </svg>
  );
}

function HorizontalLine({value,y,left,right,className,label}:{value:number;y:number;left:number;right:number;className:string;label:string}) { return <g className={className}><line x1={left} x2={right} y1={y} y2={y}/><text x={left+4} y={y-3}>{label} {axisPrice(value)}</text></g>; }
function PlanPriceEdgeMarker({value,min,max,left,top,bottom,language}:{value:number;min:number;max:number;left:number;top:number;bottom:number;language:SupportedLanguage}) { const above=value>max; const y=above?top+10:bottom-4; return <g className="planned-price-edge-marker"><text x={left+5} y={y}>{above?"▲":"▼"} {language==="zh-CN"?"远端计划价":"Far plan"} {axisPrice(value)}</text></g>; }
type TooltipValueColor = "default" | "up" | "down" | "ma5" | "ma10" | "ma20" | "ma60" | "dif" | "dea" | "macd-up" | "macd-down" | "rsi";
type ChartTooltipRow = { key: string; label: string; value: string; color: TooltipValueColor };

export function buildChartTooltipRows(point: KLinePoint, metric: TechnicalIndicatorPoint, language: SupportedLanguage, interval: ChartDisplayPreferences["interval"] = "1d"): ChartTooltipRow[] {
  const candleColor: TooltipValueColor = point.close >= point.open ? "up" : "down";
  const labels = language === "zh-CN" ? {
    time: "时间（Time）", open: "开盘（O）", high: "最高（H）", low: "最低（L）", close: "收盘（C）", volume: "成交量（V）",
    ma5: movingAverageLabel(5, interval, language), ma10: movingAverageLabel(10, interval, language), ma20: movingAverageLabel(20, interval, language), ma60: movingAverageLabel(60, interval, language),
    dif: "快线（DIF）", dea: "慢线（DEA）", macd: "柱值（MACD）", rsi: "强弱（RSI14）"
  } : {
    time: "Time", open: "Open (O)", high: "High (H)", low: "Low (L)", close: "Close (C)", volume: "Volume (V)",
    ma5: movingAverageLabel(5, interval, language), ma10: movingAverageLabel(10, interval, language), ma20: movingAverageLabel(20, interval, language), ma60: movingAverageLabel(60, interval, language),
    dif: "Fast line (DIF)", dea: "Signal line (DEA)", macd: "Histogram (MACD)", rsi: "Strength (RSI14)"
  };
  const rows: ChartTooltipRow[] = [
    { key: "time", label: labels.time, value: formatChartTime(point.time, interval, language, true), color: "default" },
    { key: "open", label: labels.open, value: axisPrice(point.open), color: candleColor },
    { key: "high", label: labels.high, value: axisPrice(point.high), color: candleColor },
    { key: "low", label: labels.low, value: axisPrice(point.low), color: candleColor },
    { key: "close", label: labels.close, value: axisPrice(point.close), color: candleColor },
    { key: "volume", label: labels.volume, value: point.volume === null ? "--" : new Intl.NumberFormat(language).format(point.volume), color: candleColor },
    { key: "ma5", label: labels.ma5, value: fmt(metric.ma5), color: "ma5" },
    { key: "ma10", label: labels.ma10, value: fmt(metric.ma10), color: "ma10" },
    { key: "ma20", label: labels.ma20, value: fmt(metric.ma20), color: "ma20" },
    { key: "ma60", label: labels.ma60, value: fmt(metric.ma60), color: "ma60" },
    { key: "dif", label: labels.dif, value: fmt(metric.macdDif), color: "dif" },
    { key: "dea", label: labels.dea, value: fmt(metric.macdDea), color: "dea" },
    { key: "macd", label: labels.macd, value: fmt(metric.macdHistogram), color: (metric.macdHistogram ?? 0) >= 0 ? "macd-up" : "macd-down" },
    { key: "rsi", label: labels.rsi, value: fmt(metric.rsi14), color: "rsi" }
  ];
  return rows.filter((row) => row.value !== "--");
}

function ChartTooltip({point,metric,interval,x,y,language}:{point:KLinePoint;metric:TechnicalIndicatorPoint;interval:ChartDisplayPreferences["interval"];x:number;y:number;language:SupportedLanguage}) {
  const rows = buildChartTooltipRows(point, metric, language, interval);
  return <g className="chart-tooltip">
    <rect x={x} y={y} width={306} height={rows.length * 16 + 14} rx={6}/>
    {rows.map((row,index)=><text key={row.key} x={x+10} y={y+17+index*16}>
      <tspan className="tooltip-key">{row.label}</tspan>
      <tspan className={`tooltip-value ${row.color}`} x={x+204}>{row.value}</tspan>
    </text>)}
  </g>;
}
function linePath(values:Array<number|null>,x:(index:number)=>number,y:(value:number)=>number):string { let open=false;return values.map((value,index)=>{if(value===null){open=false;return "";}const command=open?"L":"M";open=true;return `${command}${x(index).toFixed(2)},${y(value).toFixed(2)}`;}).filter(Boolean).join(" "); }
function defaultPreferences(stockCardId:string,interval:ChartDisplayPreferences["interval"]):ChartDisplayPreferences{return{stockCardId,interval,ma5:true,ma10:true,ma20:true,ma60:true,priceLevels:true,plannedPrices:true,includeFarPlannedPrices:false,volume:true,macd:true,rsi:true,updatedAt:new Date().toISOString()};}
function legendItems(language:SupportedLanguage,interval:ChartDisplayPreferences["interval"]):Array<[PreferenceKey,string]>{return [["ma5",movingAverageLabel(5,interval,language)],["ma10",movingAverageLabel(10,interval,language)],["ma20",movingAverageLabel(20,interval,language)],["ma60",movingAverageLabel(60,interval,language)],["priceLevels",language==="zh-CN"?"支撑/压力":"Levels"],["plannedPrices",language==="zh-CN"?"计划价":"Plans"],["includeFarPlannedPrices",language==="zh-CN"?"纳入远端计划价":"Include far plans"],["volume",language==="zh-CN"?"成交量":"Volume"],["macd","MACD"],["rsi","RSI"]];}
function axisPrice(value:number):string{return value<10?value.toFixed(3):value.toFixed(2);}
function fmt(value:number|null):string{return value===null?"--":value.toFixed(2);}
function formatChartTime(value: string, interval: ChartDisplayPreferences["interval"], language: SupportedLanguage, tooltip: boolean): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  if (isLongChartInterval(interval)) return date.toISOString().slice(0, interval === "1mo" && !tooltip ? 7 : 10);
  return date.toLocaleString(tooltip ? language : undefined, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function resolveChartPriceRange(points: KLinePoint[], levelPrices: number[], plannedPrices: number[], includeFar: boolean): { min: number; max: number; farPrices: number[] } {
  const baseMin = Math.min(...points.map((point) => point.low), ...levelPrices);
  const baseMax = Math.max(...points.map((point) => point.high), ...levelPrices);
  const baseSpan = Math.max(baseMax - baseMin, Math.abs(baseMax) * 0.001, 0.001);
  if (includeFar || plannedPrices.length === 0) {
    return { min: Math.min(baseMin, ...plannedPrices), max: Math.max(baseMax, ...plannedPrices), farPrices: [] };
  }
  const farPrices = plannedPrices.filter((value) => {
    const expanded = Math.max(baseMax, value) - Math.min(baseMin, value);
    return baseSpan / Math.max(expanded, baseSpan) < 0.65;
  });
  const included = plannedPrices.filter((value) => !farPrices.includes(value));
  return { min: Math.min(baseMin, ...included), max: Math.max(baseMax, ...included), farPrices };
}
