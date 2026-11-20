import cnCalendar from "../../data/cnTradingCalendar.json";
import type { MarketType } from "../../types/domain";

export type TradingSessionSegment = {
  start: string;
  end: string;
  startDayOffset: number;
  endDayOffset: number;
  phase: "continuous" | "auction";
};

export type TradingDayOverride =
  | { status: "closed"; reasonCode: string }
  | {
      status: "open";
      sessions: TradingSessionSegment[];
      reasonCode: "regular" | "early_close" | "special_open";
    };

export type TradingSessionCalendar = {
  version: string;
  market: MarketType;
  timeZone: string;
  coverage: { from: string; to: string };
  regularWeek: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, TradingSessionSegment[]>>;
  dateOverrides: Record<string, TradingDayOverride>;
  source: string;
};

export type TradingDayResolution =
  | { status: "open"; calendarVersion: string; tradingDate: string; timeZone: string; sessions: TradingSessionSegment[] }
  | { status: "closed"; calendarVersion: string; tradingDate: string; timeZone: string; reasonCode: string }
  | { status: "uncovered"; market: MarketType; tradingDate: string }
  | { status: "unsupported"; market: MarketType; symbol: string };

const WEEKDAYS = [1, 2, 3, 4, 5] as const;
const segment = (start: string, end: string, startDayOffset = 0, endDayOffset = 0): TradingSessionSegment => ({
  start,
  end,
  startDayOffset,
  endDayOffset,
  phase: "continuous"
});
const weekdays = (sessions: TradingSessionSegment[]): TradingSessionCalendar["regularWeek"] =>
  Object.fromEntries(WEEKDAYS.map((day) => [day, sessions])) as TradingSessionCalendar["regularWeek"];
const closed = (dates: string[], reasonCode = "exchange_holiday"): Record<string, TradingDayOverride> =>
  Object.fromEntries(dates.map((date) => [date, { status: "closed", reasonCode }]));

const CN_SESSIONS = [segment("09:30", "11:30"), segment("13:00", "15:00")];
const HK_SESSIONS = [segment("09:30", "12:00"), segment("13:00", "16:00")];
const US_SESSIONS = [segment("09:30", "16:00")];

const chinaClosed2026 = cnCalendar.closed;
const hkClosed2026 = [
  "2026-01-01", "2026-02-17", "2026-02-18", "2026-02-19", "2026-04-03", "2026-04-06",
  "2026-04-07", "2026-05-01", "2026-05-25", "2026-06-19", "2026-07-01", "2026-10-01",
  "2026-10-19", "2026-12-25"
];
const usClosed2026 = [
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
  "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25"
];

function calendar(market: MarketType, timeZone: string, sessions: TradingSessionSegment[], dateOverrides: Record<string, TradingDayOverride>, source: string): TradingSessionCalendar {
  return {
    version: `trading-session-calendar-${market.toLowerCase()}-2026-v1`,
    market,
    timeZone,
    coverage: { from: "2026-01-01", to: "2026-12-31" },
    regularWeek: weekdays(sessions),
    dateOverrides,
    source
  };
}

const SH = calendar("SH", "Asia/Shanghai", CN_SESSIONS, closed(chinaClosed2026), "SSE 2026 holiday arrangement");
const SZ = calendar("SZ", "Asia/Shanghai", CN_SESSIONS, closed(chinaClosed2026), "SZSE/SSE 2026 holiday arrangement");
const HK = calendar("HK", "Asia/Hong_Kong", HK_SESSIONS, {
  ...closed(hkClosed2026),
  "2026-02-16": { status: "open", sessions: [segment("09:30", "12:00")], reasonCode: "early_close" },
  "2026-12-24": { status: "open", sessions: [segment("09:30", "12:00")], reasonCode: "early_close" },
  "2026-12-31": { status: "open", sessions: [segment("09:30", "12:00")], reasonCode: "early_close" }
}, "HKEX securities market holiday schedule 2026");
const US = calendar("US", "America/New_York", US_SESSIONS, {
  ...closed(usClosed2026),
  "2026-11-27": { status: "open", sessions: [segment("09:30", "13:00")], reasonCode: "early_close" },
  "2026-12-24": { status: "open", sessions: [segment("09:30", "13:00")], reasonCode: "early_close" }
}, "NYSE holidays and trading hours 2026");

