import { describe, expect, it } from "vitest";
import { createDefaultAppState } from "../../data/defaultState";
import { getAutoRefreshMode, isAnyMarketTrading, isMarketTrading, isQuoteAutoRefreshActive } from "./tradingHours";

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

  it("defaults new installations to smart and preserves legacy switch choices", () => {
    expect(getAutoRefreshMode(createDefaultAppState().settings)).toBe("smart");
    expect(getAutoRefreshMode({ autoRefreshEnabled: true })).toBe("on");
    expect(getAutoRefreshMode({ autoRefreshEnabled: false })).toBe("off");
  });

  it("checks actual watched markets at lunch, session boundaries and holidays", () => {
    const card = { market: "SH", symbol: "600000" } as const;
    const trading = new Date("2026-06-02T01:30:00Z");
    const holiday = new Date("2026-10-01T02:00:00Z");
    expect(isQuoteAutoRefreshActive("smart", [card], trading)).toBe(true);
    expect(isQuoteAutoRefreshActive("smart", [card], new Date("2026-06-02T03:30:00Z"))).toBe(false);
    expect(isQuoteAutoRefreshActive("smart", [card], new Date("2026-06-02T05:00:00Z"))).toBe(true);
    expect(isQuoteAutoRefreshActive("smart", [card], new Date("2026-06-02T07:00:00Z"))).toBe(false);
    expect(isQuoteAutoRefreshActive("smart", [card], holiday)).toBe(false);
    expect(isQuoteAutoRefreshActive("smart", [], trading)).toBe(false);
    expect(isQuoteAutoRefreshActive("smart", [card, { market: "US", symbol: "AAPL" }], new Date("2026-06-02T14:00:00Z"))).toBe(true);
    expect(isQuoteAutoRefreshActive("smart", [{ market: "FUTURES", symbol: "AU2608" }], new Date("2026-06-02T13:30:00Z"))).toBe(true);
    expect(isQuoteAutoRefreshActive("off", [card], trading)).toBe(false);
    expect(isQuoteAutoRefreshActive("on", [card], holiday)).toBe(true);
  });
});
