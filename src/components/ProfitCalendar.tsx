import { useContext, useEffect, useMemo, useState } from "react";
import type { KLineSeries, MarketProviderSettings, NormalizedQuote, StockCard, StockTrade } from "../types/domain";
import { buildCalendar, calendarBarLimit, calendarMonth, calendarStocks, earliestCalendarMonth, indexCalendarCharts, loadCalendarInputs } from "../services/board/profitCalendar";
import { formatProfitTotal } from "../services/board/portfolioProfit";
import { useI18n } from "../services/i18n/useI18n";
import { getLocalDate } from "../services/market/barTime";
import { MarketDataService } from "../services/market/MarketDataService";
import { ProviderRegistry } from "../services/market/ProviderRegistry";
import { runtimeMarketSettings } from "../services/market/runtimeMarketSettings";
import { FinancialVisibilityContext } from "./FinancialVisibilityContext";
import { HeaderIconButton } from "./HeaderIconButton";
import "./profitCalendar.css";

type Props = {
  cards: StockCard[];
  quotes: ReadonlyMap<string, NormalizedQuote>;
  tradeCardIds: string[];
  loadTrades: (id: string) => Promise<StockTrade[]>;
  settings: MarketProviderSettings;
  refreshRevision: number;
  onBack: () => void;
};

function direction(value: number | bigint | null) {
  return value === null ? "" : value > 0 ? "up" : value < 0 ? "down" : "";
}

