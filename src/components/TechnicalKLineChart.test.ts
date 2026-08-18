import { describe, expect, it } from "vitest";
import { buildChartTooltipRows } from "./TechnicalKLineChart";

describe("K-line chart tooltip", () => {
  it("uses one localized property per row and chart-aligned value colors", () => {
    const rows = buildChartTooltipRows(
      { time: "2026-08-18T07:00:00.000Z", open: 10, high: 11, low: 9, close: 10.5, volume: 1200 },
      { time: "2026-08-18T07:00:00.000Z", ma5: 10.1, ma10: 10, ma20: 9.9, ma60: 9.5, macdDif: 0.2, macdDea: 0.1, macdHistogram: -0.05, rsi14: 61, volumeAverage20: 1000, volumeRatio: 1.2 },
      "zh-CN"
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
});
