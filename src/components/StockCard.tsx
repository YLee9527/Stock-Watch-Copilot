import type { NormalizedQuote, StockCard as StockCardModel } from "../types/domain";
import { computeStockCardStatus, statusLabel } from "../services/status/stockStatus";
import { formatChangePercent, formatPrice } from "../utils/format";

type StockCardProps = {
  card: StockCardModel;
  quote?: NormalizedQuote;
  selected: boolean;
  onContextMenu: (event: React.MouseEvent, cardId: string) => void;
};

export function StockCard({ card, quote, selected, onContextMenu }: StockCardProps) {
  const status = computeStockCardStatus(card, quote);
  const changePercent = quote?.changePercent ?? null;
  const changeClass = changePercent === null ? "" : changePercent >= 0 ? "up" : "down";

  return (
    <button
      className={`stock-card ${selected ? "selected" : ""}`}
      type="button"
      onContextMenu={(event) => onContextMenu(event, card.id)}
      aria-label={`${quote?.name ?? card.symbol} ${card.market} ${card.symbol}`}
    >
      <div className="stock-top">
        <span className="stock-name">{quote?.name ?? `${card.market} ${card.symbol}`}</span>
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
    </button>
  );
}
