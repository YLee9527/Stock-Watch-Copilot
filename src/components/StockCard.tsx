import type { PointerEvent as ReactPointerEvent } from "react";
import type { NormalizedQuote, StockCard as StockCardModel } from "../types/domain";
import type { DropPlacement } from "../services/board/reorder";
import { computeStockCardStatus, statusLabel } from "../services/status/stockStatus";
import { useI18n } from "../services/i18n/useI18n";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";

type StockCardProps = {
  card: StockCardModel;
  quote?: NormalizedQuote;
  selected: boolean;
  fixedToScreen: boolean;
  dragging: boolean;
  dragDisabled: boolean;
  expanded: boolean;
  nearPriceThreshold: number;
  dropPlacement?: DropPlacement;
  onClick: (cardId: string) => void;
  onDoubleClick: (cardId: string) => void;
  onContextMenu: (event: React.MouseEvent, cardId: string) => void;
  onDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, cardId: string) => void;
};

export function StockCard({
  card,
  quote,
  selected,
  fixedToScreen,
  dragging,
  dragDisabled,
  expanded,
  nearPriceThreshold,
  dropPlacement,
  onClick,
  onDoubleClick,
  onContextMenu,
  onDragPointerDown
}: StockCardProps) {
  const { language, t } = useI18n();
  const displayName = quote?.name ?? card.name;
  const status = computeStockCardStatus(card, quote, nearPriceThreshold);
  const changePercent = quote?.changePercent ?? null;
  const changeClass = changePercent === null ? "" : changePercent >= 0 ? "up" : "down";

  return (
    <article
      className={`stock-card ${selected ? "selected" : ""} ${dragging ? "dragging" : ""} ${
        expanded ? "expanded" : ""
      } ${
        dropPlacement ? `drop-${dropPlacement}` : ""
      }`}
      data-card-id={card.id}
      onClick={() => onClick(card.id)}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onDoubleClick(card.id);
      }}
      onContextMenu={(event) => onContextMenu(event, card.id)}
      aria-label={`${displayName} ${card.market} ${card.symbol}`}
    >
      {fixedToScreen ? (
        <span className="screen-pin" aria-label={t("card.fixedToScreen", { value: displayName })} title={t("card.fixedToScreen", { value: displayName })}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M14.7 3.4 20.6 9.3l-1.4 1.4-1.1-1.1-4.2 4.2v4.1l-1 1-3.6-3.6-4.7 4.7-1.4-1.4 4.7-4.7-3.6-3.6 1-1h4.1l4.2-4.2-1.1-1.1 1.4-1.4Z" />
          </svg>
        </span>
      ) : null}
      <div className="stock-top">
        <button
          className="drag-handle card-drag-handle"
          type="button"
          disabled={dragDisabled}
          aria-label={t("card.drag", { value: displayName })}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => onDragPointerDown(event, card.id)}
        >
          ⋮⋮
        </button>
        <span className="stock-name">{displayName}</span>
      </div>
      <div className="stock-value">
        <span className="price">{formatPrice(quote?.price ?? null)}</span>
        <span className={`change ${changeClass}`}>{formatChangePercent(changePercent)}</span>
      </div>
      <div className="stock-meta">
        <span className="symbol">
          {card.market} {card.symbol}
        </span>
        <span className={`badge ${status}`}>{statusLabel(status, language)}</span>
      </div>
      {expanded ? (
        <div className="stock-details">
          {[
            [t("detail.open"), formatPrice(quote?.open ?? null)],
            [t("detail.previousClose"), formatPrice(quote?.previousClose ?? null)],
            [t("detail.high"), formatPrice(quote?.high ?? null)],
            [t("detail.low"), formatPrice(quote?.low ?? null)],
            [t("detail.provider"), quote?.providerId ?? "--"],
            [t("detail.updatedAt"), formatTime(quote?.updatedAt)],
            [t("detail.plannedBuy"), formatPrice(card.plannedBuyPrice)],
            [t("detail.plannedSell"), formatPrice(card.plannedSellPrice)],
            [t("detail.status"), statusLabel(status, language)]
          ].map(([label, value]) => (
            <div className="stock-detail-row" key={label}>
              <span>{label}</span>
              <b>{value}</b>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}
