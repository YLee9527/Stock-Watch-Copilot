import { describe, expect, it } from "vitest";
import { createDefaultAppState } from "../../data/defaultState";
import { isAnyMarketTrading, isMarketTrading } from "./tradingHours";

describe("trading hours", () => {
  it("detects A-share regular trading sessions", () => {
    expect(isMarketTrading("SH", new Date("2026-06-02T02:00:00.000Z"))).toBe(true);
    expect(isMarketTrading("SZ", new Date("2026-06-02T04:00:00.000Z"))).toBe(false);
    expect(isMarketTrading("ETF", new Date("2026-06-02T06:00:00.000Z"))).toBe(true);
  });

  it("detects HK and US sessions in their market time zones", () => {
    expect(isMarketTrading("HK", new Date("2026-06-02T02:00:00.000Z"))).toBe(true);
    expect(isMarketTrading("US", new Date("2026-06-02T14:00:00.000Z"))).toBe(true);
  });

  it("treats weekends as non-trading time", () => {
    expect(isAnyMarketTrading(["SH", "HK", "US"], new Date("2026-06-06T02:00:00.000Z"))).toBe(false);
  });

  it("sets the default auto refresh state from current trading hours", () => {
    expect(createDefaultAppState(new Date("2026-06-02T02:00:00.000Z")).settings.autoRefreshEnabled).toBe(true);
    expect(createDefaultAppState(new Date("2026-06-06T02:00:00.000Z")).settings.autoRefreshEnabled).toBe(false);
  });
});
