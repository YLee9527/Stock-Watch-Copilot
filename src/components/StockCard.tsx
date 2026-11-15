import { useContext } from "react";
import { ResearchCardContext } from "./research/ResearchCardContext";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import type { NormalizedQuote, StockCard as StockCardModel, StockPositionSummary } from "../types/domain";
import type { DropPlacement } from "../services/board/reorder";
import { computeStockCardStatus, statusLabel } from "../services/status/stockStatus";
import { useI18n } from "../services/i18n/useI18n";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";
import { quoteCornerGradientColor } from "../services/board/cardQuoteGradient";
import { StockSparkline } from "./StockSparkline";
import { FinancialVisibilityContext } from "./FinancialVisibilityContext";
import { cumulativeProfit as calculateCumulativeProfit, positionProfit } from "../services/board/portfolioProfit";

type StockCardProps = {
  card: StockCardModel;
  quote?: NormalizedQuote;
  positionSummary?: StockPositionSummary;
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
  positionSummary,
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
  const research = useContext(ResearchCardContext);
  const change = research.changes.get(`CN:${card.market}:${card.symbol}`);
  const displayName = quote?.name ?? card.name;
  const status = computeStockCardStatus(card, quote, nearPriceThreshold);
  const changePercent = quote?.changePercent ?? null;
  const changeClass = changePercent === null ? "flat" : changePercent > 0 ? "up" : changePercent < 0 ? "down" : "flat";
  const quoteCornerColor = quoteCornerGradientColor(changePercent);
  const highClass = getOpenComparedClass(quote?.high ?? null, quote?.open ?? null);
  const lowClass = getOpenComparedClass(quote?.low ?? null, quote?.open ?? null);

  return (
    <article
      className={`stock-card quote-${changeClass} ${selected ? "selected" : ""} ${dragging ? "dragging" : ""} ${
        expanded ? "expanded" : ""
      } ${
        dropPlacement ? `drop-${dropPlacement}` : ""
      }`}
      data-card-id={card.id}
      tabIndex={-1}
      data-quote-status={status}
      style={quoteCornerColor ? { "--quote-corner-color": quoteCornerColor } as CSSProperties : undefined}
      onClick={() => onClick(card.id)}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onDoubleClick(card.id);
      }}
      onContextMenu={(event) => onContextMenu(event, card.id)}
      aria-label={`${displayName} ${card.market} ${card.symbol}`}
    >
      {quoteCornerColor ? <span className="quote-corner-gradient" aria-hidden="true" /> : null}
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
        {card.plannedBuyPrice !== null || card.plannedSellPrice !== null ? (
          <span className="planned-price-icons" aria-label={t("card.plannedPriceSet")}>
            {card.plannedBuyPrice !== null ? (
              <span className="planned-price-icon buy" title={t("card.plannedBuySet", { price: formatPrice(card.plannedBuyPrice) })}>
                B
              </span>
            ) : null}
            {card.plannedSellPrice !== null ? (
              <span className="planned-price-icon sell" title={t("card.plannedSellSet", { price: formatPrice(card.plannedSellPrice) })}>
                S
              </span>
            ) : null}
          </span>
        ) : null}
        {fixedToScreen ? (
          <span className="screen-pin" aria-label={t("card.fixedToScreen", { value: displayName })} title={t("card.fixedToScreen", { value: displayName })}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14.7 3.4 20.6 9.3l-1.4 1.4-1.1-1.1-4.2 4.2v4.1l-1 1-3.6-3.6-4.7 4.7-1.4-1.4 4.7-4.7-3.6-3.6 1-1h4.1l4.2-4.2-1.1-1.1 1.4-1.4Z" />
            </svg>
          </span>
        ) : null}
      </div>
      <div className="stock-primary">
        <div className="stock-primary-values">
          <div className="stock-value">
            <span className="price">{formatPrice(quote?.price ?? null)}</span>
            <span className={`change ${changeClass}`}>{formatChangePercent(changePercent)}</span>
          </div>
          <div className="stock-meta">
            <span className="symbol">
              {card.market} {card.symbol}
            </span>
            {status !== "watching" && <span
              className={`stock-status ${status}`}
              role="status"
              title={status === "stale"
                ? `${statusLabel(status, language)} · ${t("card.quoteStaleAt", { time: formatTime(quote?.updatedAt) })}`
                : quote?.errorMessage || statusLabel(status, language)}
            >{statusLabel(status, language)}</span>}
          </div>
        </div>
        <StockSparkline stock={card} quote={quote} />
      </div>
      {change && (
        <button className="research-card-change" title={change.reason} onClick={(event) => {
          event.stopPropagation();
          research.open(change);
        }}>
          {language === "zh-CN" ? ({ stronger: "判断增强", weaker: "判断减弱", invalidated: "判断失效" }[change.change] ?? "研究变化") : change.change}
        </button>
      )}
      {positionSummary?.hasTransactions ? (
        <PositionSummary card={card} quote={quote} summary={positionSummary} />
      ) : null}
      {expanded ? (
        <div className="stock-details">
          {[
            { label: t("detail.open"), value: formatPrice(quote?.open ?? null) },
            { label: t("detail.previousClose"), value: formatPrice(quote?.previousClose ?? null) },
            { label: t("detail.high"), value: formatPrice(quote?.high ?? null), className: highClass },
            { label: t("detail.low"), value: formatPrice(quote?.low ?? null), className: lowClass },
            { label: t("detail.provider"), value: formatMarketProviderName(quote?.quoteProviderId) },
            { label: t("detail.updatedAt"), value: formatTime(quote?.updatedAt) },
            { label: t("detail.plannedBuy"), value: formatPrice(card.plannedBuyPrice), className: "detail-buy" },
            { label: t("detail.plannedSell"), value: formatPrice(card.plannedSellPrice), className: "detail-sell" },
            { label: t("detail.status"), value: statusLabel(status, language) }
          ].map(({ label, value, className }) => (
            <div className="stock-detail-row" key={label}>
              <span>{label}</span>
              <b className={className}>{value}</b>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function PositionSummary({
  card,
  quote,
  summary
}: {
  card: StockCardModel;
  quote?: NormalizedQuote;
  summary: StockPositionSummary;
}) {
  const { t } = useI18n();
  const visible = useContext(FinancialVisibilityContext);
  const currency = quote?.currency === "HKD" || card.market === "HK" ? "HK$" : quote?.currency === "USD" || card.market === "US" ? "US$" : "¥";
  if (summary.isClosed) {
    return (
      <div className="stock-position-summary closed">
        <span>{t("card.positionClosed")}</span>
        <b className={visible ? profitClass(summary.realizedProfit) : "neutral"}>{t("card.positionTotalProfit")} {visible ? formatMoney(summary.realizedProfit, currency, true) : "***"}</b>
      </div>
    );
  }

  const remainingCost = Number(summary.remainingCost);
  const profit = positionProfit(summary, quote);
  const returnRate = profit === null || remainingCost === 0 ? null : profit / remainingCost * 100;
  const cumulativeProfit = calculateCumulativeProfit(summary, quote);
  return (
    <div className="stock-position-summary">
      <span>{t("card.positionHolding", { quantity: visible ? formatQuantity(summary.positionQuantity) : "***" })}</span>
      <span>{t("card.positionCost")} {visible ? formatMoney(summary.averageCost, currency) : "***"}</span>
      <b className={visible ? profitClass(profit) : "neutral"}>{t("card.positionProfit")} {visible ? formatMoney(profit, currency, true) : "***"}</b>
      <b className={visible ? profitClass(returnRate) : "neutral"}>{t("card.positionReturn")} {visible ? formatPercent(returnRate) : "***"}</b>
      <span>{t("card.positionOpen")}</span>
      <b className={visible ? profitClass(cumulativeProfit) : "neutral"}>{t("card.positionTotalProfit")} {visible ? formatMoney(cumulativeProfit, currency, true) : "***"}</b>
    </div>
  );
}

function formatMoney(value: string | number | null, currency: string, signed = false): string {
  if (value === null || !Number.isFinite(Number(value))) return "--";
  const number = Number(value);
  const sign = number < 0 ? "-" : signed && number > 0 ? "+" : "";
  return `${sign}${currency}${Math.abs(number).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatQuantity(value: string): string {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 8 });
}

function formatPercent(value: number | null): string {
  if (value === null) return "--";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function profitClass(value: string | number | null): string {
  const number = Number(value);
  return value === null || number === 0 ? "neutral" : number > 0 ? "profit" : "loss";
}

function getOpenComparedClass(value: number | null, open: number | null): string | undefined {
  if (value === null || open === null || value === open) {
    return undefined;
  }

  return value > open ? "detail-up" : "detail-down";
}
