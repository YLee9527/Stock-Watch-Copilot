import { createContext, useContext } from "react";
import type { StockCard, TechnicalAlertSubscription } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { technicalConditionDescription, technicalConditionName, technicalIntervalName } from "../services/technical/TechnicalAlertPresenter";
import { formatPrice } from "../utils/format";
export const CardAlertsContext = createContext<TechnicalAlertSubscription[]>([]);
export function CardAlertIcons({ card }: { card: StockCard }) {
  const { language } = useI18n();
  const zh = language === "zh-CN";
  const subscriptions = useContext(CardAlertsContext).filter(item => item.stockCardId === card.id && item.enabled);
  const alerts: { kind: string; text: string }[] = [];
  if (card.plannedBuyPrice !== null) alerts.push({ kind: "buy", text: `${zh ? "买入提醒" : "Buy alert"}: ${formatPrice(card.plannedBuyPrice)}${card.plannedBuyQuantity ? ` · ${card.plannedBuyQuantity} ${zh ? "股" : "shares"}` : ""}` });
  if (card.plannedSellPrice !== null) alerts.push({ kind: "sell", text: `${zh ? "卖出提醒" : "Sell alert"}: ${formatPrice(card.plannedSellPrice)}${card.plannedSellQuantity ? ` · ${card.plannedSellQuantity} ${zh ? "股" : "shares"}` : ""}` });
  if (subscriptions.length) alerts.push({ kind: "technical", text: `${zh ? "技术提醒" : "Technical alerts"} (${subscriptions.length})\n${subscriptions.map(({ currentRevision: r }) => `${technicalIntervalName(r.interval, language)} · ${technicalConditionName(r.condition.kind, language)}: ${technicalConditionDescription(r.condition, language)}`).join("\n")}` });
  if (!alerts.length) return null;
  return <span className="card-alert-icons" aria-label={zh ? "已设置提醒" : "Configured alerts"}>{alerts.map(alert => <span key={alert.kind} className={`card-alert-icon ${alert.kind}`} title={alert.text} aria-label={alert.text} tabIndex={0} onClick={event => event.stopPropagation()}>
    <svg viewBox="0 0 20 20" aria-hidden="true">{alert.kind === "technical" ? <><path d="M3 15V5m0 10h14" /><path d="m5 12 4-5 3 3 5-6" /></> : <><path d="M4 16h12M10 3v9" /><path d={alert.kind === "buy" ? "m6 8 4 4 4-4" : "m6 7 4-4 4 4"} /></>}</svg>
  </span>)}</span>;
}
