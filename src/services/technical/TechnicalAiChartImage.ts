import type { KLinePoint, StockCard, TechnicalAiChartImage, TechnicalAnalysisResult } from "../../types/domain";
import { DETAIL_CHART_VISIBLE_POINTS } from "./TechnicalAnalysisConfig";
import { buildTechnicalIndicatorSeries } from "./TechnicalIndicatorSeries";

const WIDTH = 1200;
const HEIGHT = 720;
const LEFT = 56;
const RIGHT = 92;
const CHART_TOP = 72;
const CHART_BOTTOM = 474;
const VOLUME_TOP = 526;
const VOLUME_BOTTOM = 650;

export function createTechnicalAiChartImage(input: {
  card: StockCard;
  points: KLinePoint[];
  analysis: TechnicalAnalysisResult;
}): TechnicalAiChartImage {
  if (typeof document === "undefined") {
    throw new Error("当前环境无法生成图表图片。");
  }
  const points = input.points.slice(-DETAIL_CHART_VISIBLE_POINTS);
  if (!points.length) {
    throw new Error("没有可用于生成图表图片的 K 线数据。");
  }
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("无法初始化图表图片画布。");
  }

  drawChart(context, input.card, points, input.analysis, input.points);
  return {
    mimeType: "image/png",
    dataUrl: canvas.toDataURL("image/png"),
    width: WIDTH,
    height: HEIGHT,
    sourceFingerprint: input.analysis.sourceFingerprint
  };
}

function drawChart(
  context: CanvasRenderingContext2D,
  card: StockCard,
  points: KLinePoint[],
  analysis: TechnicalAnalysisResult,
  allPoints: KLinePoint[]
) {
  context.fillStyle = "#10151c";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#e6edf5";
  context.font = "600 24px -apple-system, BlinkMacSystemFont, sans-serif";
  context.fillText(`${card.name} · ${card.market} ${card.symbol} · ${analysis.interval}`, LEFT, 36);
  context.fillStyle = "#98a7b7";
  context.font = "16px -apple-system, BlinkMacSystemFont, sans-serif";
  context.fillText(`最近 ${points.length} 根 K 线 · ${formatTime(points[0].time)} — ${formatTime(points[points.length - 1].time)}`, LEFT, 58);

  const range = priceRange(points, analysis);
  const chartWidth = WIDTH - LEFT - RIGHT;
  const chartHeight = CHART_BOTTOM - CHART_TOP;
  const priceY = (value: number) => CHART_TOP + (range.max - value) / (range.max - range.min) * chartHeight;
  const x = (index: number) => LEFT + (index + 0.5) * chartWidth / points.length;
  const step = chartWidth / points.length;

  context.strokeStyle = "#2a3542";
  context.lineWidth = 1;
  context.font = "14px -apple-system, BlinkMacSystemFont, sans-serif";
  context.fillStyle = "#9eacbb";
  for (let index = 0; index < 5; index += 1) {
    const value = range.max - (range.max - range.min) * index / 4;
    const y = priceY(value);
    context.beginPath(); context.moveTo(LEFT, y); context.lineTo(WIDTH - RIGHT, y); context.stroke();
    context.fillText(value.toFixed(2), WIDTH - RIGHT + 10, y + 5);
  }

  for (const zone of analysis.supports) drawZone(context, zone.low, zone.high, "rgba(46, 204, 113, 0.14)", priceY);
  for (const zone of analysis.resistances) drawZone(context, zone.low, zone.high, "rgba(244, 96, 96, 0.14)", priceY);
  if (card.plannedBuyPrice !== null && card.plannedBuyPrice >= range.min && card.plannedBuyPrice <= range.max) drawPriceLine(context, card.plannedBuyPrice, "#4cc979", priceY, "计划买");
  if (card.plannedSellPrice !== null && card.plannedSellPrice >= range.min && card.plannedSellPrice <= range.max) drawPriceLine(context, card.plannedSellPrice, "#ef6b73", priceY, "计划卖");

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const color = point.close >= point.open ? "#ef5b5b" : "#3fbf78";
    const center = x(index);
    const bodyWidth = Math.max(2, Math.min(10, step * 0.58));
    context.strokeStyle = color;
    context.fillStyle = color;
    context.beginPath(); context.moveTo(center, priceY(point.high)); context.lineTo(center, priceY(point.low)); context.stroke();
    context.fillRect(center - bodyWidth / 2, Math.min(priceY(point.open), priceY(point.close)), bodyWidth, Math.max(1, Math.abs(priceY(point.open) - priceY(point.close))));
  }

  const indicators = buildTechnicalIndicatorSeries(allPoints).points.slice(-points.length);
  drawIndicatorLine(context, indicators.map((point) => point.ma5), x, priceY, "#f5c453");
  drawIndicatorLine(context, indicators.map((point) => point.ma10), x, priceY, "#72b7ff");
  drawIndicatorLine(context, indicators.map((point) => point.ma20), x, priceY, "#c98cff");
  drawIndicatorLine(context, indicators.map((point) => point.ma60), x, priceY, "#ff9a62");
  drawVolume(context, points, x, step);

  context.fillStyle = "#f5c453"; context.fillText("MA5", LEFT, HEIGHT - 22);
  context.fillStyle = "#72b7ff"; context.fillText("MA10", LEFT + 54, HEIGHT - 22);
  context.fillStyle = "#c98cff"; context.fillText("MA20", LEFT + 118, HEIGHT - 22);
  context.fillStyle = "#ff9a62"; context.fillText("MA60", LEFT + 182, HEIGHT - 22);
}

