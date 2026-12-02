import { HeaderIconButton } from "./HeaderIconButton";
import { useContext } from "react";
import { FinancialVisibilityContext } from "./FinancialVisibilityContext";
import { useI18n } from "../services/i18n/useI18n";
import { formatProfitTotal, type ProfitTotal } from "../services/board/portfolioProfit";

type ToolbarProps = {
  cardCount: number;
  onEnterZen?: () => void;
  zenPending?: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onCreateLane: () => void;
  onAddStock: () => void;
  calendarOpen: boolean;
  onToggleCalendar: () => void;
  onRefresh: () => void;
  profitTotals: ProfitTotal[];
  onToggleProfit: () => void;
};

export function Toolbar({
  cardCount,
  onEnterZen,
  zenPending,
  query,
  onQueryChange,
  onCreateLane,
  onAddStock,
  calendarOpen,
  onToggleCalendar,
  onRefresh,
  profitTotals,
  onToggleProfit
}: ToolbarProps) {
  const { t, language } = useI18n();
  const profitVisible = useContext(FinancialVisibilityContext);

  return (
    <section className="toolbar" aria-label={t("toolbar.aria")}>
      <div className="board-search-group">
        {!calendarOpen && (
          <div className="board-heading">
            <h1>{language === "zh-CN" ? "自选看板" : "Watchlist"}</h1>
            <small>{language === "zh-CN" ? `${cardCount} 只股票` : `${cardCount} ${cardCount === 1 ? "stock" : "stocks"}`}</small>
          </div>
        )}
        <label className="search">
          <input
            value={query}
            type="search"
            placeholder={t("toolbar.searchPlaceholder")}
            autoComplete="off"
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </label>
      </div>
      <div className="portfolio-profit" aria-label={t("card.positionTotalProfit")}>
        <span className="portfolio-profit-label">{t("card.positionTotalProfit")}</span>
        <div className="portfolio-profit-values">
          {profitVisible ? profitTotals.map(total => <strong key={total.currency}
            className={total.cents === null || total.cents === 0n ? "neutral" : total.cents > 0n ? "up" : "down"}
          >{formatProfitTotal(total, language)}</strong>) : <strong className="neutral">***</strong>}
        </div>
        <HeaderIconButton icon={profitVisible ? "eye" : "eyeOff"} label={t(profitVisible ? "toolbar.hideProfit" : "toolbar.showProfit")}
          pressed={profitVisible} onClick={onToggleProfit} />
      </div>
      <div className="toolbar-actions">
        <button className="secondary-btn" type="button" onClick={onCreateLane}>
          {t("toolbar.addLane")}
        </button>
        <button className="primary-btn" type="button" onClick={onAddStock}>
          {t("lane.addStock")}
        </button>
        <HeaderIconButton icon="calendar" label={t("calendar.title")} pressed={calendarOpen} onClick={onToggleCalendar} />
        {onEnterZen && <HeaderIconButton icon="expand" className="zen-enter" label={t("zen.enter")} onClick={onEnterZen} disabled={zenPending} />}
        <HeaderIconButton icon="refresh" label={t("titlebar.refresh")} onClick={onRefresh} />
      </div>
    </section>
  );
}
