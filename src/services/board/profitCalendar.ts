import type { KLineSeries, NormalizedQuote, StockCard, StockTrade } from "../../types/domain";
import { getLocalDate } from "../market/barTime";
import { cardIntradaySession } from "../market/cardIntradaySession";
import { identityKey } from "../market/MarketDataService";
import { TradingSessionCalendarRegistry } from "../market/TradingSessionCalendar";
import { profitCents, type ProfitTotal } from "./portfolioProfit";

// A calendar year plus the prior close, including markets with more than 240 sessions.
export const calendarBarLimit = 270;

export type CalendarStock = {
  key: string;
  card: StockCard;
  cardIds: string[];
  zone: string;
  currency: ProfitTotal["currency"];
};

export function calendarStocks(cards: StockCard[]): CalendarStock[] {
  const stocks = new Map<string, CalendarStock>();
  for (const card of cards) {
    const key = identityKey(card);
    const group = stocks.get(key);
    if (group) {
      group.cardIds.push(card.id);
    } else {
      stocks.set(key, {
        key, card, cardIds: [card.id],
        zone: TradingSessionCalendarRegistry.getTimeZone(card.market, card.symbol) ?? "UTC",
        currency: card.market === "HK" ? "HKD" : card.market === "US" ? "USD" : "CNY"
      });
    }
  }
  return [...stocks.values()];
}

export function calendarMonth(date: string, offset = 0): string {
  const cursor = new Date(date.slice(0, 7) + "-01T00:00:00Z");
  cursor.setUTCMonth(cursor.getUTCMonth() + offset);
  return cursor.toISOString().slice(0, 7);
}

