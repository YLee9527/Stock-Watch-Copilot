import { describe, expect, it } from "vitest";
import type { NormalizedQuote, StockCard, StockPositionSummary } from "../../types/domain";
import { formatProfitTotal, portfolioProfit } from "./portfolioProfit";
const card = (id: string, market = "SZ", symbol = id) => ({ id, market, symbol } as StockCard);
const summary = (id: string, extra: Partial<StockPositionSummary> = {}): StockPositionSummary => ({ stockCardId: id, hasTransactions: true, isClosed: false, positionQuantity: "100", remainingCost: "1000", averageCost: "10", realizedProfit: "50", totalBuyAmount: "1000", totalSellAmount: "0", ...extra });
const quote = (price: number, extra: Partial<NormalizedQuote> = {}) => ({ price, status: "ok", ...extra } as NormalizedQuote);
describe("portfolio cumulative profit", () => {
  it("sums open and closed card totals, including realized profit, exactly once per card", () => {
    const cards = [card("1"), card("2"), card("1")];
    const summaries = new Map([["1", summary("1")], ["2", summary("2", { isClosed: true, realizedProfit: "-25.10" })]]);
    expect(portfolioProfit(cards, summaries, new Map([["SZ:1", quote(11)]]))).toEqual([{ currency: "CNY", cents: 12490n }]);
  });
  it("sums displayed cents without floating-point addition errors", () => {
    const summaries = new Map([["1", summary("1", { isClosed: true, realizedProfit: "0.10" })], ["2", summary("2", { isClosed: true, realizedProfit: "0.20" })]]);
    expect(portfolioProfit([card("1"), card("2")], summaries, new Map())[0].cents).toBe(30n);
  });
  it("marks a currency total unavailable when an open position cannot be valued", () => {
    const summaries = new Map([["1", summary("1")], ["2", summary("2", { isClosed: true })]]);
    expect(portfolioProfit([card("1"), card("2")], summaries, new Map())[0].cents).toBeNull();
    expect(portfolioProfit([card("1")], summaries, new Map([["SZ:1", quote(11, { status: "stale" })]]))[0].cents).toBeNull();
  });
  it("keeps currencies separate and formats signed totals", () => {
    const totals = portfolioProfit([card("1"), card("2", "US")], new Map([["1", summary("1", { isClosed: true })], ["2", summary("2", { isClosed: true, realizedProfit: "-2.01" })]]), new Map());
    expect(totals).toEqual([{ currency: "CNY", cents: 5000n }, { currency: "USD", cents: -201n }]);
    expect(totals.map(total => formatProfitTotal(total, "zh-CN"))).toEqual(["+¥50.00", "-US$2.01"]);
    expect(formatProfitTotal({ currency: "CNY", cents: null }, "zh-CN")).toBe("¥--");
    expect(portfolioProfit([], new Map(), new Map())).toEqual([{ currency: "CNY", cents: 0n }]);
  });
});
