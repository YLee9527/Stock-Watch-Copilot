import type { StockCard, StockLane } from "../../types/domain";

export type DropPlacement = "before" | "after";

type LaneDropInput = {
  activeLaneId: string;
  targetLaneId: string;
  placement: DropPlacement;
  updatedAt: string;
};

type CardDropInput = {
  activeCardId: string;
  targetLaneId: string;
  targetCardId?: string;
  placement?: DropPlacement;
  updatedAt: string;
};

type SortableItem = {
  id: string;
  sortOrder: number;
};

export function sortBySortOrder<T extends SortableItem>(items: T[]): T[] {
  return items.slice().sort((a, b) => a.sortOrder - b.sortOrder);
}

export function reorderLanesByDrop(lanes: StockLane[], input: LaneDropInput): StockLane[] {
  const ordered = sortBySortOrder(lanes);
  const activeLane = ordered.find((lane) => lane.id === input.activeLaneId);

  if (!activeLane || input.activeLaneId === input.targetLaneId) {
    return normalizeLaneSortOrders(ordered, input.updatedAt);
  }

  const withoutActive = ordered.filter((lane) => lane.id !== input.activeLaneId);
  const targetIndex = withoutActive.findIndex((lane) => lane.id === input.targetLaneId);

  if (targetIndex === -1) {
    return normalizeLaneSortOrders(ordered, input.updatedAt);
  }

  const insertIndex = input.placement === "after" ? targetIndex + 1 : targetIndex;
  const next = [...withoutActive.slice(0, insertIndex), activeLane, ...withoutActive.slice(insertIndex)];

  return normalizeLaneSortOrders(next, input.updatedAt);
}

export function reorderCardsByDrop(cards: StockCard[], input: CardDropInput): StockCard[] {
  const activeCard = cards.find((card) => card.id === input.activeCardId);

  if (!activeCard) {
    return cards;
  }

  const targetCards = sortBySortOrder(
    cards.filter((card) => card.laneId === input.targetLaneId && card.id !== input.activeCardId)
  );
  const targetIndex = input.targetCardId
    ? targetCards.findIndex((card) => card.id === input.targetCardId)
    : -1;
  const insertIndex =
    targetIndex === -1 ? targetCards.length : input.placement === "after" ? targetIndex + 1 : targetIndex;
  const movedCard =
    activeCard.laneId === input.targetLaneId
      ? activeCard
      : { ...activeCard, laneId: input.targetLaneId, updatedAt: input.updatedAt };
  const nextTargetCards = [
    ...targetCards.slice(0, insertIndex),
    movedCard,
    ...targetCards.slice(insertIndex)
  ];
  const updates = new Map<string, StockCard>();

  if (activeCard.laneId !== input.targetLaneId) {
    normalizeCardSortOrders(
      sortBySortOrder(cards.filter((card) => card.laneId === activeCard.laneId && card.id !== input.activeCardId)),
      input.updatedAt
    ).forEach((card) => updates.set(card.id, card));
  }

  normalizeCardSortOrders(nextTargetCards, input.updatedAt).forEach((card) => updates.set(card.id, card));

  return cards.map((card) => updates.get(card.id) ?? card);
}

function normalizeLaneSortOrders(lanes: StockLane[], updatedAt: string): StockLane[] {
  return lanes.map((lane, index) =>
    lane.sortOrder === index ? lane : { ...lane, sortOrder: index, updatedAt }
  );
}

function normalizeCardSortOrders(cards: StockCard[], updatedAt: string): StockCard[] {
  return cards.map((card, index) =>
    card.sortOrder === index ? card : { ...card, sortOrder: index, updatedAt }
  );
}
