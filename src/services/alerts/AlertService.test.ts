import { describe, expect, it } from "vitest";
import { defaultMarketProviderSettings } from "../../data/defaultState";
import type { AlertState, NormalizedQuote, QuoteRefreshResult, StockCard, StockPositionSummary } from "../../types/domain";
import { AlertService } from "./AlertService";

describe("AlertService", () => {
  it("includes planned shares and caps sell reminders to the remaining holding", () => {
    const service = new AlertService();
    const card = stockCard({ plannedBuyPrice: 100, plannedSellPrice: 100, plannedBuyQuantity: "200", plannedSellQuantity: "1000" });
    const position: StockPositionSummary = { stockCardId: card.id, hasTransactions: true, isClosed: false, positionQuantity: "600", remainingCost: "0", averageCost: null, realizedProfit: "0", totalBuyAmount: "0", totalSellAmount: "0" };
    const input = { cards: [card], quotes: quoteMap(normalizedQuote({ price: 100 })), settings: { ...defaultMarketProviderSettings, notificationsEnabled: true }, alertStates: [], refreshResult: refreshResult() };
    const missing = service.evaluate(input);
    expect(missing.candidates.map(item => item.alertKind)).toEqual(["near_buy"]);
    const result = service.evaluate({ ...input, alertStates: missing.states, positionSummaries: new Map([[card.id, position]]) });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].quantity).toBe("600");
    expect(result.candidates[0].body).toContain("计划卖出 600 股");
    expect(missing.candidates[0].body).toContain("计划买入 200 股");
    const closed = service.evaluate({ ...input, positionSummaries: new Map([[card.id, { ...position, positionQuantity: "0", isClosed: true }]]) });
    expect(closed.candidates.map(item => item.alertKind)).toEqual(["near_buy"]);
    const cancelled = service.evaluate({ ...input, cards: [{ ...card, plannedBuyPrice: null, plannedSellPrice: null, plannedBuyQuantity: null, plannedSellQuantity: null }], alertStates: result.states });
    expect(cancelled.candidates).toHaveLength(0);
  });

  it("creates one candidate only on the transition into near state", () => {
    const service = new AlertService();
    const settings = { ...defaultMarketProviderSettings, notificationsEnabled: true };
    const first = service.evaluate({
      cards: [stockCard({ plannedBuyPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings,
      alertStates: [],
      refreshResult: refreshResult(),
      now: new Date("2026-06-02T10:00:00.000Z")
    });
    const second = service.evaluate({
      cards: [stockCard({ plannedBuyPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings,
      alertStates: first.states,
      refreshResult: refreshResult(),
      now: new Date("2026-06-02T10:01:00.000Z")
    });

    expect(first.candidates).toHaveLength(1);
    expect(second.candidates).toHaveLength(0);
  });

  it("uses cooldown when a card leaves and re-enters near state", () => {
    const service = new AlertService();
    const settings = { ...defaultMarketProviderSettings, notificationsEnabled: true, notificationCooldownMs: 1800000 };
    const near = service.evaluate({
      cards: [stockCard({ plannedBuyPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings,
      alertStates: [alertState({ lastState: "not_near", lastNotifiedAt: "2026-06-02T10:00:00.000Z" })],
      refreshResult: refreshResult(),
      now: new Date("2026-06-02T10:10:00.000Z")
    });
    const afterCooldown = service.evaluate({
      cards: [stockCard({ plannedBuyPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings,
      alertStates: [alertState({ lastState: "not_near", lastNotifiedAt: "2026-06-02T10:00:00.000Z" })],
      refreshResult: refreshResult(),
      now: new Date("2026-06-02T10:31:00.000Z")
    });

    expect(near.candidates).toHaveLength(0);
    expect(afterCooldown.candidates).toHaveLength(1);
  });

  it("does not notify a restored near state after restart", () => {
    const service = new AlertService();
    const result = service.evaluate({
      cards: [stockCard({ plannedSellPrice: 110 })],
      quotes: quoteMap(normalizedQuote({ price: 110 })),
      settings: { ...defaultMarketProviderSettings, notificationsEnabled: true },
      alertStates: [alertState({ alertKind: "near_sell", targetPrice: 110, lastState: "near" })],
      refreshResult: refreshResult()
    });

    expect(result.candidates).toHaveLength(0);
    expect(result.summary.nearSellCount).toBe(1);
  });

  it("keeps badges and summary active when notifications are disabled by default", () => {
    const service = new AlertService();
    const result = service.evaluate({
      cards: [stockCard({ plannedBuyPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings: defaultMarketProviderSettings,
      alertStates: [],
      refreshResult: refreshResult()
    });

    expect(result.candidates).toHaveLength(0);
    expect(result.summary.nearBuyCount).toBe(1);
  });

  it("honors near buy and near sell notification switches independently", () => {
    const service = new AlertService();
    const buyDisabled = service.evaluate({
      cards: [stockCard({ plannedBuyPrice: 100, plannedSellPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings: { ...defaultMarketProviderSettings, notificationsEnabled: true, notifyNearBuyEnabled: false },
      alertStates: [],
      refreshResult: refreshResult()
    });

    expect(buyDisabled.candidates.map((candidate) => candidate.alertKind)).toEqual(["near_sell"]);
  });

  it("uses the requested Chinese notification format", () => {
    const service = new AlertService();
    const result = service.evaluate({
      cards: [stockCard({ plannedBuyPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings: { ...defaultMarketProviderSettings, notificationsEnabled: true },
      alertStates: [],
      refreshResult: refreshResult(),
      language: "zh-CN"
    });

    expect(result.candidates[0]?.body).toBe("您的‘比亚迪’目前已接近设置的买入价格 100.00，请注意！");
    expect(result.candidates[0]?.message).toBe(result.candidates[0]?.body);
  });

  it("can recalculate alert state without marking a system notification as sent", () => {
    const service = new AlertService();
    const result = service.evaluateStateOnly({
      cards: [stockCard({ plannedBuyPrice: 100 })],
      quotes: quoteMap(normalizedQuote({ price: 100 })),
      settings: { ...defaultMarketProviderSettings, notificationsEnabled: true },
      alertStates: [],
      refreshResult: refreshResult(),
      language: "zh-CN",
      now: new Date("2026-06-02T10:00:00.000Z")
    });

    expect(result.summary.nearBuyCount).toBe(1);
    expect(result.states).toHaveLength(1);
    expect(result.states[0]).toMatchObject({
      alertKind: "near_buy",
      lastState: "near",
      lastNotifiedAt: null
    });
  });
});

function stockCard(overrides: Partial<StockCard> = {}): StockCard {
  return {
    id: "card-a",
    laneId: "lane-a",
    market: "SZ",
    symbol: "002594",
    name: "比亚迪",
    plannedBuyPrice: null,
    plannedSellPrice: null,
    sortOrder: 0,
    createdAt: "2026-06-02T00:00:00.000Z",
    updatedAt: "2026-06-02T00:00:00.000Z",
    ...overrides
  };
}

function normalizedQuote(overrides: Partial<NormalizedQuote> = {}): NormalizedQuote {
  return {
    market: "SZ",
    symbol: "002594",
    providerSymbol: "sz002594",
    quoteProviderId: "tencent",
    name: "比亚迪",
    price: 100,
    previousClose: 99,
    open: 99,
    high: 101,
    low: 98,
    changeAmount: 1,
    changePercent: 0.01,
    volume: 100,
    turnoverAmount: 1000,
    updatedAt: "2026-06-02T10:00:00.000Z",
    status: "ok",
    ...overrides
  };
}

function quoteMap(quote: NormalizedQuote): Map<string, NormalizedQuote> {
  return new Map([[`${quote.market}:${quote.symbol}`, quote]]);
}

function refreshResult(): QuoteRefreshResult {
  return {
    requestedQuoteProviderId: "tencent",
    effectiveQuoteProviderId: "tencent",
    requested: 1,
    succeeded: 1,
    failed: 0,
    quotes: [],
    errors: [],
    startedAt: "2026-06-02T10:00:00.000Z",
    finishedAt: "2026-06-02T10:00:00.000Z"
  };
}

function alertState(overrides: Partial<AlertState> = {}): AlertState {
  return {
    stockCardId: "card-a",
    alertKind: "near_buy",
    targetPrice: 100,
    lastState: "not_near",
    lastNotifiedAt: null,
    lastEnteredAt: null,
    updatedAt: "2026-06-02T10:00:00.000Z",
    ...overrides
  };
}
