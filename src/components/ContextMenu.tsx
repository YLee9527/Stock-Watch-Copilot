import type { ContextMenuState, StockCard } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { xueqiuDiscussionUrl } from "../services/information/xueqiuLinks";
import type { Translate } from "../services/i18n/I18nService";

type ContextMenuProps = {
  state: ContextMenuState;
  card: StockCard;
  fixedToScreen: boolean;
  onSetAlerts: () => void;
  onOpenTrading: () => void;
  onToggleFloatingWindow: () => void;
  onResearch?: () => void;
  onDetails: () => void;
  onStockPage: (page: "information" | "review" | "community") => void;
  onDelete: () => void;
};

export function ContextMenu({
  state,
  card,
  fixedToScreen,
  onSetAlerts,
  onOpenTrading,
  onToggleFloatingWindow,
  onResearch,
  onDetails,
  onStockPage,
  onDelete
}: ContextMenuProps) {
  const { t, language } = useI18n();

  return (
    <div
      className="context-menu"
      role="menu"
      aria-label={t("context.aria", { symbol: card.symbol })}
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
    >
      <button className="menu-item" type="button" role="menuitem" onClick={onDetails}>
        {t("context.details")}
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={() => onStockPage("information")}>
        {t("detail.information")}
      </button>
      {xueqiuDiscussionUrl(card) && (
        <button className="menu-item" type="button" role="menuitem" onClick={() => onStockPage("community")}>
          {t("detail.xueqiuCommunity")}
        </button>
      )}
      <div className="menu-separator" role="separator" />
      <button className="menu-item" type="button" role="menuitem" onClick={() => onStockPage("review")}>
        {t("detail.review")}
      </button>
      {onResearch && (
        <button className="menu-item" type="button" role="menuitem" onClick={onResearch}>
          {language === "zh-CN" ? "交给 Agent 研究" : "Research with Agent"}
        </button>
      )}
      <div className="menu-separator" role="separator" />
      <button className="menu-item" type="button" role="menuitem" onClick={onOpenTrading}>
        {t("context.trading")}
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={onSetAlerts}>
        {language === "zh-CN" ? "设置提醒" : "Set alerts"}
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={onToggleFloatingWindow}>
        {getFloatingWindowMenuLabel(fixedToScreen, t)}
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
