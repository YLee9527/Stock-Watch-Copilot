import type { ContextMenuState, StockCard } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import type { Translate } from "../services/i18n/I18nService";
import { formatPrice } from "../utils/format";

type ContextMenuProps = {
  state: ContextMenuState;
  card: StockCard;
  fixedToScreen: boolean;
  onSetBuyPrice: () => void;
  onSetSellPrice: () => void;
  onOpenTrading: () => void;
  onToggleFloatingWindow: () => void;
  onResearch?: () => void;
  onMove: () => void;
  onDetails: () => void;
  onDelete: () => void;
};

export function ContextMenu({
  state,
  card,
  fixedToScreen,
  onSetBuyPrice,
  onSetSellPrice,
  onOpenTrading,
  onToggleFloatingWindow,
  onResearch,
  onMove,
  onDetails,
  onDelete
}: ContextMenuProps) {
  const { t, language } = useI18n();
  const buyItem = getPlannedPriceMenuItem(card, "plannedBuyPrice", t);
  const sellItem = getPlannedPriceMenuItem(card, "plannedSellPrice", t);

  return (
    <div
      className="context-menu"
      role="menu"
      aria-label={t("context.aria", { symbol: card.symbol })}
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
    >
      <button className={`menu-item ${buyItem.className}`} type="button" role="menuitem" onClick={onSetBuyPrice}>
        {buyItem.label}
      </button>
      <button className={`menu-item ${sellItem.className}`} type="button" role="menuitem" onClick={onSetSellPrice}>
        {sellItem.label}
      </button>
      <div className="menu-separator" role="separator" />
      <button className="menu-item" type="button" role="menuitem" onClick={onOpenTrading}>
        {t("context.trading")}
      </button>
      <div className="menu-separator" role="separator" />
      <button className="menu-item" type="button" role="menuitem" onClick={onToggleFloatingWindow}>
        {getFloatingWindowMenuLabel(fixedToScreen, t)}
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={onMove}>
        {t("context.move")}
      </button>
      {onResearch && (
        <button className="menu-item" type="button" role="menuitem" onClick={onResearch}>
          {language === "zh-CN" ? "交给 Agent 研究" : "Research with Agent"}
        </button>
      )}
      <button className="menu-item" type="button" role="menuitem" onClick={onDetails}>
        {t("context.details")}
      </button>
      <div className="menu-separator" role="separator" />
      <button className="menu-item destructive" type="button" role="menuitem" onClick={onDelete}>
        {t("context.deleteStock")}
      </button>
    </div>
  );
}

export function getFloatingWindowMenuLabel(fixedToScreen: boolean, t: Translate): string {
  return t(fixedToScreen ? "context.unpinScreen" : "context.pinScreen");
}

export function getPlannedPriceMenuItem(
  card: Pick<StockCard, "plannedBuyPrice" | "plannedSellPrice">,
  field: "plannedBuyPrice" | "plannedSellPrice",
  t: Translate
): { label: string; className: string } {
  const value = card[field];
  const isBuy = field === "plannedBuyPrice";
  if (value === null) {
    return {
      label: t(isBuy ? "context.setBuy" : "context.setSell"),
      className: ""
    };
  }

  return {
    label: t(isBuy ? "context.currentBuy" : "context.currentSell", { price: formatPrice(value) }),
    className: isBuy ? "menu-item-buy" : "menu-item-sell"
  };
}
