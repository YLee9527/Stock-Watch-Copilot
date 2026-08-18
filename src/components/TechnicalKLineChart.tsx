import { useEffect, useMemo, useState } from "react";
import type { ChartDisplayPreferences, KLinePoint, StockCard, TechnicalAnalysisResult, TechnicalIndicatorPoint } from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { DETAIL_CHART_VISIBLE_POINTS } from "../services/technical/TechnicalAnalysisConfig";
import { buildTechnicalIndicatorSeries } from "../services/technical/TechnicalIndicatorSeries";
import { StorageService } from "../services/storage/StorageService";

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
  const [hovered, setHovered] = useState<number | null>(null);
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
  const visiblePoints = points.slice(-DETAIL_CHART_VISIBLE_POINTS);
  const visibleIndicators = fullIndicators.slice(-visiblePoints.length);
  if (visiblePoints.length === 0) return null;

  const toggle = (key: PreferenceKey) => {
    const next = { ...preferences, [key]: !preferences[key], updatedAt: new Date().toISOString() };
    setPreferences(next);
    void storage.saveChartDisplayPreferences(next);
  };

  return (
    <div className="technical-chart-wrap">
      <div className="chart-indicator-legend">
        {legendItems(language).map(([key, label]) => (
          <button className={preferences[key] ? `active indicator-${key}` : ""} type="button" key={key} onClick={() => toggle(key)}>{label}</button>
        ))}
      </div>
      <ChartSvg
        points={visiblePoints}
        indicators={visibleIndicators}
        preferences={preferences}
        analysis={analysis}
        card={card}
        hovered={hovered}
        onHover={setHovered}
        language={language}
      />
    </div>
  );
}

type PreferenceKey = Exclude<keyof ChartDisplayPreferences, "stockCardId" | "interval" | "updatedAt">;

function ChartSvg({ points, indicators, preferences, analysis, card, hovered, onHover, language }: {
  points: KLinePoint[];
  indicators: TechnicalIndicatorPoint[];
  preferences: ChartDisplayPreferences;
  analysis: TechnicalAnalysisResult | null;
  card: StockCard;
  hovered: number | null;
  onHover: (index: number | null) => void;
  language: SupportedLanguage;
}) {
  const width = 820; const left = 14; const right = 68; const mainTop = 18; const mainBottom = 258;
  const volumeTop = 278; const volumeBottom = preferences.volume ? 348 : 278;
  const macdTop = volumeBottom + (preferences.volume ? 22 : 0); const macdBottom = macdTop + (preferences.macd ? 78 : 0);
  const rsiTop = macdBottom + (preferences.macd ? 22 : 0); const rsiBottom = rsiTop + (preferences.rsi ? 74 : 0);
  const height = rsiBottom + (preferences.rsi ? 28 : 22);
  const chartWidth = width - left - right;
  const step = chartWidth / points.length;
  const extraPrices = [card.plannedBuyPrice, card.plannedSellPrice,
    ...(analysis?.supports.flatMap((zone) => [zone.low, zone.high]) ?? []),
    ...(analysis?.resistances.flatMap((zone) => [zone.low, zone.high]) ?? [])].filter((value): value is number => value !== null);
  const rawMin = Math.min(...points.map((point) => point.low), ...extraPrices);
  const rawMax = Math.max(...points.map((point) => point.high), ...extraPrices);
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
  const hover = hovered === null ? null : { point: points[hovered], metric: indicators[hovered], x: x(hovered) };
  return (
    <svg className="kline-chart technical-kline-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="K line technical chart"
      onMouseLeave={() => onHover(null)} onMouseMove={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const svgX = (event.clientX - bounds.left) / bounds.width * width;
        onHover(Math.max(0, Math.min(points.length - 1, Math.floor((svgX - left) / step))));
      }}>
      {[0,1,2,3,4].map((index) => { const value=max-range*index/4; const y=priceY(value); return <g key={index}><line className="chart-grid-line" x1={left} x2={width-right} y1={y} y2={y}/><text className="chart-axis-label" x={width-right+7} y={y+4}>{axisPrice(value)}</text></g>; })}
      {preferences.priceLevels && analysis ? <>
        {analysis.supports.map((zone) => <rect className="price-zone support-zone" key={zone.id} x={left} width={chartWidth} y={priceY(zone.high)} height={Math.max(1,priceY(zone.low)-priceY(zone.high))}/>) }
        {analysis.resistances.map((zone) => <rect className="price-zone resistance-zone" key={zone.id} x={left} width={chartWidth} y={priceY(zone.high)} height={Math.max(1,priceY(zone.low)-priceY(zone.high))}/>) }
      </> : null}
      {preferences.plannedPrices ? <>
        {card.plannedBuyPrice !== null ? <HorizontalLine value={card.plannedBuyPrice} y={priceY(card.plannedBuyPrice)} left={left} right={width-right} className="planned-buy-line" label={language === "zh-CN" ? "计划买" : "Plan buy"}/> : null}
        {card.plannedSellPrice !== null ? <HorizontalLine value={card.plannedSellPrice} y={priceY(card.plannedSellPrice)} left={left} right={width-right} className="planned-sell-line" label={language === "zh-CN" ? "计划卖" : "Plan sell"}/> : null}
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
      {hover ? <><line className="chart-crosshair" x1={hover.x} x2={hover.x} y1={mainTop} y2={rsiBottom}/><ChartTooltip point={hover.point} metric={hover.metric} x={hover.x > width/2 ? left+8 : width-right-238} y={mainTop+8} language={language}/></> : null}
      {[0,Math.floor((points.length-1)/2),points.length-1].map((index)=><text className="chart-axis-label chart-time-label" key={index} x={x(index)} y={height-6} textAnchor="middle">{formatTime(points[index]?.time)}</text>)}
    </svg>
  );
}

