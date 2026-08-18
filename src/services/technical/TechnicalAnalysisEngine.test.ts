import { describe, expect, it } from "vitest";
import { TechnicalAnalysisEngine, normalizePoints } from "./TechnicalAnalysisEngine";
import { DEFAULT_TECHNICAL_RULE_SET, type TechnicalRuleSet } from "./TechnicalAnalysisConfig";
import { calculateAtr, calculateMovingAverage } from "./indicators";
import { makeSeries } from "./technicalTestFixtures";

describe("moving average slope", () => {
  for (const period of [5, 10, 20, 60] as const) {
    it(`calculates MA${period} slope from two moving averages`, () => {
      const lookback = DEFAULT_TECHNICAL_RULE_SET.movingAverage.slopeLookbackBars[period];
      const closes = Array.from({ length: period + lookback + 5 }, (_, index) => 80 + index * 0.7 + (index % 3) * 0.2);
      const result = calculateMovingAverage(closes, period, 2, DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet);
      expect(result.status).toBe("available");
      if (result.status === "unavailable") return;
      const current = mean(closes.slice(-period));
      const baseEnd = closes.length - lookback;
      const base = mean(closes.slice(baseEnd - period, baseEnd));
      expect(result.value.value).toBeCloseTo(current, 12);
      expect(result.value.baseValue).toBeCloseTo(base, 12);
      expect(result.value.percentPerBar).toBeCloseTo(((current / base) - 1) * 100 / lookback, 12);
      expect(result.value.atrPerBar).toBeCloseTo((current - base) / lookback / 2, 12);
    });

    it(`requires exactly period plus lookback points for MA${period} slope`, () => {
      const lookback = DEFAULT_TECHNICAL_RULE_SET.movingAverage.slopeLookbackBars[period];
      const short = calculateMovingAverage(Array.from({ length: period + lookback - 1 }, (_, index) => 10 + index), period, null, DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet);
      const enough = calculateMovingAverage(Array.from({ length: period + lookback }, (_, index) => 10 + index), period, null, DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet);
      expect(short).toMatchObject({ status: "unavailable", requiredPoints: period + lookback });
      expect(enough.status).toBe("available");
    });
  }

  it("reports zero, negative and fallback slopes deterministically", () => {
    const flat = calculateMovingAverage(Array(12).fill(10), 5, null, DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet);
    const falling = calculateMovingAverage(Array.from({ length: 12 }, (_, index) => 20 - index), 5, null, DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet);
    expect(flat.status === "available" && flat.value.percentPerBar).toBe(0);
    expect(flat.status === "available" && flat.value.direction).toBe("flat");
    expect(falling.status === "available" && falling.value.percentPerBar).toBeLessThan(0);
    expect(falling.status === "available" && falling.value.direction).toBe("down");
  });

  it("does not substitute the first and last close for nonlinear MA slope", () => {
    const closes = [10, 50, 12, 45, 14, 40, 16, 35, 18, 30, 20, 25];
    const result = calculateMovingAverage(closes, 5, null, DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet);
    expect(result.status).toBe("available");
    if (result.status === "unavailable") return;
    const closeSlope = ((closes.at(-1)! / closes.at(-4)!) - 1) * 100 / 3;
    expect(result.value.percentPerBar).not.toBeCloseTo(closeSlope, 6);
  });
});

describe("TechnicalAnalysisEngine", () => {
  it("uses every normalized point and has no 240-point assumption", () => {
    const series = makeSeries(300);
    const result = new TechnicalAnalysisEngine().analyze(series);
    expect(result.pointCount).toBe(300);
    expect(result.firstPointTime).toBe(series.points[0].time);
    expect(result.lastPointTime).toBe(series.points[299].time);
    expect(result.movingAverages.ma60.status).toBe("available");
  });

  it("source fingerprint only changes with canonical chart data", () => {
    const series = makeSeries(80);
    const first = new TechnicalAnalysisEngine().analyze(series);
    const updatedOnly = new TechnicalAnalysisEngine().analyze({ ...series, updatedAt: "2099-01-01T00:00:00Z" });
    const changedRules = new TechnicalAnalysisEngine({ ...DEFAULT_TECHNICAL_RULE_SET, version: "technical-rules-v2" } as TechnicalRuleSet).analyze(series);
    const changedPoint = new TechnicalAnalysisEngine().analyze({ ...series, points: series.points.map((point, index) => index === 10 ? { ...point, close: point.close + 0.01, high: point.high + 0.01 } : point) });
    expect(updatedOnly.sourceFingerprint).toBe(first.sourceFingerprint);
    expect(changedRules.sourceFingerprint).toBe(first.sourceFingerprint);
    expect(changedPoint.sourceFingerprint).not.toBe(first.sourceFingerprint);
  });

  it("sorts, deduplicates and rejects invalid OHLC without inventing values", () => {
    const points = makeSeries(4).points;
    const duplicate = { ...points[1], close: points[1].close + 0.1, high: points[1].high + 0.1 };
    const invalid = { ...points[2], time: "2099-01-01", high: 1, low: 2 };
    const normalized = normalizePoints([points[3], points[1], points[0], duplicate, invalid]);
    expect(normalized.points).toHaveLength(3);
    expect(normalized.points[1].close).toBe(duplicate.close);
    expect(normalized.warnings).toContain("duplicate_time_removed");
    expect(normalized.warnings.some((warning) => warning.startsWith("invalid_ohlc"))).toBe(true);
  });

  it("calculates Wilder ATR only when enough data exists", () => {
    expect(calculateAtr(makeSeries(14).points).status).toBe("unavailable");
    const atr = calculateAtr(makeSeries(15).points);
    expect(atr.status).toBe("available");
    expect(atr.status === "available" && atr.value.value).toBeGreaterThan(0);
  });
});

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
