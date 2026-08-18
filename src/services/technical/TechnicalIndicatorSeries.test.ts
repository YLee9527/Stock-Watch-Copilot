import { describe, expect, it } from "vitest";
import type { KLinePoint } from "../../types/domain";
import { buildTechnicalIndicatorSeries } from "./TechnicalIndicatorSeries";

describe("buildTechnicalIndicatorSeries", () => {
  it("aligns warm-up gaps with their source K-lines", () => {
    const points = makePoints(70);
    const series = buildTechnicalIndicatorSeries(points).points;
    expect(series).toHaveLength(points.length);
    expect(series[3].ma5).toBeNull();
    expect(series[4].ma5).toBe(3);
    expect(series[33].macdDif).toBeNull();
    expect(series[34].macdDif).not.toBeNull();
    expect(series[13].rsi14).toBeNull();
    expect(series[14].rsi14).toBe(100);
    expect(series[18].volumeAverage20).toBeNull();
    expect(series[19].volumeAverage20).toBe(100);
    expect(series[19].time).toBe(points[19].time);
  });

  it("keeps volume-derived metrics unavailable when warm-up volume is missing", () => {
    const points = makePoints(20);
    points[5] = { ...points[5], volume: null };
    expect(buildTechnicalIndicatorSeries(points).points.at(-1)?.volumeRatio).toBeNull();
  });
});

function makePoints(count: number): KLinePoint[] {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    open: index + 1,
    high: index + 1.5,
    low: index + 0.5,
    close: index + 1,
    volume: 100
  }));
}