function HorizontalLine({value,y,left,right,className,label}:{value:number;y:number;left:number;right:number;className:string;label:string}) { return <g className={className}><line x1={left} x2={right} y1={y} y2={y}/><text x={left+4} y={y-3}>{label} {axisPrice(value)}</text></g>; }
function ChartTooltip({point,metric,x,y,language}:{point:KLinePoint;metric:TechnicalIndicatorPoint;x:number;y:number;language:SupportedLanguage}) { const rows=[formatTime(point.time),`O ${axisPrice(point.open)} H ${axisPrice(point.high)} L ${axisPrice(point.low)} C ${axisPrice(point.close)}`,`V ${point.volume??"--"}`,`MA5 ${fmt(metric.ma5)} · MA20 ${fmt(metric.ma20)}`,`MACD ${fmt(metric.macdHistogram)} · RSI ${fmt(metric.rsi14)}`];return <g className="chart-tooltip"><rect x={x} y={y} width={230} height={82} rx={5}/>{rows.map((row,index)=><text key={row} x={x+8} y={y+15+index*14}>{row}{index===0&&language==="zh-CN"?"":""}</text>)}</g>; }
function linePath(values:Array<number|null>,x:(index:number)=>number,y:(value:number)=>number):string { let open=false;return values.map((value,index)=>{if(value===null){open=false;return "";}const command=open?"L":"M";open=true;return `${command}${x(index).toFixed(2)},${y(value).toFixed(2)}`;}).filter(Boolean).join(" "); }
function defaultPreferences(stockCardId:string,interval:ChartDisplayPreferences["interval"]):ChartDisplayPreferences{return{stockCardId,interval,ma5:true,ma10:true,ma20:true,ma60:true,priceLevels:true,plannedPrices:true,volume:true,macd:true,rsi:true,updatedAt:new Date().toISOString()};}
function legendItems(language:SupportedLanguage):Array<[PreferenceKey,string]>{return [["ma5","MA5"],["ma10","MA10"],["ma20","MA20"],["ma60","MA60"],["priceLevels",language==="zh-CN"?"支撑/压力":"Levels"],["plannedPrices",language==="zh-CN"?"计划价":"Plans"],["volume",language==="zh-CN"?"成交量":"Volume"],["macd","MACD"],["rsi","RSI"]];}
function axisPrice(value:number):string{return value<10?value.toFixed(3):value.toFixed(2);}
function fmt(value:number|null):string{return value===null?"--":value.toFixed(2);}
function formatTime(value:string):string{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString(undefined,{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}):value;}
