import type { MarketType } from "../../types/domain";

export type TradingSession = {
  start: string;
  end: string;
};

export type MarketTradingHours = {
  timeZone: string;
  sessions: TradingSession[];
};

const tradingHoursByMarket: Record<MarketType, MarketTradingHours> = {
  SH: {
    timeZone: "Asia/Shanghai",
    sessions: [
      { start: "09:30", end: "11:30" },
      { start: "13:00", end: "15:00" }
    ]
  },
  SZ: {
    timeZone: "Asia/Shanghai",
    sessions: [
      { start: "09:30", end: "11:30" },
      { start: "13:00", end: "15:00" }
    ]
  },
  ETF: {
    timeZone: "Asia/Shanghai",
    sessions: [
      { start: "09:30", end: "11:30" },
      { start: "13:00", end: "15:00" }
    ]
  },
  HK: {
    timeZone: "Asia/Hong_Kong",
    sessions: [
      { start: "09:30", end: "12:00" },
      { start: "13:00", end: "16:00" }
    ]
  },
  US: {
    timeZone: "America/New_York",
    sessions: [{ start: "09:30", end: "16:00" }]
  },
  FUTURES: {
    timeZone: "Asia/Shanghai",
    sessions: [
      { start: "09:00", end: "10:15" },
      { start: "10:30", end: "11:30" },
      { start: "13:30", end: "15:00" },
      { start: "21:00", end: "23:59" }
    ]
  }
};

export function getMarketTradingHours(market: MarketType): MarketTradingHours {
  return tradingHoursByMarket[market];
}

export function getMarketTimeZone(market: MarketType): string {
  return tradingHoursByMarket[market].timeZone;
}

export function isAnyMarketTrading(markets: MarketType[], date = new Date()): boolean {
  return [...new Set(markets)].some((market) => isMarketTrading(market, date));
}

export function isMarketTrading(market: MarketType, date = new Date()): boolean {
  const hours = tradingHoursByMarket[market];
  const localTime = getLocalMarketTime(date, hours.timeZone);

  if (localTime.weekday > 5) {
    return false;
  }

  return hours.sessions.some((session) => isTimeInSession(localTime.minutes, session));
}

function getLocalMarketTime(date: Date, timeZone: string): { weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);

  const weekday = weekdayToNumber(getPart(parts, "weekday"));
  const hour = Number(getPart(parts, "hour"));
  const minute = Number(getPart(parts, "minute"));

  return {
    weekday,
    minutes: hour * 60 + minute
  };
}

function getPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((part) => part.type === type)?.value ?? "";
}

function weekdayToNumber(weekday: string): number {
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(weekday) + 1;
}

function isTimeInSession(minutes: number, session: TradingSession): boolean {
  return minutes >= toMinutes(session.start) && minutes < toMinutes(session.end);
}

function toMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
