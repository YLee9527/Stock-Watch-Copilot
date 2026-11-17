import { describe, expect, it } from "vitest";
import { evaluateWeixinPrices, type NotificationContext, type WeixinNotificationSettings } from "./WeixinNotifications";
import type { StockCard, NormalizedQuote } from "../../types/domain";
const time = new Date("2026-11-17T06:00:00Z");
const card: StockCard = { id: "c", laneId: "lane", market: "SZ", symbol: "002463", name: "测试股", plannedBuyPrice: 100, plannedSellPrice: 110, sortOrder: 0, createdAt: time.toISOString(), updatedAt: time.toISOString() };
const settings: WeixinNotificationSettings = { enabled: true, allowPlanPrices: true, nearBuy: true, nearSell: true, buyReached: false, sellReached: false, technical: false, threshold: 0.01, cooldownMinutes: 30, scope: "all", laneId: null, stockIds: [], includeChange: true, includeDistance: true, includeTime: true, includeSource: true, startTime: "00:00", endTime: "23:59", dailyLimit: 30, eventTtlSeconds: 120, defaultTaskSuccess: false, defaultTaskFailure: false, defaultTaskContent: "summary" };
const context = (patch: Partial<WeixinNotificationSettings> = {}): NotificationContext => ({ settings: { ...settings, ...patch }, revision: 0, stateRevision: 0, states: [] });
function quote(price: number, patch: Partial<NormalizedQuote> = {}): Map<string, NormalizedQuote> {
  return new Map([["SZ:002463", { market: "SZ", symbol: "002463", providerSymbol: "sz002463", quoteProviderId: "sina", name: "测试股", price, previousClose: 100, open: 100, high: 102, low: 99, changeAmount: price - 100, changePercent: price - 100, volume: 100, turnoverAmount: 1000, updatedAt: time.toISOString(), status: "ok", ...patch }]]);
}
describe("WeChat price event policy", () => {
  it("requires explicit plan-price permission and a selected scope", () => {
    expect(evaluateWeixinPrices([card], quote(100.5), context({ allowPlanPrices: false }), time).events).toHaveLength(0);
    expect(evaluateWeixinPrices([card], quote(100.5), context({ scope: "stocks", stockIds: ["other"] }), time).events).toHaveLength(0);
    expect(evaluateWeixinPrices([card], quote(100.5), context({ scope: "lane", laneId: "other" }), time).events).toHaveLength(0);
  });
  it("builds a detailed reminder, then deduplicates persistent proximity and quote failures", () => {
    const c = context(); const first = evaluateWeixinPrices([card], quote(100.5), c, time);
    expect(first.events).toHaveLength(1); expect(first.events[0].body).toContain("计划买入价：100.00"); expect(first.events[0].body).toContain("距离 0.50%"); expect(first.events[0].body).toContain("sina");
    c.states = first.states;
    expect(evaluateWeixinPrices([card], quote(100.4), c, time).events).toHaveLength(0);
    const stale = evaluateWeixinPrices([card], quote(100.4, { status: "stale" }), c, time);
    c.states = stale.states;
    expect(evaluateWeixinPrices([card], quote(100.4), c, time).events).toHaveLength(0);
  });
  it("re-arms with hysteresis and requires cooldown before another entry", () => {
    const c = context(); c.states = evaluateWeixinPrices([card], quote(100.5), c, time).states;
    c.states = evaluateWeixinPrices([card], quote(101.1), c, time).states;
    expect(evaluateWeixinPrices([card], quote(100.5), c, time).events).toHaveLength(0);
    c.states = evaluateWeixinPrices([card], quote(102), c, time).states;
    expect(evaluateWeixinPrices([card], quote(100.5), c, time).events).toHaveLength(0);
    const later = new Date(time.getTime() + 31 * 60000);
    expect(evaluateWeixinPrices([card], quote(100.5, { updatedAt: later.toISOString() }), c, later).events).toHaveLength(1);
  });
  it("detects crossing a target even when the quote skips the proximity band", () => {
    const c = context({ buyReached: true });
    const first = evaluateWeixinPrices([card], quote(98), c, time);
    expect(first.events.map(e => e.kind)).toEqual(["buy_reached"]);
    expect(first.events[0].body).toContain("不高于");
  });
  it("shares sell-plan quantity eligibility without disclosing quantities", () => {
    const sellCard = { ...card, plannedBuyPrice: null, plannedSellQuantity: "100" };
    expect(evaluateWeixinPrices([sellCard], quote(109.5), context(), time).events).toHaveLength(0);
    expect(evaluateWeixinPrices([{ ...sellCard, plannedSellQuantity: null }], quote(109.5), context(), time).events).toHaveLength(1);
  });
  it("rejects old exchange quotes even when the cache fetch time is fresh", () => {
    expect(evaluateWeixinPrices([card], quote(100.5, { tradingDate: "2026-11-16", tradingTime: "15:00:00" }), context(), time).events).toHaveLength(0);
    expect(evaluateWeixinPrices([card], quote(100.5, { updatedAt: "2026-11-17T05:00:00Z" }), context(), time).events).toHaveLength(0);
  });
});
