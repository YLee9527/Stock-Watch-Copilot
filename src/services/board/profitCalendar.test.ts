import { describe, expect, it } from "vitest";
import type { KLineSeries, NormalizedQuote, StockCard, StockTrade } from "../../types/domain";
import { buildCalendar, buildCalendarYear, calendarStocks, indexCalendarCharts, monthDays } from "./profitCalendar";

const card = (id: string, market: StockCard["market"] = "SH", symbol = "600519"): StockCard => ({
  id, market, symbol, name: symbol, laneId: "lane", sortOrder: 0, plannedBuyPrice: null, plannedSellPrice: null,
  createdAt: "", updatedAt: ""
});
const now = new Date("2026-11-19T07:30:00Z");
function bars(stock: StockCard, rows: [string, number][], chartProviderId: KLineSeries["chartProviderId"] = "sina"): KLineSeries {
  return {
    market: stock.market, symbol: stock.symbol, kind: "kline", interval: "1d", chartProviderId,
    providerSymbol: stock.symbol, updatedAt: now.toISOString(),
    points: rows.map(([time, close]) => ({ time, close, open: close, high: close, low: close, volume: 1 }))
  };
}
function trade(id: string, side: StockTrade["side"], day: string, quantity: number, amount: number): StockTrade {
  return {
    id: day + side, stockCardId: id, side, quantity: String(quantity), amount: String(amount),
    executedAt: day, unitPrice: String(amount / quantity), realizedProfit: null, note: "", createdAt: "", updatedAt: ""
  };
}

describe("P&L calendar", () => {
  it("summarizes 12 months by stock and currency, carrying positions across month boundaries", () => {
    const a = card("a"), h = card("h", "HK", "00700");
    const stocks = calendarStocks([a, h]);
    const charts = indexCalendarCharts(stocks, new Map([[stocks[0].key, bars(a, [
      ["2026-10-30T07:00:00Z", 10], ["2026-11-02T07:00:00Z", 12]
    ])]]), now.getTime());
    const months = buildCalendarYear("2026", stocks, charts, new Map(), new Map([
      ["a", [trade("a", "buy", "2026-10-30T01:30:00Z", 10, 90), trade("a", "sell", "2026-11-02T05:00:00Z", 10, 120)]],
      ["h", [trade("h", "buy", "2026-11-02T01:30:00Z", 1, 50)]]
    ]), now);
    expect(months).toHaveLength(12);
    expect(months[9]).toMatchObject({ month: "2026-10", totals: [{ currency: "CNY", cents: 1000n }] });
    expect(months[10]).toMatchObject({
      month: "2026-11", totals: [{ currency: "CNY", cents: 2000n }, { currency: "HKD", cents: null }],
      rows: [
        { stock: { key: stocks[0].key }, profit: { currency: "CNY", cents: 2000n } },
        { stock: { key: stocks[1].key }, profit: { currency: "HKD", cents: null } }
      ]
    });
    expect(months[11]).toMatchObject({ month: "2026-12", rows: [], totals: [] });
  });

  it("groups duplicate cards and accounts for cash flows and positions before the displayed month", () => {
    const a = card("a"), b = card("b");
    const watched = card("watch-only", "SZ", "000001");
    const stocks = calendarStocks([a, b, watched]);
    const charts = indexCalendarCharts(stocks, new Map([[stocks[0].key, bars(a, [
      ["2026-11-16T07:00:00Z", 10], ["2026-11-17T07:00:00Z", 12],
      ["2026-11-18T07:00:00Z", 11], ["2026-11-19T07:00:00Z", 11]
    ])], [stocks[1].key, bars(watched, [["2026-11-17T07:00:00Z", 15]])]]), now.getTime());
    const days = buildCalendar("2026-11", stocks, charts, new Map(), new Map([
      ["a", [trade("a", "buy", "2026-10-30T04:00:00Z", 100, 900), trade("a", "sell", "2026-11-18T05:00:00Z", 100, 1120)]],
      ["b", [trade("b", "buy", "2026-11-17T05:00:00Z", 20, 230)]]
    ]), now);
    expect(days[16].rows).toHaveLength(1);
    expect(days[16].rows[0].change).toBeCloseTo(20);
    expect(days[16].rows[0].profit.cents).toBe(21000n);
    expect(days.slice(15, 19).map(day => day.totals[0]?.cents)).toEqual([null, 21000n, -10000n, 0n]);
    expect(days[14]).toMatchObject({ closed: true, rows: [] });
    expect(days[19].rows).toHaveLength(0);
  });

  it("keeps currencies separate and leaves an incomplete or simulated valuation unavailable", () => {
    const a = card("a"), h = card("h", "HK", "00700"), u = card("u", "US", "AAPL");
    const stocks = calendarStocks([a, h, u]);
    const charts = indexCalendarCharts(stocks, new Map([
      [stocks[0].key, bars(a, [["2026-11-17T07:00:00Z", 12]], "mock")],
      [stocks[1].key, bars(h, [["2026-11-17T08:00:00Z", 50]])]
    ]), now.getTime());
    const [day] = buildCalendar("2026-11", stocks, charts, new Map(), new Map([
      ["a", [trade("a", "buy", "2026-11-17T00:15:00Z", 1, 10)]],
      ["h", [trade("h", "buy", "2026-11-16T16:30:00Z", 1, 50.1)]],
      ["u", null]
    ]), now).filter(day => day.date === "2026-11-17");
    expect(day.totals).toEqual([{ currency: "CNY", cents: null }, { currency: "HKD", cents: -10n }, { currency: "USD", cents: null }]);
  });

  it("uses a same-session quote for today's move and computes a closed round trip without a close", () => {
    const a = card("a"), b = card("b", "SZ", "000001");
    const stocks = calendarStocks([a, b]);
    const quote: NormalizedQuote = {
      market: a.market, symbol: a.symbol, name: a.name, providerSymbol: "sh600519",
      status: "ok", quoteProviderId: "sina", tradingDate: "2026-11-19", updatedAt: now.toISOString(),
      price: 11, previousClose: 10, open: 10, high: 11, low: 10, changeAmount: 1, changePercent: 10,
      volume: null, turnoverAmount: null
    };
    const days = buildCalendar("2026-11", stocks, new Map(), new Map([[stocks[0].key, quote]]), new Map([
      ["a", [trade("a", "buy", "2026-11-19T01:35:00Z", 10, 110)]],
      ["b", [trade("b", "buy", "2026-11-19T01:35:00Z", 10, 100), trade("b", "sell", "2026-11-19T02:35:00Z", 10, 110)]]
    ]), now);
    expect(days[18].rows[0].change).toBeCloseTo(10);
    expect(days[18].rows.map(row => row.profit.cents)).toEqual([0n, 1000n]);
    expect(days[18].totals[0].cents).toBe(1000n);
    expect(days[17].rows).toHaveLength(0);
    expect(monthDays("2028-02")).toHaveLength(29);
  });
});
