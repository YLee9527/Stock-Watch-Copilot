import { describe, expect, it } from "vitest";
import type { KLineSeries } from "../../types/domain";
import { normalizeBarEndTime } from "../market/barTime";
import { CompletedBarResolver } from "./CompletedBarResolver";

describe("bar-end contract", () => {
  it("normalizes provider market-local labels to UTC bar-end instants", () => {
    expect(normalizeBarEndTime("2026-06-02 10:00:00", "SH", "5m", "600000")).toBe("2026-06-02T02:00:00.000Z");
    expect(normalizeBarEndTime("2026-06-02", "SH", "1d", "600000")).toBe("2026-06-02T07:00:00.000Z");
  });

  it("pauses evaluation when the calendar does not cover the bar date", () => {
    const series: KLineSeries = {
      kind: "kline", market: "SH", symbol: "600000", providerSymbol: "sh600000", chartProviderId: "sina", interval: "1d", updatedAt: "",
      points: [point("2027-01-04T07:00:00.000Z")]
    };
    const result = new CompletedBarResolver().resolveWithStatus(series, new Date("2027-01-04T07:03:00.000Z"));
    expect(result.status).toBe("calendar_unavailable");
    expect(result.points).toEqual([]);
  });

  it("returns only confirmed, valid market boundaries", () => {
    const series: KLineSeries = {
      kind: "kline", market: "SH", symbol: "600000", providerSymbol: "sh600000", chartProviderId: "sina", interval: "5m", updatedAt: "",
      points: [
        point("2026-06-02T01:35:00.000Z"),
        point("2026-06-02T01:36:00.000Z"),
        point("2026-06-02T01:40:00.000Z")
      ]
    };
    const result = new CompletedBarResolver().resolve(series, new Date("2026-06-02T01:40:20.000Z"));
    expect(result.map((item) => item.time)).toEqual(["2026-06-02T01:35:00.000Z"]);
  });
});

function point(time: string) { return { time, open: 10, high: 11, low: 9, close: 10.5, volume: 100 }; }