export function ProfitCalendar({ cards, quotes, tradeCardIds, loadTrades, settings, refreshRevision, onBack }: Props) {
  const { t, language } = useI18n();
  const showProfit = useContext(FinancialVisibilityContext);
  const now = new Date();
  const today = getLocalDate(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const currentMonth = calendarMonth(today);
  const [month, setMonth] = useState(currentMonth);
  const stocks = useMemo(() => {
    const traded = new Set(tradeCardIds);
    return calendarStocks(cards).filter(stock => stock.cardIds.some(id => traded.has(id)));
  }, [cards, tradeCardIds]);
  const [charts, setCharts] = useState<ReadonlyMap<string, KLineSeries | null>>(new Map());
  const [trades, setTrades] = useState<ReadonlyMap<string, StockTrade[] | null>>(new Map());
  const [loadingCharts, setLoadingCharts] = useState(true);
  const [loadingTrades, setLoadingTrades] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingCharts(true);
    const service = new MarketDataService(new ProviderRegistry(), runtimeMarketSettings(settings));
    const byKey = new Map(stocks.map(stock => [stock.key, stock.card]));
    void loadCalendarInputs([...byKey.keys()], async key => {
      const result = await service.loadChart(byKey.get(key)!, { kind: "kline", interval: "1d", limit: calendarBarLimit });
      return result.series?.kind === "kline" && result.series.points.length ? result.series : null;
    }, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setCharts(result);
      setLoadingCharts(false);
    });
    return () => controller.abort();
  }, [stocks, settings, refreshRevision, today]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingTrades(true);
    void loadCalendarInputs(tradeCardIds, loadTrades, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setTrades(result);
      setLoadingTrades(false);
    });
    return () => controller.abort();
  }, [tradeCardIds, loadTrades, refreshRevision]);

  const firstMonth = useMemo(() => earliestCalendarMonth(currentMonth, charts, trades, stocks), [currentMonth, charts, trades, stocks]);
  const displayedMonth = month < firstMonth ? firstMonth : month > currentMonth ? currentMonth : month;
  const chartIndex = useMemo(() => indexCalendarCharts(stocks, charts), [stocks, charts]);
  // The minute bucket updates the current session without rebuilding the month every title-bar tick.
  const valuationMinute = Math.floor(now.getTime() / 60_000);
  const days = useMemo(() => buildCalendar(displayedMonth, stocks, chartIndex, quotes, trades, new Date(valuationMinute * 60_000)),
    [displayedMonth, stocks, chartIndex, quotes, trades, valuationMinute]);
  const calendarDate = new Date(displayedMonth + "-01T00:00:00Z");
  const firstColumn = (calendarDate.getUTCDay() + 6) % 7 + 1;
  const monthLabel = new Intl.DateTimeFormat(language, { month: "long", year: "numeric", timeZone: "UTC" }).format(calendarDate);
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  const percent = new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2, signDisplay: "exceptZero" });
  const loading = loadingCharts || loadingTrades;
  const limited = [...charts.values(), ...trades.values()].some(entry => entry === null) ||
    days.some(day => day.totals.some(total => total.cents === null));
  const mock = [...charts.values()].some(series => series?.chartProviderId === "mock") || days.some(day => day.rows.some(row => row.mock));

  return (
    <section className="profit-calendar" aria-labelledby="profit-calendar-title">
      <header className="profit-calendar-header">
        <HeaderIconButton icon="back" label={t("calendar.back")} onClick={onBack} />
        <div className="profit-calendar-heading">
          <h1 id="profit-calendar-title">{t("calendar.title")}</h1>
          <p>{t("calendar.method")}</p>
        </div>
        <nav className="profit-calendar-nav" aria-label={t("calendar.navigation")}>
          <button className="secondary-btn" type="button" onClick={() => setMonth(currentMonth)} disabled={displayedMonth === currentMonth}>{t("calendar.thisMonth")}</button>
          <HeaderIconButton icon="previous" label={t("calendar.previous")} disabled={displayedMonth <= firstMonth} onClick={() => setMonth(calendarMonth(displayedMonth, -1))} />
          <strong aria-live="polite">{monthLabel}</strong>
          <HeaderIconButton icon="next" label={t("calendar.next")} disabled={displayedMonth >= currentMonth} onClick={() => setMonth(calendarMonth(displayedMonth, 1))} />
        </nav>
      </header>
      <div className="profit-calendar-status" role="status">
        {!stocks.length ? t("calendar.empty") : loading ? t("calendar.loading") : [limited && t("calendar.partial"), mock && t("calendar.mock")].filter(Boolean).join(" · ")}
      </div>
      <div className="profit-calendar-scroll" aria-busy={loading}>
        <div className="profit-calendar-weekdays">
          {Array.from({ length: 7 }, (_, day) => <span key={day}>{weekday.format(Date.UTC(2024, 0, day + 1))}</span>)}
        </div>
        <div className="profit-calendar-grid">
          {days.map((day, index) => (
            <article key={day.date} aria-label={day.date} className={`profit-day ${day.date === today ? "today" : ""}`} style={index === 0 ? { gridColumnStart: firstColumn } : undefined}>
              <header className="profit-day-date">
                <time dateTime={day.date} aria-current={day.date === today ? "date" : undefined}>{index + 1}</time>
                {day.date === today && <small>{t("calendar.today")}</small>}
              </header>
              {day.totals.length > 0 ? <>
                <div className="profit-day-total">
                  <small>{t("calendar.total")}</small>
                  {!showProfit ? <strong>***</strong> : loadingTrades ? <strong>--</strong> :
                    day.totals.map(total => <strong className={direction(total.cents)} key={total.currency}>{formatProfitTotal(total, language)}</strong>)}
                </div>
                {day.rows.length > 0 && <ul className="profit-day-stocks" tabIndex={day.rows.length > 4 ? 0 : undefined}>
                  {day.rows.map(({ stock, change, profit }) => {
                    const { card, key } = stock;
                    const name = quotes.get(key)?.name || card.name;
                    return <li key={key}>
                      <span className="profit-stock-name" title={name}>{name}<small>{card.market} {card.symbol}</small></span>
                      <span className="profit-stock-values">
                        <span className={direction(change)}>{change === null ? "--" : percent.format(change / 100)}</span>
                        <strong className={showProfit && !loadingTrades ? direction(profit.cents) : undefined}>
                          {!showProfit ? "***" : loadingTrades ? "--" : formatProfitTotal(profit, language)}
                        </strong>
                      </span>
                    </li>;
                  })}
                </ul>}
              </> : day.date <= today && !loading && <span className="profit-day-placeholder">{t(day.closed ? "calendar.closed" : "calendar.noData")}</span>}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
