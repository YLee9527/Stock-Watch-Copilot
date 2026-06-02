import type { PointerEvent as ReactPointerEvent } from "react";
import type { NormalizedQuote, StockCard as StockCardModel } from "../types/domain";
import type { DropPlacement } from "../services/board/reorder";
import { computeStockCardStatus, statusLabel } from "../services/status/stockStatus";
import { formatChangePercent, formatPrice } from "../utils/format";

type StockCardProps = {
  card: StockCardModel;
  quote?: NormalizedQuote;
  selected: boolean;
  dragging: boolean;
  dragDisabled: boolean;
  nearPriceThreshold: number;
  dropPlacement?: DropPlacement;
  onContextMenu: (event: React.MouseEvent, cardId: string) => void;
  onDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, cardId: string) => void;
};

export function StockCard({
  card,
  quote,
  selected,
  dragging,
  dragDisabled,
  nearPriceThreshold,
  dropPlacement,
  onContextMenu,
  onDragPointerDown
}: StockCardProps) {
  const displayName = quote?.name ?? card.name;
  const status = computeStockCardStatus(card, quote, nearPriceThreshold);
  const changePercent = quote?.changePercent ?? null;
  const changeClass = changePercent === null ? "" : changePercent >= 0 ? "up" : "down";

  return (
    <article
      className={`stock-card ${selected ? "selected" : ""} ${dragging ? "dragging" : ""} ${
        dropPlacement ? `drop-${dropPlacement}` : ""
      }`}
      data-card-id={card.id}
      onContextMenu={(event) => onContextMenu(event, card.id)}
      aria-label={`${displayName} ${card.market} ${card.symbol}`}
    >
      <div className="stock-top">
        <button
          className="drag-handle card-drag-handle"
          type="button"
          disabled={dragDisabled}
          aria-label={`拖拽排序${displayName}`}
          onPointerDown={(event) => onDragPointerDown(event, card.id)}
        >
          ⋮⋮
        </button>
        <span className="stock-name">{displayName}</span>
        {card.pinned ? <span className="watch-dot" aria-label="重点" /> : null}
      </div>
      <div className="stock-value">
        <span className="price">{formatPrice(quote?.price ?? null)}</span>
        <span className={`change ${changeClass}`}>{formatChangePercent(changePercent)}</span>
      </div>
      <div className="stock-meta">
        <span className="symbol">
          {card.market} {card.symbol}
        </span>
        <span className={`badge ${status}`}>{statusLabel(status)}</span>
      </div>
    </article>
  );
}
