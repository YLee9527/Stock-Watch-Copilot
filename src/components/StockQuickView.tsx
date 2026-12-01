import { useEffect, useState, type MouseEvent } from "react";
import type { NormalizedQuote, StockCard } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { computeStockCardStatus, statusLabel } from "../services/status/stockStatus";
import { StorageService } from "../services/storage/StorageService";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";
import { CardAlertIcons } from "./CardAlertIcons";
import { HeaderIconButton } from "./HeaderIconButton";
import { StockSparkline } from "./StockSparkline";

type Props = {
  card: StockCard;
  quote?: NormalizedQuote;
  nearPriceThreshold: number;
  storage: StorageService;
  onClose: () => void;
  onDetails: () => void;
  onMore: (event: MouseEvent<HTMLButtonElement>) => void;
};

export function StockQuickView({ card, quote, nearPriceThreshold, storage, onClose, onDetails, onMore }: Props) {
  const { t, language } = useI18n();
  const zh = language === "zh-CN";
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void storage.loadStockTimeline(card.id, ["review_note"], null, 1).then(page => {
      if (active) setNote(String(page.items[0]?.detailParams.content ?? ""));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [card.id, storage]);
  const noteText = failed ? (zh ? "读取失败" : "Could not load note") : note === null
    ? (zh ? "读取中…" : "Loading…") : note || (zh ? "暂无复盘笔记" : "No review notes");
  const status = computeStockCardStatus(card, quote, nearPriceThreshold);
  const highClass = getOpenComparedClass(quote?.high ?? null, quote?.open ?? null);
  const lowClass = getOpenComparedClass(quote?.low ?? null, quote?.open ?? null);
  const change = quote?.changePercent ?? 0;
  return (
    <aside id="stock-quick-view" className="stock-quick-view" aria-labelledby="quick-view-title">
      <header><HeaderIconButton icon="back" label={zh ? "收起股票速览" : "Close stock overview"} onClick={onClose} />
        <span>{zh ? "股票速览" : "Stock overview"}</span>
      </header>
      <section>
        <small>{card.market} {card.symbol}</small>
        <h2 id="quick-view-title">{quote?.name ?? card.name}</h2>
        <div className="quick-view-price"><strong>{formatPrice(quote?.price ?? null)}</strong>
          <span className={change > 0 ? "up" : change < 0 ? "down" : "flat"}>{formatChangePercent(quote?.changePercent ?? null)}</span>
        </div>
        <StockSparkline stock={card} quote={quote} />
        <div className="quick-view-actions"><button type="button" className="primary-btn" onClick={onDetails}>{t("context.details")}</button>
          <button type="button" className="secondary-btn" aria-haspopup="menu" aria-label={zh ? "更多卡片操作" : "More card actions"} onClick={onMore}>⋯</button>
        </div>
      </section>
      <section><h3>{zh ? "观察记录" : "Notes"}</h3><p>{noteText}</p></section>
      <section><h3>{zh ? "行情与提醒" : "Quote and alerts"} <CardAlertIcons card={card} /></h3>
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
      </section>
    </aside>
  );
}

function getOpenComparedClass(value: number | null, open: number | null): string | undefined {
  if (value === null || open === null || value === open) {
    return undefined;
  }

  return value > open ? "detail-up" : "detail-down";
}
