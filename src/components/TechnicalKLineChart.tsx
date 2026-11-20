import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ChartDisplayPreferences, KLinePoint, StockCard, TechnicalAnalysisResult, TechnicalIndicatorPoint } from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { DETAIL_CHART_VISIBLE_POINTS } from "../services/technical/TechnicalAnalysisConfig";
import { buildTechnicalIndicatorSeries } from "../services/technical/TechnicalIndicatorSeries";
import { movingAverageLabel } from "../services/technical/TechnicalIndicatorPresenter";
import { StorageService } from "../services/storage/StorageService";
import { isLongChartInterval } from "../services/market/barTime";
import { ChartDrawingShape, readChartDrawings, writeChartDrawings, type ChartAnchor, type ChartDrawing, type ChartDrawTool } from "./ChartDrawings";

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
  if (!points.length) return null;

  const toggle = (key: PreferenceKey) => {
    const next = { ...preferences, [key]: !preferences[key], updatedAt: new Date().toISOString() };
    setPreferences(next);
    void storage.saveChartDisplayPreferences(next);
  };

  return <ChartWorkspace
    key={`${card.id}:${interval}`} allPoints={points} allIndicators={fullIndicators}
    preferences={preferences} analysis={analysis} card={card} language={language} onToggle={toggle}
  />;
}

type PreferenceKey = Exclude<keyof ChartDisplayPreferences, "stockCardId" | "interval" | "updatedAt">;
type ChartViewport = { count: number; anchorTime: string | null };
type ChartDrag = {
  x: number;
  start: number;
  moved: boolean;
  drawing?: ChartDrawing;
  anchorIndex?: number;
  anchorPrice?: number;
};

const drawingTools = [
  ["cursor", "⌖", "十字光标", "Crosshair"],
  ["trend", "╱", "趋势线", "Trend line"],
  ["level", "━", "水平线", "Horizontal line"],
  ["box", "▭", "矩形", "Rectangle"],
  ["measure", "↔", "区间测量", "Measure range"],
  ["text", "T", "文字标注", "Text annotation"]
] as const;

