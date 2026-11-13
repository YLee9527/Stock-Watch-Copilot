import { describe, expect, it } from "vitest";
import { parseTencentIntraday } from "./TencentIntradayParser";
import { buildSparkline } from "../sparkline";

const input = { market: "SZ" as const, symbol: "002463" };
function feed(rows: string[], date = "20261113") {
  return JSON.stringify({ code: 0, data: { sz002463: { data: { date, data: rows }, qt: { sz002463: ["", "", "", "", "100"] } } } });
}
describe("normalized intraday data and sparkline", () => {
  it("sorts and deduplicates minutes, rejects invalid points and preserves the trading date", () => {
    const result = parseTencentIntraday(feed(["1000 82 20", "0930 83 10", "1000 81 30", "2561 80 0", "1001 -1 0", "bad"]), input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.tradingDate).toBe("2026-11-13");
    expect(result.data.points.map(p => p.price)).toEqual([83, 81]);
    expect(result.data.points[0].time).toBe("2026-11-13T01:30:00.000Z");
    expect(result.data.previousClose).toBe(100);
  });
  it("rejects malformed, missing, empty or wrong-date data without fabricating a line", () => {
    for (const raw of ["not json", "{}", feed([]), feed(["0930 82 0"], "20260230"), feed(["0930 NaN 0"])]) expect(parseTencentIntraday(raw, input).ok).toBe(false);
    expect(parseTencentIntraday(feed(["0930 82 0"]), { market: "SZ", symbol: "000001" }).ok).toBe(false);
  });
  it("colors against yesterday's close, removes lunch, and leaves future hours blank", () => {
    const result = parseTencentIntraday(feed(["0930 82 10", "1130 83 20", "1300 84 30"]), input);
    if (!result.ok) throw new Error("fixture invalid");
    const chart = buildSparkline(result.data)!;
    expect(chart.direction).toBe("down"); // Rising from the open still trades below yesterday's close.
    expect(chart.lastX).toBeCloseTo(60);
    expect(chart.line).toMatch(/L60\.00,.* L60\.00,/);
    expect(chart.baseline).not.toBeNull();
    expect(chart.line).not.toMatch(/NaN|Infinity/);
    expect(buildSparkline({ ...result.data, previousClose: 80 })?.direction).toBe("up");
  });
  it("handles flat and single-point sessions without invented future prices", () => {
    const result = parseTencentIntraday(feed(["0930 100 0"]), input);
    if (!result.ok) throw new Error("fixture invalid");
    const chart = buildSparkline(result.data)!;
    expect(chart.direction).toBe("flat");
    expect(chart.lastX).toBe(3);
    expect(chart.line).not.toMatch(/NaN|Infinity/);
    expect(buildSparkline({ ...result.data, points: [] })).toBeNull();
  });
  it("converts US minutes using the market timezone, including daylight saving", () => {
    const us = (date: string) => parseTencentIntraday(JSON.stringify({ code: 0, data: { usNVDA: { data: { date, data: ["0930 166 10"] } } } }), { market: "US", symbol: "NVDA" });
    const summer = us("20260701"), winter = us("20261113");
    expect(summer.ok && summer.data.points[0].time).toBe("2026-07-01T13:30:00.000Z");
    expect(winter.ok && winter.data.points[0].time).toBe("2026-11-13T14:30:00.000Z");
  });
});
