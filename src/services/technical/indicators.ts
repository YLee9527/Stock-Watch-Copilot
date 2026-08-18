import type {
  AtrValue,
  KLinePoint,
  MacdValue,
  MetricResult,
  MovingAverageValue,
  RsiValue,
  TechnicalDirection,
  VolumeValue
} from "../../types/domain";
import type { TechnicalRuleSet } from "./TechnicalAnalysisConfig";

export function unavailable<T>(requiredPoints: number, actualPoints: number, reason: "insufficient_data" | "invalid_data" = "insufficient_data"): MetricResult<T> {
  return { status: "unavailable", reason, requiredPoints, actualPoints };
}

export function calculateMovingAverage(
  closes: number[],
  period: 5 | 10 | 20 | 60,
  atr: number | null,
  rules: TechnicalRuleSet
): MetricResult<MovingAverageValue> {
  const lookback = rules.movingAverage.slopeLookbackBars[period];
  const required = period + lookback;
  if (closes.length < required) return unavailable(required, closes.length);
  const current = mean(closes.slice(-period));
  const baseEnd = closes.length - lookback;
  const base = mean(closes.slice(baseEnd - period, baseEnd));
  if (!Number.isFinite(current) || !Number.isFinite(base) || base <= 0) {
    return unavailable(required, closes.length, "invalid_data");
  }
  const deltaPerBar = (current - base) / lookback;
  const percentPerBar = ((current / base) - 1) * 100 / lookback;
  const atrPerBar = atr !== null && atr > 0 ? deltaPerBar / atr : null;
  const direction = slopeDirection(percentPerBar, atrPerBar, rules);
  return {
    status: "available",
    value: { period, value: current, baseValue: base, slopeLookbackBars: lookback, percentPerBar, atrPerBar, direction }
  };
}

export function calculateMacd(closes: number[]): MetricResult<MacdValue> {
  const required = 35;
  if (closes.length < required) return unavailable(required, closes.length);
  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);
  const dif = closes.map((_, index) => ema12[index] - ema26[index]);
  const dea = emaSeries(dif, 9);
  const hist = dif.map((value, index) => (value - dea[index]) * 2);
  const last = hist.length - 1;
  const previousDelta = dif[last - 1] - dea[last - 1];
  const currentDelta = dif[last] - dea[last];
  const cross = previousDelta <= 0 && currentDelta > 0 ? "golden" : previousDelta >= 0 && currentDelta < 0 ? "death" : "none";
  return {
    status: "available",
    value: { dif: dif[last], dea: dea[last], histogram: hist[last], previousHistogram: hist[last - 1], cross }
  };
}

export function calculateRsi(closes: number[], period = 14): MetricResult<RsiValue> {
  const required = period + 1;
  if (closes.length < required) return unavailable(required, closes.length);
  let gains = 0;
  let losses = 0;
  for (let index = 1; index <= period; index += 1) {
    const delta = closes[index] - closes[index - 1];
    gains += Math.max(delta, 0);
    losses += Math.max(-delta, 0);
  }
  let averageGain = gains / period;
  let averageLoss = losses / period;
  for (let index = period + 1; index < closes.length; index += 1) {
    const delta = closes[index] - closes[index - 1];
    averageGain = (averageGain * (period - 1) + Math.max(delta, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-delta, 0)) / period;
  }
  const value = averageGain === 0 && averageLoss === 0 ? 50 : averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  const zone = value < 30 ? "oversold" : value < 45 ? "weak" : value <= 55 ? "neutral" : value <= 70 ? "strong" : "overbought";
  return { status: "available", value: { value, zone } };
}

export function calculateAtr(points: KLinePoint[], period = 14): MetricResult<AtrValue> {
  const required = period + 1;
  if (points.length < required) return unavailable(required, points.length);
  const ranges = trueRanges(points);
  let atr = mean(ranges.slice(0, period));
  const series = [atr];
  for (let index = period; index < ranges.length; index += 1) {
    atr = (atr * (period - 1) + ranges[index]) / period;
    series.push(atr);
  }
  const currentClose = points.at(-1)!.close;
  const percent = atr / currentClose * 100;
  const sample = series.slice(-60);
  const percentile = sample.length >= 20 ? percentileRank(sample, atr) : null;
  const volatility = percentile !== null
    ? percentile >= 0.7 ? "high" : percentile <= 0.3 ? "low" : "medium"
    : percent >= 3 ? "high" : percent <= 1 ? "low" : "medium";
  return { status: "available", value: { value: atr, percent, percentile, volatility } };
}

export function calculateVolume(points: KLinePoint[]): MetricResult<VolumeValue> {
  const required = 20;
  const recent = points.slice(-required);
  const volumes = recent.map((point) => point.volume).filter((value): value is number => value !== null);
  const current = points.at(-1)?.volume ?? null;
  if (recent.length < required || volumes.length < required || current === null) return unavailable(required, volumes.length);
  const average20 = mean(volumes);
  if (average20 <= 0) return unavailable(required, volumes.length, "invalid_data");
  const ratio = current / average20;
  const state = ratio >= 1.5 ? "expanding" : ratio <= 0.7 ? "contracting" : "normal";
  const previousClose = points.at(-2)?.close ?? points.at(-1)!.open;
  const change = points.at(-1)!.close - previousClose;
  const priceDirection: TechnicalDirection = change > 0 ? "up" : change < 0 ? "down" : "flat";
  const relation = state === "expanding" && priceDirection === "up" ? "price_up_volume_up"
    : state === "expanding" && priceDirection === "down" ? "price_down_volume_up"
      : state === "contracting" && priceDirection === "up" ? "price_up_volume_down"
        : state === "contracting" && priceDirection === "down" ? "price_down_volume_down"
          : "neutral";
  return { status: "available", value: { current, average20, ratio, state, priceDirection, relation } };
}

function trueRanges(points: KLinePoint[]): number[] {
  return points.map((point, index) => index === 0
    ? point.high - point.low
    : Math.max(point.high - point.low, Math.abs(point.high - points[index - 1].close), Math.abs(point.low - points[index - 1].close)));
}

function emaSeries(values: number[], period: number): number[] {
  const alpha = 2 / (period + 1);
  const result = [values[0]];
  for (let index = 1; index < values.length; index += 1) result.push(values[index] * alpha + result[index - 1] * (1 - alpha));
  return result;
}

function slopeDirection(percentPerBar: number, atrPerBar: number | null, rules: TechnicalRuleSet): TechnicalDirection {
  const value = atrPerBar ?? percentPerBar;
  const threshold = atrPerBar === null ? rules.movingAverage.fallbackFlatPercentPerBar : rules.movingAverage.flatAtrPerBar;
  return value >= threshold ? "up" : value <= -threshold ? "down" : "flat";
}

function percentileRank(values: number[], value: number): number {
  return values.filter((item) => item <= value).length / values.length;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
