import { describe, expect, it } from "vitest";
import { TradingSessionCalendarRegistry } from "./TradingSessionCalendar";
import { normalizeBarEndTime } from "./barTime";
import { isMarketTrading } from "./tradingHours";

describe("TradingSessionCalendarRegistry", () => {
  it("registers unique versioned calendars", () => {
    const versions = TradingSessionCalendarRegistry.registeredVersions();
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.every((version) => version.includes("2026-v1"))).toBe(true);
  });

  it("resolves regular sessions, lunch breaks and exchange holidays", () => {
    const regular = TradingSessionCalendarRegistry.resolve("SH", "600000", "2026-06-18");
    expect(regular.status).toBe("open");
    if (regular.status === "open") expect(regular.sessions.map((item) => [item.start, item.end])).toEqual([
      ["09:30", "11:30"], ["13:00", "15:00"]
    ]);
    expect(TradingSessionCalendarRegistry.resolve("SH", "600000", "2026-06-19").status).toBe("closed");
    expect(TradingSessionCalendarRegistry.resolve("BJ", "920288", "2026-06-18").status).toBe("open");
  });

  it("uses IANA timezone DST and cross-day futures sessions", () => {
    expect(isMarketTrading("US", new Date("2026-01-05T15:00:00.000Z"), "AAPL")).toBe(true);
    expect(isMarketTrading("US", new Date("2026-06-01T14:00:00.000Z"), "AAPL")).toBe(true);
    expect(isMarketTrading("FUTURES", new Date("2026-06-01T17:00:00.000Z"), "AU0")).toBe(true);
  });

  it("resolves HK and US early closes", () => {
    const hk = TradingSessionCalendarRegistry.resolve("HK", "00700", "2026-02-16");
    const us = TradingSessionCalendarRegistry.resolve("US", "AAPL", "2026-11-27");
    expect(hk.status === "open" ? hk.sessions.at(-1)?.end : null).toBe("12:00");
    expect(us.status === "open" ? us.sessions.at(-1)?.end : null).toBe("13:00");
    expect(normalizeBarEndTime("2026-11-27", "US", "1d", "AAPL")).toBe("2026-11-27T18:00:00.000Z");
  });

  it("uses the ETF venue and rejects unavailable coverage or futures products", () => {
    expect(TradingSessionCalendarRegistry.resolve("ETF", "159915", "2026-06-18").status).toBe("open");
    expect(TradingSessionCalendarRegistry.resolve("SH", "600000", "2027-01-04").status).toBe("uncovered");
    expect(TradingSessionCalendarRegistry.resolve("FUTURES", "UNKNOWN", "2026-06-18").status).toBe("unsupported");
  });
});
