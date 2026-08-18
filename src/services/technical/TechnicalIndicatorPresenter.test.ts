import { describe, expect, it } from "vitest";
import { movingAverageLabel } from "./TechnicalIndicatorPresenter";

describe("movingAverageLabel", () => {
  it("uses day wording only for daily charts", () => {
    expect(movingAverageLabel(5, "1d", "zh-CN")).toBe("5日均线（MA5）");
    for (const interval of ["5m", "15m", "30m", "60m"] as const) {
      expect(movingAverageLabel(5, interval, "zh-CN")).toBe("MA5（5周期）");
    }
  });

  it("uses period wording in English", () => {
    expect(movingAverageLabel(20, "1d", "en-US")).toBe("MA20 (20-period)");
    expect(movingAverageLabel(20, "15m", "en-US")).toBe("MA20 (20-period)");
  });
});
