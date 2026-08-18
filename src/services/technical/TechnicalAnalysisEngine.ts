import type {
  KLinePoint,
  KLineSeries,
  MetricResult,
  MovingAverageValue,
  TechnicalAnalysisResult,
  TrendValue
} from "../../types/domain";
import { detectCandlestickPatterns } from "./candlestickPatterns";
import { DEFAULT_TECHNICAL_RULE_SET, type TechnicalRuleSet } from "./TechnicalAnalysisConfig";
import { createSourceFingerprint } from "./fingerprint";
import {
  calculateAtr,
  calculateMacd,
  calculateMovingAverage,
  calculateRsi,
  calculateVolume,
  unavailable
} from "./indicators";
import { analyzeMarketStructure, findSwingPoints } from "./marketStructure";
import { detectPriceZones } from "./priceLevels";

export class TechnicalAnalysisEngine {
  constructor(private readonly rules: TechnicalRuleSet = DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet) {}

  analyze(series: KLineSeries): TechnicalAnalysisResult {
    const normalized = normalizePoints(series.points);
    const points = normalized.points;
    const closes = points.map((point) => point.close);
    const atr14 = calculateAtr(points);
    const atr = atr14.status === "available" ? atr14.value.value : null;
    const ma5 = calculateMovingAverage(closes, 5, atr, this.rules);
    const ma10 = calculateMovingAverage(closes, 10, atr, this.rules);
    const ma20 = calculateMovingAverage(closes, 20, atr, this.rules);
    const ma60 = calculateMovingAverage(closes, 60, atr, this.rules);
    const macd = calculateMacd(closes);
    const rsi14 = calculateRsi(closes);
    const volume = calculateVolume(points);
    const shortTrend = deriveShortTrend(points, ma5, ma10, ma20);
    const mediumTrend = deriveMediumTrend(points, ma20, ma60);
    const marketStructure = analyzeMarketStructure(points, this.rules);
    const swings = findSwingPoints(points, this.rules);
    const zones = detectPriceZones({
      points,
      swings,
      atr,
      ma20: metricValue(ma20),
      ma60: metricValue(ma60),
      rules: this.rules
    });
    const metrics = [ma5, ma10, ma20, ma60, macd, rsi14, atr14, volume, shortTrend, mediumTrend, marketStructure];
    const availableCount = metrics.filter((metric) => metric.status === "available").length;
    const status = points.length < 15 || availableCount === 0 ? "insufficient_data" : availableCount === metrics.length ? "ready" : "partial";
    return {
      version: 1,
      status,
      rulesVersion: this.rules.version,
      market: series.market,
      symbol: series.symbol,
      interval: series.interval,
      chartProviderId: series.chartProviderId,
      sourceFingerprint: createSourceFingerprint(series, points),
      pointCount: points.length,
      firstPointTime: points.at(0)?.time ?? null,
      lastPointTime: points.at(-1)?.time ?? null,
      currentClose: points.at(-1)?.close ?? null,
      movingAverages: { ma5, ma10, ma20, ma60 },
      macd,
      rsi14,
      atr14,
      volume,
      shortTrend,
      mediumTrend,
      marketStructure,
      supports: zones.supports,
      resistances: zones.resistances,
      patterns: detectCandlestickPatterns(points),
      warnings: normalized.warnings
    };
  }
}

export function normalizePoints(input: KLinePoint[]): { points: KLinePoint[]; warnings: string[] } {
  const warnings: string[] = [];
  const byTime = new Map<string, KLinePoint>();
  input.forEach((point) => byTime.set(point.time, point));
  if (byTime.size !== input.length) warnings.push("duplicate_time_removed");
  const points: KLinePoint[] = [];
  for (const point of [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time))) {
    const prices = [point.open, point.high, point.low, point.close];
    const valid = point.time.trim().length > 0
      && prices.every((value) => Number.isFinite(value) && value > 0)
      && point.high >= Math.max(point.open, point.close)
      && point.low <= Math.min(point.open, point.close)
      && point.high >= point.low;
    if (!valid) {
      warnings.push(`invalid_ohlc:${point.time}`);
      continue;
    }
    const volume = point.volume !== null && (!Number.isFinite(point.volume) || point.volume < 0) ? null : point.volume;
    if (volume !== point.volume) warnings.push(`invalid_volume:${point.time}`);
    points.push({ ...point, volume });
  }
  return { points, warnings };
}

function deriveShortTrend(
  points: KLinePoint[],
  ma5: MetricResult<MovingAverageValue>,
  ma10: MetricResult<MovingAverageValue>,
  ma20: MetricResult<MovingAverageValue>
): MetricResult<TrendValue> {
  if (ma5.status === "unavailable" || ma10.status === "unavailable" || ma20.status === "unavailable") {
    return unavailable(25, points.length);
  }
  const close = points.at(-1)!.close;
  const values = [ma5.value.value, ma10.value.value, ma20.value.value];
  const bullishOrder = close > values[0] && values[0] > values[1] && values[1] > values[2];
  const bearishOrder = close < values[0] && values[0] < values[1] && values[1] < values[2];
  const upCount = [ma5, ma10, ma20].filter((metric) => metric.value.direction === "up").length;
  const downCount = [ma5, ma10, ma20].filter((metric) => metric.value.direction === "down").length;
  const direction = bullishOrder && upCount >= 2 ? "up" : bearishOrder && downCount >= 2 ? "down" : upCount === 3 ? "up" : downCount === 3 ? "down" : "flat";
  const strength = (bullishOrder && upCount === 3) || (bearishOrder && downCount === 3) ? "strong" : direction === "flat" ? "weak" : "moderate";
  return { status: "available", value: { direction, strength, evidence: [`ma_order:${bullishOrder ? "bullish" : bearishOrder ? "bearish" : "mixed"}`, `ma_slope:${upCount}:${downCount}`] } };
}

function deriveMediumTrend(
  points: KLinePoint[],
  ma20: MetricResult<MovingAverageValue>,
  ma60: MetricResult<MovingAverageValue>
): MetricResult<TrendValue> {
  if (ma20.status === "unavailable" || ma60.status === "unavailable") return unavailable(70, points.length);
  const close = points.at(-1)!.close;
  const bullish = close > ma20.value.value && ma20.value.value > ma60.value.value;
  const bearish = close < ma20.value.value && ma20.value.value < ma60.value.value;
  const direction = bullish && ma20.value.direction !== "down" ? "up" : bearish && ma20.value.direction !== "up" ? "down" : "flat";
  const aligned = direction !== "flat" && ma20.value.direction === direction && ma60.value.direction === direction;
  return { status: "available", value: { direction, strength: aligned ? "strong" : direction === "flat" ? "weak" : "moderate", evidence: [`ma20_ma60:${bullish ? "bullish" : bearish ? "bearish" : "mixed"}`] } };
}

function metricValue(metric: MetricResult<MovingAverageValue>): number | null {
  return metric.status === "available" ? metric.value.value : null;
}
