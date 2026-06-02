import type { NormalizedQuote, StockCard as StockCardModel, StockLane } from "../types/domain";
import { StockCard } from "./StockCard";

type LaneProps = {
  lane: StockLane;
  cards: StockCardModel[];
  quotes: Map<string, NormalizedQuote>;
  selectedCardId?: string;
  onAddStock: (laneId: string) => void;
  onRenameLane: (laneId: string) => void;
  onCardContextMenu: (event: React.MouseEvent, cardId: string) => void;
};

export function Lane({ lane, cards, quotes, selectedCardId, onAddStock, onRenameLane, onCardContextMenu }: LaneProps) {
  return (
    <article className="lane">
      <div className="lane-header">
        <div className="lane-title">
          <span className="lane-name">{lane.name}</span>
          <span className="count">{cards.length}</span>
        </div>
        <button className="lane-action" type="button" aria-label={`编辑${lane.name}`} onClick={() => onRenameLane(lane.id)}>
          ✎
        </button>
        <button className="lane-action add" type="button" aria-label={`新增${lane.name}股票`} onClick={() => onAddStock(lane.id)}>
          +
        </button>
      </div>
      <div className="lane-body">
        {cards.map((card) => (
          <StockCard
            key={card.id}
            card={card}
            quote={quotes.get(`${card.market}:${card.symbol.toUpperCase()}`)}
            selected={selectedCardId === card.id}
            onContextMenu={onCardContextMenu}
          />
        ))}
        <button className="add-card" type="button" onClick={() => onAddStock(lane.id)}>
          + 新增股票
        </button>
      </div>
    </article>
  );
}