function ChartWorkspace({ allPoints, allIndicators, preferences, analysis, card, language, onToggle }: {
  allPoints: KLinePoint[];
  allIndicators: TechnicalIndicatorPoint[];
  preferences: ChartDisplayPreferences;
  analysis: TechnicalAnalysisResult | null;
  card: StockCard;
  language: SupportedLanguage;
  onToggle: (key: PreferenceKey) => void;
}) {
  const text = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const clipId = useId();
  const total = allPoints.length;
  const [view, setView] = useState<ChartViewport>({ count: DETAIL_CHART_VISIBLE_POINTS, anchorTime: null });
  const [style, setStyle] = useState<"candles" | "line">("candles");
  const [openOptions, setOpenOptions] = useState<"style" | "indicators" | null>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const optionsId = useId();
  const [tool, setTool] = useState<ChartDrawTool>("cursor");
  const [snap, setSnap] = useState(false);
  const [locked, setLocked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<ChartAnchor | null>(null);
  const [pointer, setPointer] = useState<ChartAnchor | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState<ChartDrawing | null>(null);
  const [size, setSize] = useState({ width: 940, height: 550 });
  const drawingKey = `stock-watch-copilot-chart-drawings-v1:${card.id}:${preferences.interval}`;
  const [drawings, setDrawings] = useState(() => readChartDrawings(drawingKey));
  const [hovered, setHovered] = useState<number | null>(null);
  const [cursorY, setCursorY] = useState<number | null>(null);
  const [pinnedTime, setPinnedTime] = useState<string | null>(null);
  const chartRef = useRef<SVGSVGElement>(null);
  const drag = useRef<ChartDrag | null>(null);
  const wheelHandler = useRef<(event: WheelEvent, chart: SVGSVGElement) => void>(() => {});
  const horizontalWheelOffset = useRef(0);
  const indexByTime = useMemo(() => new Map(allPoints.map((point, index) => [point.time, index])), [allPoints]);
  function visibleRange(current: ChartViewport) {
    const count = Math.min(current.count, total);
    const start = current.anchorTime === null ? total - count : Math.min(total - count, indexByTime.get(current.anchorTime) ?? 0);
    return { start, count };
  }
  const viewport = visibleRange(view);
  const end = viewport.start + viewport.count;
  const points = useMemo(() => allPoints.slice(viewport.start, end), [allPoints, viewport.start, end]);
  const indicators = useMemo(() => allIndicators.slice(viewport.start, end), [allIndicators, viewport.start, end]);
  const pinnedIndex = pinnedTime === null ? -1 : (indexByTime.get(pinnedTime) ?? -1) - viewport.start;
  const pinned = pinnedIndex >= 0 && pinnedIndex < viewport.count ? pinnedIndex : null;

  useEffect(() => {
    if (!openOptions) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !optionsRef.current?.contains(event.target)) setOpenOptions(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      optionsRef.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
      setOpenOptions(null);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [openOptions]);

  useEffect(() => {
    if (pinned === null && pending === null && tool === "cursor") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const dialog = event.target instanceof Element ? event.target.closest('[aria-modal="true"]') : null;
      if (dialog && !dialog.contains(chartRef.current)) return;
      event.preventDefault();
      setPinnedTime(null);
      setPending(null);
      setTool("cursor");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [pending, pinned, tool]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      if (width > 0 && height > 0) setSize(current => current.width === width && current.height === height ? current : { width, height });
    });
    const onWheel = (event: WheelEvent) => wheelHandler.current(event, chart);
    observer.observe(chart);
    chart.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      chart.removeEventListener("wheel", onWheel);
    };
  }, []);

  function commitDrawings(next: ChartDrawing[]) {
    setDrawings(next);
    writeChartDrawings(drawingKey, next);
  }

  function removeDrawing() {
    if (!selected || locked) return;
    commitDrawings(drawings.filter(drawing => drawing.id !== selected));
    setSelected(null);
  }

  function panTo(start: number) {
    setView(current => anchorViewport(start, visibleRange(current).count));
    setPinnedTime(null);
    setHovered(null);
  }

  function anchorViewport(start: number, count: number): ChartViewport {
    const index = Math.max(0, Math.min(total - count, start));
    return { count, anchorTime: index + count === total ? null : allPoints[index].time };
  }

  function resetView() {
    setView({ count: DETAIL_CHART_VISIBLE_POINTS, anchorTime: null });
    setPinnedTime(null);
    setHovered(null);
  }

  function zoom(scale: number, anchor = 1) {
    const ratio = Math.max(0, Math.min(1, anchor));
    setView(previous => {
      const current = visibleRange(previous);
      const count = Math.max(Math.min(8, total), Math.min(total, Math.round(current.count * scale)));
      return anchorViewport(Math.round(current.start + (current.count - count) * ratio), count);
    });
    setPinnedTime(null);
    setHovered(null);
  }

  const { width, height } = size;
  const left = 14;
  const right = 74;
  const mainTop = 22;
  const indicatorHeight = (preferences.volume ? 76 : 0) + (preferences.macd ? 70 : 0) + (preferences.rsi ? 64 : 0);
  const paneScale = Math.min(1, Math.max(0.3, (height - mainTop - 22 - 120) / Math.max(1, indicatorHeight)));
  const mainBottom = height - 22 - indicatorHeight * paneScale;
  const paneGap = 18 * paneScale;
  const volumeTop = mainBottom + paneGap;
  const volumeBottom = preferences.volume ? volumeTop + 58 * paneScale : mainBottom;
  const macdTop = volumeBottom + paneGap;
  const macdBottom = preferences.macd ? macdTop + 52 * paneScale : volumeBottom;
  const rsiTop = macdBottom + paneGap;
  const rsiBottom = preferences.rsi ? rsiTop + 46 * paneScale : macdBottom;
  const chartWidth = width - left - right;
  const step = chartWidth / points.length;
  wheelHandler.current = (event, chart) => {
    if (!event.deltaX && !event.deltaY) return;
    event.preventDefault();
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? chartWidth : 1;
      horizontalWheelOffset.current += event.deltaX * unit;
      const offset = Math.trunc(horizontalWheelOffset.current / step);
      if (!offset) return;
      horizontalWheelOffset.current -= offset * step;
      setView(current => {
        const { start, count } = visibleRange(current);
        return anchorViewport(start + offset, count);
      });
      setPinnedTime(null);
      setHovered(null);
      return;
    }
    horizontalWheelOffset.current = 0;
    const bounds = chart.getBoundingClientRect();
    const plotX = (event.clientX - bounds.left) * width / bounds.width - left;
    zoom(event.deltaY < 0 ? 0.85 : 1.18, plotX / chartWidth);
  };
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
  const bodyWidth = step * 0.68;
  const activeIndex = pinned ?? hovered;
  const hover = activeIndex === null || !points[activeIndex] ? null
    : { point: points[activeIndex], metric: indicators[activeIndex], x: x(activeIndex) };
  const shownPoint = hover?.point ?? points.at(-1)!;
  const shownIndicator = hover?.metric ?? indicators.at(-1)!;
  const last = points.at(-1)!;
  const lastIsCurrent = viewport.start + viewport.count === total;
  const ticks = [...new Set(Array.from({ length: 6 }, (_, i) => Math.round((points.length - 1) * i / 5)))];
  const priceAt = (py: number) => max - (py - mainTop) / (mainBottom - mainTop) * range;
  const xAt = (time: string) => {
    const index = indexByTime.get(time);
    return index === undefined ? null : x(index - viewport.start);
  };

  function chartPosition(event: React.PointerEvent<SVGElement>) {
    const bounds = chartRef.current!.getBoundingClientRect();
    const px = (event.clientX - bounds.left) / bounds.width * width;
    const py = (event.clientY - bounds.top) / bounds.height * height;
    const index = Math.max(0, Math.min(points.length - 1, Math.floor((px - left) / step)));
    return { px, py, index };
  }

  function anchorAt(index: number, py: number) {
    const point = points[index];
    const price = priceAt(Math.max(mainTop, Math.min(mainBottom, py)));
    const prices = [point.open, point.high, point.low, point.close];
    return {
      time: point.time,
      price: snap ? prices.reduce((nearest, value) => Math.abs(value - price) < Math.abs(nearest - price) ? value : nearest) : price
    };
  }

  function onMove(event: React.PointerEvent<SVGSVGElement>) {
    const { index, py } = chartPosition(event);
    const activeDrag = drag.current;
    if (activeDrag && activeDrag.drawing) {
      if (activeDrag.anchorIndex === undefined || activeDrag.anchorPrice === undefined) return;
      const drawing = activeDrag.drawing;
      const startIndex = indexByTime.get(drawing.start.time);
      const endIndex = drawing.end ? indexByTime.get(drawing.end.time) : startIndex;
      if (startIndex === undefined || endIndex === undefined) return;
      const indexDelta = Math.max(-Math.min(startIndex, endIndex),
        Math.min(total - 1 - Math.max(startIndex, endIndex), viewport.start + index - activeDrag.anchorIndex));
      const priceDelta = priceAt(py) - activeDrag.anchorPrice;
      if (Math.abs(event.clientX - activeDrag.x) > 2 || Math.abs(priceDelta) > range * 0.003) {
        activeDrag.moved = true;
        setMoving({
          ...drawing,
          start: { time: allPoints[startIndex + indexDelta].time, price: drawing.start.price + priceDelta },
          end: drawing.end ? { time: allPoints[endIndex + indexDelta].time, price: drawing.end.price + priceDelta } : undefined
        });
      }
      return;
    }
    if (activeDrag && tool === "cursor") {
      const dx = event.clientX - activeDrag.x;
      if (activeDrag.moved || Math.abs(dx) > 5) {
        activeDrag.moved = true;
        const scaled = dx * width / chartRef.current!.getBoundingClientRect().width;
        panTo(activeDrag.start - Math.round(scaled / step));
        return;
      }
    }
    setHovered(index);
    setCursorY(py >= mainTop && py <= mainBottom ? py : null);
    if (pending) setPointer(anchorAt(index, py));
  }

  function onPointerUp(event: React.PointerEvent<SVGSVGElement>) {
    const activeDrag = drag.current;
    drag.current = null;
    if (!activeDrag) return;
    if (activeDrag.drawing) {
      if (activeDrag.moved && moving) commitDrawings(drawings.map(drawing => drawing.id === moving.id ? moving : drawing));
      setMoving(null);
      return;
    }
    if (activeDrag.moved) return;
    const { index, px, py } = chartPosition(event);
    if (px < left || px > width - right || py < mainTop || py > mainBottom) return;
    setSelected(null);
    if (tool === "cursor") {
      setPinnedTime(pinned === index ? null : points[index].time);
      return;
    }
    if (locked || hidden || (tool === "text" && !note.trim())) return;
    const anchor = anchorAt(index, py);
    if (!pending && tool !== "level" && tool !== "text") {
      setPending(anchor);
      setPointer(anchor);
      return;
    }
    const next: ChartDrawing = { id: crypto.randomUUID(), kind: tool, start: pending ?? anchor };
    if (pending) next.end = anchor;
    if (tool === "text") next.text = note.trim();
    commitDrawings([...drawings, next]);
    setSelected(next.id);
    setPending(null);
    setTool("cursor");
  }

  function selectDrawing(event: React.PointerEvent<SVGGElement>, drawing: ChartDrawing) {
    if (tool !== "cursor" || event.button !== 0) return;
    event.stopPropagation();
    setSelected(drawing.id);
    if (locked) return;
    const { index, py } = chartPosition(event);
    drag.current = { x: event.clientX, start: viewport.start, moved: false, drawing, anchorIndex: viewport.start + index, anchorPrice: priceAt(py) };
    chartRef.current?.setPointerCapture(event.pointerId);
  }

  const staticLayer = useMemo(() => <>
      {ticks.map(index => <line className="chart-grid-line chart-grid-vertical" key={index} x1={x(index)} x2={x(index)} y1={mainTop} y2={rsiBottom} />)}
      {lastIsCurrent && <g className={`chart-last-price ${last.close >= last.open ? "up" : "down"}`}>
        <line x1={left} x2={width - right} y1={priceY(last.close)} y2={priceY(last.close)} />
        <rect x={width - right + 1} y={priceY(last.close) - 8} width={57} height={16} rx={3} />
        <text x={width - right + 29} y={priceY(last.close) + 3} textAnchor="middle">{axisPrice(last.close)}</text>
      </g>}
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
      {style === "line" ? <path className="chart-close-line" d={linePath(points.map(point => point.close), x, priceY)} />
        : points.map((point,index) => { const openY=priceY(point.open);const closeY=priceY(point.close);const up=point.close>=point.open;return <g className={`candle ${up?"up":"down"}`} key={point.time}><line className="candle-wick" x1={x(index)} x2={x(index)} y1={priceY(point.high)} y2={priceY(point.low)}/><rect className="candle-body" x={x(index)-bodyWidth/2} y={Math.min(openY,closeY)} width={bodyWidth} height={Math.max(1,Math.abs(closeY-openY))}/></g>; })}
      {priceExtrema(points).map(({ value, index, above }) => (
        <text className="chart-extreme-label" key={`${index}:${above}`} x={x(index)}
          y={priceY(value) + (above ? -7 : 13)} textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}>
          {axisPrice(value)}
        </text>
      ))}
      {([5,10,20,60] as const).map((period) => preferences[`ma${period}`] ? <path className={`indicator-line ma${period}`} key={period} d={linePath(indicators.map((item) => item[`ma${period}`]),x,priceY)}/> : null)}
      {preferences.volume ? <>
        <text className="chart-pane-label" x={left} y={volumeTop - 4}>VOL</text>
        <line className="panel-zero-line" x1={left} x2={width-right} y1={volumeBottom} y2={volumeBottom}/>
        {points.map((point,index)=><rect className={`volume-panel-bar ${point.close>=point.open?"up":"down"}`} key={point.time} x={x(index)-bodyWidth/2} y={volumeBottom-(point.volume??0)/maxVolume*(volumeBottom-volumeTop)} width={bodyWidth} height={(point.volume??0)/maxVolume*(volumeBottom-volumeTop)}/>) }
      </> : null}
      {preferences.macd ? <>
        <text className="chart-pane-label" x={left} y={macdTop - 4}>MACD</text>
        <line className="panel-zero-line" x1={left} x2={width-right} y1={macdY(0)} y2={macdY(0)}/>
        {indicators.map((item,index)=>item.macdHistogram===null?null:<rect className={`macd-bar ${(item.macdHistogram??0)>=0?"up":"down"}`} key={item.time} x={x(index)-bodyWidth/2} y={Math.min(macdY(item.macdHistogram),macdY(0))} width={bodyWidth} height={Math.max(1,Math.abs(macdY(item.macdHistogram)-macdY(0)))}/>) }
        <path className="indicator-line macd-dif" d={linePath(indicators.map((item)=>item.macdDif),x,macdY)}/><path className="indicator-line macd-dea" d={linePath(indicators.map((item)=>item.macdDea),x,macdY)}/>
      </> : null}
      {preferences.rsi ? <>
        <text className="chart-pane-label" x={left} y={rsiTop - 4}>RSI</text>
        {[30,70].map((value)=><line className="rsi-guide" key={value} x1={left} x2={width-right} y1={rsiY(value)} y2={rsiY(value)}/>) }
        <path className="indicator-line rsi-line" d={linePath(indicators.map((item)=>item.rsi14),x,rsiY)}/>
      </> : null}
      {ticks.map(index => <text className="chart-axis-label chart-time-label" key={index} x={x(index)} y={height - 6}
        textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}>
        {formatChartTime(points[index].time, preferences.interval, language, false)}
      </text>)}
    </>, [points, indicators, preferences, style, card, analysis, lastIsCurrent, language, width, height]);
  const visibleDrawings = hidden ? [] : drawings.map(drawing => moving?.id === drawing.id ? moving : drawing);
  const chartStyles = { candles: text("蜡烛图", "Candles"), line: text("收盘线", "Close line") };
  return (
    <div className="technical-chart-wrap">
      <div className="chart-workspace-toolbar">
        <div className="chart-viewport-actions" role="group" aria-label={text("图表视图", "Chart view")}>
          <button type="button" aria-label={text("缩小图表", "Zoom out")} title={text("缩小图表", "Zoom out")} onClick={() => zoom(1.25)} disabled={viewport.count === total}>−</button>
          <button type="button" aria-label={text("放大图表", "Zoom in")} title={text("放大图表", "Zoom in")} onClick={() => zoom(0.8)} disabled={viewport.count <= 8}>+</button>
          <button type="button" onClick={resetView}>
            {text("重置视图", "Reset view")}
          </button>
        </div>
        <div className="chart-view-options" ref={optionsRef}>
          <div className="chart-dropdown">
            <button className="chart-dropdown-trigger" type="button" aria-expanded={openOptions === "style"}
              aria-controls={`${optionsId}-style`} onClick={() => setOpenOptions(openOptions === "style" ? null : "style")}>
              {chartStyles[style]}
            </button>
            <div id={`${optionsId}-style`} className="chart-dropdown-panel" role="group" aria-label={text("图表样式", "Chart style")} hidden={openOptions !== "style"}>
              {(["candles", "line"] as const).map(value => (
                <button type="button" key={value} aria-pressed={style === value} onClick={() => {
                  setStyle(value);
                  optionsRef.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
                  setOpenOptions(null);
                }}>{chartStyles[value]}</button>
              ))}
            </div>
          </div>
          <div className="chart-dropdown">
            <button className="chart-dropdown-trigger" type="button" aria-expanded={openOptions === "indicators"}
              aria-controls={`${optionsId}-indicators`} onClick={() => setOpenOptions(openOptions === "indicators" ? null : "indicators")}>
              {text("指标", "Indicators")}
            </button>
            <div id={`${optionsId}-indicators`} className="chart-dropdown-panel chart-indicator-legend" role="group"
              aria-label={text("指标", "Indicators")} hidden={openOptions !== "indicators"}>
              {legendItems(language, preferences.interval).map(([key, label]) => (
                <button type="button" key={key}
                  aria-pressed={preferences[key]} onClick={() => onToggle(key)}>{label}</button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="chart-workspace-body">
        <div className="chart-tool-rail" role="toolbar" aria-label={text("画线工具", "Drawing tools")}>
          {drawingTools.map(([value, icon, zh, en]) => (
            <button type="button" key={value} aria-label={text(zh, en)} title={text(zh, en)} aria-pressed={tool === value}
              disabled={value !== "cursor" && (hidden || locked)}
              onClick={() => { setTool(value); setPending(null); setPinnedTime(null); setSelected(null); }}>{icon}</button>
          ))}
          <span className="chart-tool-divider" />
          <button type="button" title={text("吸附价格", "Snap to price")} aria-label={text("吸附价格", "Snap to price")}
            aria-pressed={snap} onClick={() => setSnap(!snap)}>⊙</button>
          <button type="button" title={text("锁定标注", "Lock drawings")} aria-label={text("锁定标注", "Lock drawings")}
            aria-pressed={locked} onClick={() => { setLocked(!locked); setPending(null); setTool("cursor"); }}>▣</button>
          <button type="button" title={text("隐藏标注", "Hide drawings")} aria-label={text("隐藏标注", "Hide drawings")}
            aria-pressed={hidden} onClick={() => { setHidden(!hidden); setPending(null); setTool("cursor"); }}>◉</button>
          <button type="button" title={text("删除所选标注", "Delete selected drawing")} aria-label={text("删除所选标注", "Delete selected drawing")}
            disabled={!selected || locked || hidden} onClick={removeDrawing}>×</button>
        </div>
        <div className="chart-workspace-plot">
          <div className="chart-readout">
            <span className="chart-readout-date">{formatChartTime(shownPoint.time, preferences.interval, language, true)}</span>
            {[[text("开", "O"), shownPoint.open], [text("高", "H"), shownPoint.high], [text("低", "L"), shownPoint.low], [text("收", "C"), shownPoint.close]].map(([label, value]) => (
              <span key={label}>{label} <b>{axisPrice(Number(value))}</b></span>
            ))}
            {([5, 10, 20, 60] as const).map(period => preferences[`ma${period}`] && shownIndicator[`ma${period}`] !== null && (
              <span key={period} className={`chart-readout-ma ma${period}`}>MA{period} {fmt(shownIndicator[`ma${period}`])}</span>
            ))}
          </div>
          {tool === "text" && <input className="chart-annotation-input" aria-label={text("标注文字", "Annotation text")}
            placeholder={text("输入文字后点击图表放置", "Type a note, then click the chart")} value={note}
            maxLength={100} onChange={event => setNote(event.target.value)} autoFocus />}
          <svg ref={chartRef} className={`kline-chart technical-kline-chart chart-tool-${tool}`} viewBox={`0 0 ${width} ${height}`}
            role="img" aria-label={text("K 线图表", "K line technical chart")} tabIndex={0}
            onPointerDown={event => {
              if (event.button !== 0) return;
              drag.current = { x: event.clientX, start: viewport.start, moved: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={onMove} onPointerUp={onPointerUp}
            onPointerCancel={() => { drag.current = null; setMoving(null); }}
            onPointerLeave={() => { setHovered(null); setCursorY(null); }}
            onDoubleClick={() => { if (tool === "cursor") resetView(); }}
            onKeyDown={event => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                panTo(viewport.start + (event.key === "ArrowLeft" ? -1 : 1));
              } else if (event.key === "+" || event.key === "-") {
                event.preventDefault();
                zoom(event.key === "+" ? 0.8 : 1.25);
              } else if (event.key === "Delete" || event.key === "Backspace") {
                event.preventDefault();
                if (!hidden) removeDrawing();
              }
            }}>
            <defs><clipPath id={clipId}><rect x={left} y={mainTop} width={chartWidth} height={mainBottom - mainTop} /></clipPath></defs>
            {staticLayer}
            {points.map((point, index) => <rect className="candle-hit-area" key={point.time} x={left + step * index}
              y={mainTop} width={step} height={mainBottom - mainTop} />)}
            {pinned !== null && <rect className="candle-pin-highlight" x={left + step * pinned} y={mainTop} width={step} height={mainBottom - mainTop} />}
            <g clipPath={`url(#${clipId})`} className={tool === "cursor" ? "chart-drawing-layer" : "chart-drawing-layer inactive"}>
              {visibleDrawings.map(drawing => <ChartDrawingShape key={drawing.id} drawing={drawing} xAt={xAt} yAt={priceY}
                barIndex={time => indexByTime.get(time)} left={left} right={width - right} selected={drawing.id === selected}
                onPointerDown={event => selectDrawing(event, drawing)} />)}
              {pending && pointer && tool !== "cursor" && <ChartDrawingShape drawing={{ id: "preview", kind: tool, start: pending, end: pointer }}
                xAt={xAt} yAt={priceY} barIndex={time => indexByTime.get(time)} left={left} right={width - right} preview />}
            </g>
            {hover && tool === "cursor" && <>
              <line className="chart-crosshair" x1={hover.x} x2={hover.x} y1={mainTop} y2={rsiBottom} />
              {cursorY !== null && pinned === null && <line className="chart-crosshair" x1={left} x2={width - right} y1={cursorY} y2={cursorY} />}
              {pinned !== null && <ChartTooltip point={hover.point} metric={hover.metric} interval={preferences.interval}
                x={hover.x > width / 2 ? left + 8 : width - right - 314} y={mainTop + 8} language={language} />}
            </>}
          </svg>
          <div className="chart-history">
            <input type="range" min={0} max={Math.max(0, total - viewport.count)} value={viewport.start}
              aria-label={text("浏览历史 K 线", "Browse chart history")} onChange={event => panTo(Number(event.target.value))}
              disabled={viewport.count === total} />
            <span>{viewport.start + 1}–{viewport.start + viewport.count} / {total}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function priceExtrema(points: KLinePoint[]) {
  let high = 0, low = 0;
  points.forEach((point, index) => {
    if (point.high > points[high].high) high = index;
    if (point.low < points[low].low) low = index;
  });
  return [{ value: points[high].high, index: high, above: true }, { value: points[low].low, index: low, above: false }];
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
  if (interval === "1d" || isLongChartInterval(interval)) return date.toISOString().slice(0, interval === "1mo" && !tooltip ? 7 : 10);
  return date.toLocaleString(language, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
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
