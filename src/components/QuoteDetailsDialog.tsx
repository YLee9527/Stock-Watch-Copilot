import type { ReactNode } from "react";
import type { NormalizedQuote, StockCard } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";

export function QuoteDetailsDialog({ card, quote, onClose, children }: {
  card?: StockCard;
  quote?: NormalizedQuote;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  if (!card) return null;
  const rows = [
    [t("detail.name"), quote?.name ?? card.name],
    [t("detail.market"), card.market],
    [t("detail.symbol"), card.symbol],
    [t("detail.price"), formatPrice(quote?.price ?? null)],
    [t("detail.changeAmount"), formatSignedPrice(quote?.changeAmount ?? null)],
    [t("detail.changePercent"), formatChangePercent(quote?.changePercent ?? null)],
    [t("detail.open"), formatPrice(quote?.open ?? null)],
    [t("detail.previousClose"), formatPrice(quote?.previousClose ?? null)],
    [t("detail.high"), formatPrice(quote?.high ?? null)],
    [t("detail.low"), formatPrice(quote?.low ?? null)],
    [t("detail.volume"), formatNumber(quote?.volume ?? null)],
    [t("detail.turnoverAmount"), formatNumber(quote?.turnoverAmount ?? null)],
    [t("detail.currency"), quote?.currency ?? "--"],
    [t("detail.tradingTime"), formatTradingTime(quote)],
    [t("detail.quoteProvider"), formatMarketProviderName(quote?.quoteProviderId)],
    [t("detail.status"), quote?.status ?? "--"],
    [t("detail.updatedAt"), formatTime(quote?.updatedAt)],
    [t("detail.plannedBuy"), formatPrice(card.plannedBuyPrice)],
    [t("detail.plannedSell"), formatPrice(card.plannedSellPrice)]
  ];
  return (
    <div className="dialog-backdrop detail-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog detail-dialog" role="dialog" aria-modal="true" aria-label={t("dialog.detailsTitle")} onClick={(event) => event.stopPropagation()}>
        <header className="detail-dialog-header">
          <div>
            <h3>{quote?.name ?? card.name}</h3>
            <p>{card.market} {card.symbol}</p>
          </div>
          <button className="ghost-btn detail-close" type="button" onClick={onClose} aria-label={t("dialog.close")}>×</button>
        </header>
        {children}
        <section className="detail-info-section">
          <h4>{t("detail.quoteInformation")}</h4>
          <div className="detail-grid">
            {rows.map(([label, value]) => (
              <div className="detail-row" key={label}>
                <span>{label}</span>
                <b>{value}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function formatSignedPrice(value: number | null): string {
  if (value === null) return "--";
  return `${value > 0 ? "+" : ""}${formatPrice(value)}`;
}

function formatNumber(value: number | null): string {
  return value === null ? "--" : new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);
}

function formatTradingTime(quote?: NormalizedQuote): string {
  if (!quote?.tradingDate && !quote?.tradingTime) return "--";
  return [quote.tradingDate, quote.tradingTime].filter(Boolean).join(" ");
}
