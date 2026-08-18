import { describe, expect, it } from "vitest";
import { buildChartTooltipRows, resolveChartPriceRange } from "./TechnicalKLineChart";

describe("K-line chart tooltip", () => {
  it("uses one localized property per row and chart-aligned value colors", () => {
    const rows = buildChartTooltipRows(
      { time: "2026-08-18T07:00:00.000Z", open: 10, high: 11, low: 9, close: 10.5, volume: 1200 },
      { time: "2026-08-18T07:00:00.000Z", ma5: 10.1, ma10: 10, ma20: 9.9, ma60: 9.5, macdDif: 0.2, macdDea: 0.1, macdHistogram: -0.05, rsi14: 61, volumeAverage20: 1000, volumeRatio: 1.2 },
      "zh-CN",
      "1d"
    );

    expect(rows).toHaveLength(14);
    expect(rows.map((row) => row.label)).toContain("开盘（O）");
    expect(rows.map((row) => row.label)).toContain("成交量（V）");
    expect(rows.map((row) => row.label)).toContain("5日均线（MA5）");
    expect(rows.map((row) => row.label)).toContain("60日均线（MA60）");
    expect(rows.find((row) => row.key === "open")?.color).toBe("up");
    expect(rows.find((row) => row.key === "ma5")?.color).toBe("ma5");
    expect(rows.find((row) => row.key === "macd")?.color).toBe("macd-down");
    expect(rows.find((row) => row.key === "rsi")?.color).toBe("rsi");
  });

  it("uses period wording for minute charts", () => {
    const rows = buildChartTooltipRows(
      { time: "2026-08-18T07:00:00.000Z", open: 10, high: 11, low: 9, close: 10.5, volume: 1200 },
      { time: "2026-08-18T07:00:00.000Z", ma5: 10.1, ma10: null, ma20: null, ma60: null, macdDif: null, macdDea: null, macdHistogram: null, rsi14: null, volumeAverage20: null, volumeRatio: null },
      "zh-CN",
      "15m"
    );
    expect(rows.map((row) => row.label)).toContain("MA5（5周期）");
    expect(rows.some((row) => row.value === "--")).toBe(false);
  });

  it("keeps far plan prices out of the default scale", () => {
    const points = [
      { time: "2026-08-18T07:00:00.000Z", open: 10, high: 11, low: 9, close: 10.5, volume: 1 }
    ];
    expect(resolveChartPriceRange(points, [], [30], false)).toEqual({ min: 9, max: 11, farPrices: [30] });
    expect(resolveChartPriceRange(points, [], [30], true)).toEqual({ min: 9, max: 30, farPrices: [] });
  });
});