function priceRange(points: KLinePoint[], analysis: TechnicalAnalysisResult) {
  const values = [
    ...points.flatMap((point) => [point.low, point.high]),
    ...analysis.supports.flatMap((zone) => [zone.low, zone.high]),
    ...analysis.resistances.flatMap((zone) => [zone.low, zone.high])
  ].filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * 0.06, max * 0.001, 0.001);
  return { min: min - padding, max: max + padding };
}

function drawZone(context: CanvasRenderingContext2D, low: number, high: number, color: string, priceY: (value: number) => number) {
  context.fillStyle = color;
  context.fillRect(LEFT, priceY(high), WIDTH - LEFT - RIGHT, Math.max(1, priceY(low) - priceY(high)));
}

function drawPriceLine(context: CanvasRenderingContext2D, value: number, color: string, priceY: (value: number) => number, label: string) {
  const y = priceY(value);
  context.save(); context.strokeStyle = color; context.setLineDash([5, 4]);
  context.beginPath(); context.moveTo(LEFT, y); context.lineTo(WIDTH - RIGHT, y); context.stroke(); context.restore();
  context.fillStyle = color; context.fillText(`${label} ${value.toFixed(2)}`, LEFT + 6, y - 5);
}

function drawIndicatorLine(context: CanvasRenderingContext2D, values: Array<number | null>, x: (index: number) => number, y: (value: number) => number, color: string) {
  context.beginPath();
  let started = false;
  values.forEach((value, index) => {
    if (value === null) { started = false; return; }
    if (!started) { context.moveTo(x(index), y(value)); started = true; } else context.lineTo(x(index), y(value));
  });
  context.strokeStyle = color; context.lineWidth = 1.6; context.stroke();
}

function drawVolume(context: CanvasRenderingContext2D, points: KLinePoint[], x: (index: number) => number, step: number) {
  const maxVolume = Math.max(...points.map((point) => point.volume ?? 0), 1);
  context.strokeStyle = "#2a3542"; context.beginPath(); context.moveTo(LEFT, VOLUME_BOTTOM); context.lineTo(WIDTH - RIGHT, VOLUME_BOTTOM); context.stroke();
  points.forEach((point, index) => {
    const height = ((point.volume ?? 0) / maxVolume) * (VOLUME_BOTTOM - VOLUME_TOP);
    context.fillStyle = point.close >= point.open ? "#ef5b5b" : "#3fbf78";
    context.fillRect(x(index) - Math.max(1, step * 0.28), VOLUME_BOTTOM - height, Math.max(2, step * 0.56), height);
  });
  context.fillStyle = "#9eacbb"; context.fillText("成交量", LEFT, VOLUME_TOP - 8);
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}
