export function toggleExpandedCard(currentCardId: string | null, cardId: string): string | null {
  return currentCardId === cardId ? null : cardId;
}

export function collapseExpandedCardOnClick(currentCardId: string | null, cardId: string): string | null {
  return currentCardId && currentCardId !== cardId ? null : currentCardId;
}
