import type { CandlePattern, KLinePoint } from "../../types/domain";

export function detectCandlestickPatterns(points: KLinePoint[]): CandlePattern[] {
  const patterns: CandlePattern[] = [];
  const start = Math.max(0, points.length - 3);
  for (let index = start; index < points.length; index += 1) {
    const point = points[index];
    const range = point.high - point.low;
    if (range <= 0) continue;
    const rawBody = Math.abs(point.close - point.open);
    const shapeBody = Math.max(rawBody, range * 0.02);
    const upperShadow = point.high - Math.max(point.open, point.close);
    const lowerShadow = Math.min(point.open, point.close) - point.low;
    if (rawBody / range <= 0.1) patterns.push(pattern(point, "doji", "neutral"));
    if (lowerShadow >= shapeBody * 2 && upperShadow <= shapeBody * 0.5 && Math.min(point.open, point.close) >= point.low + range * 0.5) {
      patterns.push(pattern(point, "hammer", "bullish"));
    }
    if (upperShadow >= shapeBody * 2 && lowerShadow <= shapeBody * 0.5 && Math.max(point.open, point.close) <= point.low + range * 0.5) {
      patterns.push(pattern(point, "shooting_star", "bearish"));
    }
    const previous = points[index - 1];
    if (!previous) continue;
    if (previous.close < previous.open && point.close > point.open && point.open <= previous.close && point.close >= previous.open) {
      patterns.push(pattern(point, "bullish_engulfing", "bullish"));
    }
    if (previous.close > previous.open && point.close < point.open && point.open >= previous.close && point.close <= previous.open) {
      patterns.push(pattern(point, "bearish_engulfing", "bearish"));
    }
  }
  return patterns;
}

function pattern(point: KLinePoint, type: CandlePattern["type"], bias: CandlePattern["bias"]): CandlePattern {
  return { id: `pattern:${type}:${point.time}`, type, bias, time: point.time };
}
