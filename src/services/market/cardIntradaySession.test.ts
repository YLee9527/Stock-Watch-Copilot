import { expect, it } from "vitest";
import { cardIntradaySession } from "./cardIntradaySession";
const stock = { market: "SZ" as const, symbol: "000960" };
it("distinguishes pre-open, trading, lunch break, close, weekends and exchange holidays", () => {
  for (const [time, phase] of [["2026-11-13T01:00Z", "beforeOpen"], ["2026-11-13T01:30Z", "trading"], ["2026-11-13T04:00Z", "break"], ["2026-11-13T05:00Z", "trading"], ["2026-11-13T07:00Z", "afterClose"], ["2026-11-14T03:00Z", "nonTrading"], ["2026-10-01T03:00Z", "nonTrading"]]) {
    expect(cardIntradaySession(stock, new Date(time)).phase).toBe(phase);
  }
});
it("uses the stock market's local date and keeps uncovered calendars explicit", () => {
  expect(cardIntradaySession({ market: "US", symbol: "NVDA" }, new Date("2026-11-14T01:00Z"))).toMatchObject({ date: "2026-11-13", phase: "afterClose" });
  expect(cardIntradaySession(stock, new Date("2040-11-13T03:00Z")).phase).toBe("unknown");
});