export function monthDays(month: string): string[] {
  const lastDay = new Date(calendarMonth(month, 1) + "-01T00:00:00Z");
  lastDay.setUTCDate(0);
  return Array.from({ length: lastDay.getUTCDate() }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
}

export async function loadCalendarInputs<T, R>(
  items: readonly T[], load: (item: T) => Promise<R>, signal: AbortSignal
): Promise<Map<T, R | null>> {
  const results = new Map<T, R | null>();
  const queue = items.values();
  await Promise.all(Array.from({ length: Math.min(items.length, 4) }, async () => {
    while (!signal.aborted) {
      const next = queue.next();
      if (next.done) return;
      try {
        results.set(next.value, await load(next.value));
      } catch {
        results.set(next.value, null);
      }
    }
  }));
  return results;
}

type Price = { close: number; previousClose: number | null; mock: boolean };
type CalendarRow = {
  stock: CalendarStock;
  change: number | null;
  profit: ProfitTotal;
  mock: boolean;
};
export type CalendarDay = {
  date: string;
  rows: CalendarRow[];
  totals: ProfitTotal[];
  closed: boolean;
};

function chartPrices(stock: CalendarStock, series: KLineSeries, cutoff: number) {
  const prices = new Map<string, Price>();
  const closes = new Map<string, number>();
  for (const point of series.points) {
    const time = new Date(point.time);
    if (time.getTime() <= cutoff && point.close > 0 && Number.isFinite(point.close)) {
      closes.set(getLocalDate(time, stock.zone), point.close);
    }
  }
  let previousClose: number | null = null;
  for (const date of [...closes.keys()].sort()) {
    const close = closes.get(date)!;
    prices.set(date, { close, previousClose, mock: series.chartProviderId === "mock" });
    previousClose = close;
  }
  return prices;
}

function marketPrice(stock: CalendarStock, prices: ReadonlyMap<string, Price> | undefined, quote: NormalizedQuote | undefined, now: Date) {
  const session = cardIntradaySession(stock.card, now);
  if (quote?.status === "ok" && quote.tradingDate === session.date && quote.price !== null && quote.price > 0 && Number.isFinite(quote.price)
      && session.phase !== "beforeOpen" && session.phase !== "nonTrading"
      && (!prices?.has(session.date) || session.phase === "trading" || session.phase === "break")) {
    return { session, live: { close: quote.price, previousClose: quote.previousClose, mock: quote.quoteProviderId === "mock" } };
  }
  return { session, live: undefined };
}

export function indexCalendarCharts(stocks: CalendarStock[], charts: ReadonlyMap<string, KLineSeries | null>, cutoff = Date.now()) {
  const index = new Map<string, ReadonlyMap<string, Price>>();
  for (const stock of stocks) {
    const series = charts.get(stock.key);
    if (series) index.set(stock.key, chartPrices(stock, series, cutoff));
  }
  return index;
}

export function earliestCalendarMonth(
  month: string, charts: ReadonlyMap<string, KLineSeries | null>, trades: ReadonlyMap<string, StockTrade[] | null>, stocks: CalendarStock[]
): string {
  let first = month;
  for (const series of charts.values()) {
    if (!series) continue;
    const zone = TradingSessionCalendarRegistry.getTimeZone(series.market, series.symbol) ?? "UTC";
    const oldest = series.points.reduce((time, point) => Math.min(time, Date.parse(point.time)), Infinity);
    if (Number.isFinite(oldest)) {
      const candidate = calendarMonth(getLocalDate(new Date(oldest), zone));
      if (candidate < first) first = candidate;
    }
  }
  // A closed position can still have a calculable same-day round trip without a daily bar.
  for (const stock of stocks) {
    for (const id of stock.cardIds) {
      const timestamps = (trades.get(id) ?? []).map(trade => Date.parse(trade.executedAt)).filter(Number.isFinite);
      const oldest = timestamps.reduce((first, timestamp) => Math.min(first, timestamp), Infinity);
      if (!Number.isFinite(oldest)) continue;
      const candidate = calendarMonth(getLocalDate(new Date(oldest), stock.zone));
      if (candidate < first) first = candidate;
    }
  }
  return first;
}

type CalendarInputs = [
  stocks: CalendarStock[],
  charts: ReadonlyMap<string, ReadonlyMap<string, Price>>,
  quotes: ReadonlyMap<string, NormalizedQuote>,
  trades: ReadonlyMap<string, StockTrade[] | null>,
  now: Date
];

export function buildCalendar(month: string, ...inputs: CalendarInputs): CalendarDay[] {
  return buildCalendarDays(monthDays(month), ...inputs);
}

export type CalendarMonthSummary = {
  month: string;
  totals: ProfitTotal[];
  rows: { stock: CalendarStock; profit: ProfitTotal }[];
  mock: boolean;
};

function addCents<K>(amounts: Map<K, bigint | null>, key: K, cents: bigint | null) {
  const current = amounts.get(key);
  amounts.set(key, cents === null || current === null ? null : (current ?? 0n) + cents);
}

export function buildCalendarYear(year: string, ...inputs: CalendarInputs): CalendarMonthSummary[] {
  const months = Array.from({ length: 12 }, (_, index) => calendarMonth(`${year}-01`, index));
  const dates = months.map(monthDays);
  const days = buildCalendarDays(dates.flat(), ...inputs);
  let offset = 0;
  return months.map((month, index) => {
    const slice = days.slice(offset, offset + dates[index].length);
    offset += slice.length;
    const totals = new Map<ProfitTotal["currency"], bigint | null>();
    const amounts = new Map<CalendarStock, bigint | null>();
    let mock = false;
    for (const day of slice) {
      for (const total of day.totals) addCents(totals, total.currency, total.cents);
      for (const row of day.rows) {
        addCents(amounts, row.stock, row.profit.cents);
        mock ||= row.mock;
      }
    }
    return {
      month, mock,
      totals: [...totals].map(([currency, cents]) => ({ currency, cents })),
      rows: [...amounts].map(([stock, cents]) => ({ stock, profit: { currency: stock.currency, cents } }))
    };
  });
}

function buildCalendarDays(
  dates: string[],
  ...[stocks, charts, quotes, trades, now]: CalendarInputs
): CalendarDay[] {
  const days = dates.map(date => ({
    date, rows: [] as CalendarRow[], totals: new Map<ProfitTotal["currency"], bigint | null>(), closed: stocks.length > 0
  }));
  for (const stock of stocks) {
    const prices = charts.get(stock.key);
    const { session, live } = marketPrice(stock, prices, quotes.get(stock.key), now);
    let ledgerUnavailable = stock.cardIds.some(id => trades.get(id) === null);
    const entries = stock.cardIds.flatMap(id => trades.get(id) ?? []).flatMap(trade => {
      const time = Date.parse(trade.executedAt);
      if (!Number.isFinite(time)) {
        ledgerUnavailable = true;
        return [];
      }
      const sign = trade.side === "buy" ? 1n : -1n;
      // The ledger stores canonical decimals with up to 28 fractional digits.
      // Track shares exactly so selling a fractional position returns to precisely zero.
      const [whole, fraction = ""] = trade.quantity.split(".");
      return [{
        day: getLocalDate(new Date(time), stock.zone),
        quantity: sign * BigInt(whole + fraction.padEnd(28, "0")),
        cash: -Number(sign) * Number(trade.amount)
      }];
    }).sort((a, b) => a.day.localeCompare(b.day));
    let quantity = 0n;
    let index = 0;
    for (const day of days) {
      if (day.date > session.date) continue;
      while (index < entries.length && entries[index].day < day.date) quantity += entries[index++].quantity;
      const opening = quantity;
      const hasTrades = entries[index]?.day === day.date;
      let cash = 0;
      while (entries[index]?.day === day.date) {
        quantity += entries[index].quantity;
        cash += entries[index++].cash;
      }
      const closing = quantity;
      const price = (day.date === session.date ? live : undefined) ?? prices?.get(day.date);
      const closed = !price && !hasTrades
        && TradingSessionCalendarRegistry.resolve(stock.card.market, stock.card.symbol, day.date).status === "closed";
      if (closed) continue;
      day.closed = false;
      const hadExposure = hasTrades || opening !== 0n;
      if (!hadExposure && !ledgerUnavailable) continue;

      const startValue = opening === 0n ? 0 : price && !price.mock && price.previousClose ? Number(opening) / 1e28 * price.previousClose : null;
      const endValue = closing === 0n ? 0 : price && !price.mock ? Number(closing) / 1e28 * price.close : null;
      const value = ledgerUnavailable || startValue === null || endValue === null ? null : endValue - startValue + cash;
      const cents = value !== null && Number.isFinite(value) ? profitCents(value) : null;
      addCents(day.totals, stock.currency, cents);
      if (hadExposure) {
        const change = price && price.previousClose !== null && price.previousClose > 0
          ? (price.close / price.previousClose - 1) * 100 : null;
        day.rows.push({ stock, change, profit: { currency: stock.currency, cents }, mock: price?.mock ?? false });
      }
    }
  }
  return days.map(day => ({
    date: day.date, rows: day.rows, closed: day.closed,
    totals: [...day.totals].map(([currency, cents]) => ({ currency, cents }))
  }));
}
