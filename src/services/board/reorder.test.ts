import { describe, expect, it } from "vitest";
import type { StockCard, StockLane } from "../../types/domain";
import { reorderCardsByDrop, reorderLanesByDrop, sortBySortOrder } from "./reorder";

const updatedAt = "2026-06-02T10:00:00.000Z";

describe("reorderLanesByDrop", () => {
  it("moves a lane before another lane and normalizes sort order", () => {
    const lanes = [lane("a", 0), lane("b", 1), lane("c", 2)];

    const next = reorderLanesByDrop(lanes, {
      activeLaneId: "a",
      targetLaneId: "c",
      placement: "before",
      updatedAt
    });

    expect(idsByOrder(next)).toEqual(["b", "a", "c"]);
    expect(sortOrdersById(next)).toEqual({ a: 1, b: 0, c: 2 });
  });

  it("moves a lane after another lane and normalizes sort order", () => {
    const lanes = [lane("a", 0), lane("b", 1), lane("c", 2)];

    const next = reorderLanesByDrop(lanes, {
      activeLaneId: "a",
      targetLaneId: "c",
      placement: "after",
      updatedAt
    });

    expect(idsByOrder(next)).toEqual(["b", "c", "a"]);
    expect(sortOrdersById(next)).toEqual({ a: 2, b: 0, c: 1 });
  });
});

describe("reorderCardsByDrop", () => {
  it("reorders a card inside the same lane", () => {
    const cards = [card("a", "lane-a", 0), card("b", "lane-a", 1), card("c", "lane-a", 2)];

    const next = reorderCardsByDrop(cards, {
      activeCardId: "c",
      targetLaneId: "lane-a",
      targetCardId: "a",
      placement: "before",
      updatedAt
    });

    expect(idsByLane(next, "lane-a")).toEqual(["c", "a", "b"]);
    expect(sortOrdersById(next)).toEqual({ a: 1, b: 2, c: 0 });
  });

  it("moves a card across lanes without changing market", () => {
    const cards = [
      card("a", "lane-a", 0, "SH"),
      card("b", "lane-a", 1, "SZ"),
      card("c", "lane-b", 0, "US")
    ];

    const next = reorderCardsByDrop(cards, {
      activeCardId: "b",
      targetLaneId: "lane-b",
      targetCardId: "c",
      placement: "after",
      updatedAt
    });

    expect(idsByLane(next, "lane-a")).toEqual(["a"]);
    expect(idsByLane(next, "lane-b")).toEqual(["c", "b"]);
    expect(next.find((item) => item.id === "b")).toMatchObject({
      laneId: "lane-b",
      market: "SZ",
      sortOrder: 1
    });
  });

  it("sorts pinned cards only by sort order", () => {
    const cards = [
      card("pinned", "lane-a", 1, "SZ", true),
      card("regular", "lane-a", 0, "SZ", false)
    ];

    expect(sortBySortOrder(cards).map((item) => item.id)).toEqual(["regular", "pinned"]);
  });
});

function lane(id: string, sortOrder: number): StockLane {
  return {
    id,
    name: id,
    sortOrder,
    createdAt: "2026-06-02T00:00:00.000Z",
    updatedAt: "2026-06-02T00:00:00.000Z"
  };
}

function card(
  id: string,
  laneId: string,
  sortOrder: number,
  market: StockCard["market"] = "SZ",
  pinned = false
): StockCard {
  return {
    id,
    laneId,
    market,
    symbol: id.toUpperCase(),
    name: id,
    plannedBuyPrice: null,
    plannedSellPrice: null,
    pinned,
    sortOrder,
    createdAt: "2026-06-02T00:00:00.000Z",
    updatedAt: "2026-06-02T00:00:00.000Z"
  };
}

function idsByOrder(items: Array<{ id: string; sortOrder: number }>): string[] {
  return sortBySortOrder(items).map((item) => item.id);
}

function idsByLane(cards: StockCard[], laneId: string): string[] {
  return idsByOrder(cards.filter((item) => item.laneId === laneId));
}

function sortOrdersById(items: Array<{ id: string; sortOrder: number }>): Record<string, number> {
  return Object.fromEntries(items.map((item) => [item.id, item.sortOrder]));
}
