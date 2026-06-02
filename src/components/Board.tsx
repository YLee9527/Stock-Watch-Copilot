import type { NormalizedQuote, StockCard, StockLane } from "../types/domain";
import { Lane } from "./Lane";

type BoardProps = {
  lanes: StockLane[];
  cards: StockCard[];
  quotes: Map<string, NormalizedQuote>;
  selectedCardId?: string;
  query: string;
  onAddStock: (laneId: string) => void;
  onRenameLane: (laneId: string) => void;
  onCardContextMenu: (event: React.MouseEvent, cardId: string) => void;
};

export function Board({
  lanes,
  cards,
  quotes,
  selectedCardId,
  query,
  onAddStock,
  onRenameLane,
  onCardContextMenu
}: BoardProps) {
  const normalizedQuery = query.trim().toLowerCase();

  return (
    <div className="board" aria-label="Horizontally scrolling stock category lanes">
      {lanes
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((lane) => {
          const laneCards = cards
            .filter((card) => card.laneId === lane.id)
            .filter((card) => matchesQuery(card, quotes, normalizedQuery))
            .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder);

          return (
            <Lane
              key={lane.id}
              lane={lane}
              cards={laneCards}
              quotes={quotes}
              selectedCardId={selectedCardId}
              onAddStock={onAddStock}
              onRenameLane={onRenameLane}
              onCardContextMenu={onCardContextMenu}
            />
          );
        })}
    </div>
  );
}

function matchesQuery(card: StockCard, quotes: Map<string, NormalizedQuote>, query: string): boolean {
  if (!query) {
    return true;
  }

  const quote = quotes.get(`${card.market}:${card.symbol.toUpperCase()}`);
  const haystack = `${card.market} ${card.symbol} ${quote?.name ?? ""}`.toLowerCase();
  return haystack.includes(query);
}