const FUTURES_DAY = [segment("09:00", "10:15"), segment("10:30", "11:30"), segment("13:30", "15:00")];
const futuresNightProfiles: Array<{ pattern: RegExp; sessions: TradingSessionSegment[] }> = [
  { pattern: /^(AU|AG)/i, sessions: [segment("21:00", "02:30", -1, 0), ...FUTURES_DAY] },
  { pattern: /^(CU|AL|ZN|PB|NI|SN|SS)/i, sessions: [segment("21:00", "01:00", -1, 0), ...FUTURES_DAY] },
  { pattern: /^(RB|HC|BU|RU|SP|NR)/i, sessions: [segment("21:00", "23:00", -1, -1), ...FUTURES_DAY] },
  { pattern: /^(IF|IH|IC|IM)/i, sessions: [segment("09:30", "11:30"), segment("13:00", "15:00")] }
];

function futuresCalendar(symbol: string): TradingSessionCalendar | null {
  const profile = futuresNightProfiles.find((item) => item.pattern.test(symbol));
  return profile
    ? calendar("FUTURES", "Asia/Shanghai", profile.sessions, closed(chinaClosed2026), "Chinese futures exchange product session profile 2026")
    : null;
}

function calendarFor(market: MarketType, symbol: string): TradingSessionCalendar | null {
  if (market === "SH") return SH;
  if (market === "SZ") return SZ;
  if (market === "BJ") return SH;
  if (market === "HK") return HK;
  if (market === "US") return US;
  if (market === "ETF") return /^(15|16)/.test(symbol) ? SZ : SH;
  return futuresCalendar(symbol);
}

export const TradingSessionCalendarRegistry = {
  resolve(market: MarketType, symbol: string, tradingDate: string): TradingDayResolution {
    const selected = calendarFor(market, symbol);
    if (!selected) return { status: "unsupported", market, symbol };
    if (tradingDate < selected.coverage.from || tradingDate > selected.coverage.to) {
      return { status: "uncovered", market, tradingDate };
    }
    const override = selected.dateOverrides[tradingDate];
    if (override?.status === "closed") {
      return { status: "closed", calendarVersion: selected.version, tradingDate, timeZone: selected.timeZone, reasonCode: override.reasonCode };
    }
    if (override?.status === "open") {
      return { status: "open", calendarVersion: selected.version, tradingDate, timeZone: selected.timeZone, sessions: override.sessions };
    }
    const weekday = isoWeekday(tradingDate);
    const sessions = selected.regularWeek[weekday];
    return sessions?.length
      ? { status: "open", calendarVersion: selected.version, tradingDate, timeZone: selected.timeZone, sessions }
      : { status: "closed", calendarVersion: selected.version, tradingDate, timeZone: selected.timeZone, reasonCode: "weekend" };
  },

  getCoverage(market: MarketType, symbol = ""): TradingSessionCalendar["coverage"] | undefined {
    return calendarFor(market, symbol)?.coverage;
  },

  getTimeZone(market: MarketType, symbol = ""): string | null {
    return calendarFor(market, symbol)?.timeZone ?? null;
  },

  getRegularClose(market: MarketType, symbol = ""): string | undefined {
    return calendarFor(market, symbol)?.regularWeek[1]?.filter(session => session.phase === "continuous").at(-1)?.end;
  },

  registeredVersions(): string[] {
    return [SH, SZ, HK, US].map((item) => item.version);
  }
} as const;

function isoWeekday(date: string): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  const day = new Date(`${date}T12:00:00.000Z`).getUTCDay();
  return (day === 0 ? 7 : day) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}
