import { describe, expect, it } from "vitest";
import type { NormalizedQuote, StockCard } from "../../types/domain";
import { computeStockCardStatus } from "./stockStatus";

describe("computeStockCardStatus", () => {
  it("uses the configured near price threshold", () => {
    const card = stockCard({ plannedBuyPrice: 100 });
    const quote = normalizedQuote({ price: 102 });

    expect(computeStockCardStatus(card, quote, 0.01)).toBe("watching");
    expect(computeStockCardStatus(card, quote, 0.03)).toBe("near_buy_price");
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
    pinned: false,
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
    providerId: "tencent",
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
