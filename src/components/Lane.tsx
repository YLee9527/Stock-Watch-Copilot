import type { PointerEvent as ReactPointerEvent } from "react";
import type { NormalizedQuote, StockCard as StockCardModel, StockLane } from "../types/domain";
import type { DropPlacement } from "../services/board/reorder";
import { StockCard } from "./StockCard";

type LaneProps = {
  lane: StockLane;
  cards: StockCardModel[];
  quotes: Map<string, NormalizedQuote>;
  selectedCardId?: string;
  nearPriceThreshold: number;
  dragging: boolean;
  dropPlacement?: DropPlacement;
  cardDragDisabled: boolean;
  draggingCardId?: string;
  cardDropTargetId?: string;
  cardDropPlacement?: DropPlacement;
  cardDropOnEmpty: boolean;
  onAddStock: (laneId: string) => void;
  onRenameLane: (laneId: string) => void;
  onCardContextMenu: (event: React.MouseEvent, cardId: string) => void;
  onLaneDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, laneId: string) => void;
  onCardDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, cardId: string) => void;
};

export function Lane({
  lane,
  cards,
  quotes,
  selectedCardId,
  nearPriceThreshold,
  dragging,
  dropPlacement,
  cardDragDisabled,
  draggingCardId,
  cardDropTargetId,
  cardDropPlacement,
  cardDropOnEmpty,
  onAddStock,
  onRenameLane,
  onCardContextMenu,
  onLaneDragPointerDown,
  onCardDragPointerDown
}: LaneProps) {
  return (
    <article
      className={`lane ${dragging ? "dragging" : ""} ${dropPlacement ? `drop-${dropPlacement}` : ""}`}
      data-lane-id={lane.id}
    >
      <div className="lane-header">
        <button
          className="drag-handle lane-drag-handle"
          type="button"
          aria-label={`拖拽排序${lane.name}`}
          onPointerDown={(event) => onLaneDragPointerDown(event, lane.id)}
        >
          ⋮⋮
        </button>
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
      <div
        className={`lane-body ${cardDropOnEmpty ? "card-drop-empty" : ""}`}
        data-lane-body-id={lane.id}
      >
        {cards.map((card) => (
          <StockCard
            key={card.id}
            card={card}
            quote={quotes.get(`${card.market}:${card.symbol.toUpperCase()}`)}
            selected={selectedCardId === card.id}
            nearPriceThreshold={nearPriceThreshold}
            dragging={draggingCardId === card.id}
            dragDisabled={cardDragDisabled}
            dropPlacement={cardDropTargetId === card.id ? cardDropPlacement : undefined}
            onContextMenu={onCardContextMenu}
            onDragPointerDown={onCardDragPointerDown}
          />
        ))}
        <button className="add-card" type="button" onClick={() => onAddStock(lane.id)}>
          + 新增股票
        </button>
      </div>
    </article>
  );
}
