import type { KLinePoint, MarketStructureValue, MetricResult, SwingPoint } from "../../types/domain";
import type { TechnicalRuleSet } from "./TechnicalAnalysisConfig";
import { unavailable } from "./indicators";

export function analyzeMarketStructure(points: KLinePoint[], rules: TechnicalRuleSet): MetricResult<MarketStructureValue> {
  const wing = rules.marketStructure.pivotWing;
  const required = wing * 2 + 6;
  if (points.length < required) return unavailable(required, points.length);
  const offset = Math.max(0, points.length - rules.marketStructure.lookbackBars);
  const sample = points.slice(offset);
  const highs: SwingPoint[] = [];
  const lows: SwingPoint[] = [];
  for (let index = wing; index < sample.length - wing; index += 1) {
    const current = sample[index];
    const neighbors = sample.slice(index - wing, index + wing + 1).filter((_, neighborIndex) => neighborIndex !== wing);
    if (neighbors.every((point) => current.high > point.high)) {
      highs.push({ kind: "high", time: current.time, price: current.high, index: offset + index });
    }
    if (neighbors.every((point) => current.low < point.low)) {
      lows.push({ kind: "low", time: current.time, price: current.low, index: offset + index });
    }
  }
  const recentHighs = highs.slice(-2);
  const recentLows = lows.slice(-2);
  if (recentHighs.length < 2 || recentLows.length < 2) return unavailable(required, points.length);
  const higherHigh = recentHighs[1].price > recentHighs[0].price;
  const higherLow = recentLows[1].price > recentLows[0].price;
  const lowerHigh = recentHighs[1].price < recentHighs[0].price;
  const lowerLow = recentLows[1].price < recentLows[0].price;
  const state = higherHigh && higherLow ? "higher_high_higher_low" : lowerHigh && lowerLow ? "lower_high_lower_low" : "mixed";
  return { status: "available", value: { state, recentHighs, recentLows } };
}

export function findSwingPoints(points: KLinePoint[], rules: TechnicalRuleSet): SwingPoint[] {
  const wing = rules.marketStructure.pivotWing;
  const offset = Math.max(0, points.length - rules.marketStructure.lookbackBars);
  const sample = points.slice(offset);
  const result: SwingPoint[] = [];
  for (let index = wing; index < sample.length - wing; index += 1) {
    const current = sample[index];
    const neighbors = sample.slice(index - wing, index + wing + 1).filter((_, neighborIndex) => neighborIndex !== wing);
    if (neighbors.every((point) => current.high > point.high)) result.push({ kind: "high", time: current.time, price: current.high, index: offset + index });
    if (neighbors.every((point) => current.low < point.low)) result.push({ kind: "low", time: current.time, price: current.low, index: offset + index });
  }
  return result;
}
