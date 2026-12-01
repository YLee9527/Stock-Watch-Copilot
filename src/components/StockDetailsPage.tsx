import { useState, type ReactNode } from "react";
import type { NormalizedQuote, StockCard } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";
import { HeaderIconButton } from "./HeaderIconButton";
import { StockPage } from "./StockPage";
import { StockFinancialsPanel } from "./StockFinancialsPanel";
import { toAshareInstrumentId } from "../services/market/securityIdentity";

export function StockDetailsPage({ card, quote, refreshing, onBack, onRefresh, financialAiAvailable, children }: {
  card: StockCard;
  quote?: NormalizedQuote;
  refreshing: boolean;
  onBack: () => void;
  onRefresh: () => void;
  financialAiAvailable: boolean;
  children: ReactNode;
}) {
  const { t, language } = useI18n();
  const [showFinancials, setShowFinancials] = useState(false);
  const instrument = toAshareInstrumentId(card);
  const chinese = language === "zh-CN";
  const direction = (quote?.changePercent ?? 0) > 0 ? "up" : (quote?.changePercent ?? 0) < 0 ? "down" : "";
  const metrics = [
    [t("detail.open"), formatPrice(quote?.open ?? null)],
    [t("detail.high"), formatPrice(quote?.high ?? null)],
    [t("detail.low"), formatPrice(quote?.low ?? null)],
    [t("detail.volume"), formatNumber(quote?.volume ?? null)],
    [t("detail.turnoverAmount"), formatNumber(quote?.turnoverAmount ?? null)],
    [t("detail.previousClose"), formatPrice(quote?.previousClose ?? null)],
    [t("detail.plannedBuy"), formatPrice(card.plannedBuyPrice)],
    [t("detail.plannedSell"), formatPrice(card.plannedSellPrice)]
  ];
  const metadata = [
    [t("detail.currency"), quote?.currency ?? "--"],
    [t("detail.tradingTime"), formatTradingTime(quote)],
    [t("detail.quoteProvider"), formatMarketProviderName(quote?.quoteProviderId)],
    [t("detail.status"), quote?.status ?? "--"],
    [t("detail.updatedAt"), formatTime(quote?.updatedAt)]
  ];
  return (
    <StockPage card={card} quote={quote} title={t("dialog.detailsTitle")} className="stock-detail-page" onBack={onBack} actions={
      <HeaderIconButton icon="refresh" label={t("detail.informationRefresh")} onClick={onRefresh} disabled={refreshing} />
    }>
      <div className={`stock-detail-content${instrument ? " stock-detail-with-financials" : ""}`}>
        <section className="detail-quote-summary" aria-label={t("detail.quoteInformation")}>
          <div className={`detail-quote-price ${direction}`}>
            <strong>{formatPrice(quote?.price ?? null)}</strong>
            {quote?.changeAmount != null && <span>{formatSignedPrice(quote.changeAmount)}</span>}
            {quote?.changePercent != null && <span>{formatChangePercent(quote.changePercent)}</span>}
          </div>
          <dl className="detail-quote-metrics">
            {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <dl className="detail-quote-metadata">
            {metadata.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </section>
        {instrument && <div className="stock-detail-sections stock-finance-segments" role="group" aria-label={chinese ? "个股详情视图" : "Stock detail view"}>
          <button type="button" aria-pressed={!showFinancials} onClick={() => setShowFinancials(false)}>{chinese ? "行情与技术" : "Quote and technicals"}</button>
          <button type="button" aria-pressed={showFinancials} onClick={() => setShowFinancials(true)}>{chinese ? "财务" : "Financials"}</button>
        </div>}
        {showFinancials && instrument ? <StockFinancialsPanel card={card} instrument={instrument} chinese={chinese} aiAvailable={financialAiAvailable} /> : children}
      </div>
    </StockPage>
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
