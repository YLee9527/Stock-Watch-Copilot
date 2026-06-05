import type { PointerEvent as ReactPointerEvent } from "react";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import type { NormalizedQuote, StockCard as StockCardModel, StockLane } from "../types/domain";
import type { DropPlacement } from "../services/board/reorder";
import { useI18n } from "../services/i18n/useI18n";
import { verticalOverlayScrollbarOptions } from "../services/scrollbars/overlayScrollbars";
import { StockCard } from "./StockCard";

type LaneProps = {
  lane: StockLane;
  cards: StockCardModel[];
  quotes: Map<string, NormalizedQuote>;
  selectedCardId?: string;
  fixedCardIds: Set<string>;
  nearPriceThreshold: number;
  dragging: boolean;
  dropPlacement?: DropPlacement;
  cardDragDisabled: boolean;
  draggingCardId?: string;
  cardDropTargetId?: string;
  cardDropPlacement?: DropPlacement;
  cardDropOnEmpty: boolean;
  expandedCardId: string | null;
  onAddStock: (laneId: string, event?: React.MouseEvent) => void;
  onRenameLane: (laneId: string) => void;
  onDeleteLane: (laneId: string) => void;
  onCardClick: (cardId: string) => void;
  onCardDoubleClick: (cardId: string) => void;
  onCardContextMenu: (event: React.MouseEvent, cardId: string) => void;
  onLaneDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, laneId: string) => void;
  onCardDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, cardId: string) => void;
};

export function Lane({
  lane,
  cards,
  quotes,
  selectedCardId,
  fixedCardIds,
  nearPriceThreshold,
  dragging,
  dropPlacement,
  cardDragDisabled,
  draggingCardId,
  cardDropTargetId,
  cardDropPlacement,
  cardDropOnEmpty,
  expandedCardId,
  onAddStock,
  onRenameLane,
  onDeleteLane,
  onCardClick,
  onCardDoubleClick,
  onCardContextMenu,
  onLaneDragPointerDown,
  onCardDragPointerDown
}: LaneProps) {
  const { t } = useI18n();

  return (
    <article
      className={`lane ${dragging ? "dragging" : ""} ${dropPlacement ? `drop-${dropPlacement}` : ""}`}
      data-lane-id={lane.id}
    >
      <div className="lane-header">
        <button
          className="drag-handle lane-drag-handle"
          type="button"
          aria-label={t("lane.drag", { value: lane.name })}
          onPointerDown={(event) => onLaneDragPointerDown(event, lane.id)}
        >
          ⋮⋮
        </button>
        <div className="lane-title">
          <span className="lane-name">{lane.name}</span>
          <span className="count">{cards.length}</span>
        </div>
        <button className="lane-action" type="button" aria-label={t("lane.edit", { value: lane.name })} onClick={() => onRenameLane(lane.id)}>
          ✎
        </button>
        <button className="lane-action delete" type="button" aria-label={t("lane.delete", { value: lane.name })} onClick={() => onDeleteLane(lane.id)}>
          ×
        </button>
        <button className="lane-action add" type="button" aria-label={t("lane.addStockAria", { value: lane.name })} onClick={(event) => onAddStock(lane.id, event)}>
          +
        </button>
      </div>
      <OverlayScrollbarsComponent
        className={`lane-body ${cardDropOnEmpty ? "card-drop-empty" : ""}`}
        data-lane-body-id={lane.id}
        options={verticalOverlayScrollbarOptions}
        defer
      >
        {cards.map((card) => (
          <StockCard
            key={card.id}
            card={card}
            quote={quotes.get(`${card.market}:${card.symbol.toUpperCase()}`)}
            selected={selectedCardId === card.id}
            fixedToScreen={fixedCardIds.has(card.id)}
            nearPriceThreshold={nearPriceThreshold}
            dragging={draggingCardId === card.id}
            dragDisabled={cardDragDisabled}
            expanded={expandedCardId === card.id}
            dropPlacement={cardDropTargetId === card.id ? cardDropPlacement : undefined}
            onClick={onCardClick}
            onDoubleClick={onCardDoubleClick}
            onContextMenu={onCardContextMenu}
            onDragPointerDown={onCardDragPointerDown}
          />
        ))}
        <button className="add-card" type="button" onClick={(event) => onAddStock(lane.id, event)}>
          {t("lane.addStock")}
        </button>
      </OverlayScrollbarsComponent>
    </article>
  );
}
