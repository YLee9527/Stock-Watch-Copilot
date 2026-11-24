import { useContext, useEffect, useMemo, useState } from "react";
import type { KLineSeries, MarketProviderSettings, NormalizedQuote, StockCard, StockTrade } from "../types/domain";
import { buildCalendar, buildCalendarYear, calendarBarLimit, calendarMonth, calendarStocks, earliestCalendarMonth, indexCalendarCharts, loadCalendarInputs } from "../services/board/profitCalendar";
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
  const [view, setView] = useState<"day" | "month">("day");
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
  const byMonth = view === "month";
  const firstVisibleMonth = byMonth ? firstMonth.slice(0, 4) + "-01" : firstMonth;
  const displayedMonth = month < firstVisibleMonth ? firstVisibleMonth : month > currentMonth ? currentMonth : month;
  const chartIndex = useMemo(() => indexCalendarCharts(stocks, charts), [stocks, charts]);
  // The minute bucket updates the current session without rebuilding the month every title-bar tick.
  const valuationMinute = Math.floor(now.getTime() / 60_000);
  const displayedYear = displayedMonth.slice(0, 4);
  const days = useMemo(() => byMonth ? [] : buildCalendar(displayedMonth, stocks, chartIndex, quotes, trades, new Date(valuationMinute * 60_000)),
    [byMonth, displayedMonth, stocks, chartIndex, quotes, trades, valuationMinute]);
  const months = useMemo(() => byMonth ? buildCalendarYear(displayedYear, stocks, chartIndex, quotes, trades, new Date(valuationMinute * 60_000)) : [],
    [byMonth, displayedYear, stocks, chartIndex, quotes, trades, valuationMinute]);
  const selectedMonth = months.find(entry => entry.month === displayedMonth);
  const calendarDate = new Date(displayedMonth + "-01T00:00:00Z");
  const firstColumn = calendarDate.getUTCDay() + 1;
  const monthLabel = new Intl.DateTimeFormat(language, { month: "long", year: "numeric", timeZone: "UTC" }).format(calendarDate);
  const yearLabel = new Intl.DateTimeFormat(language, { year: "numeric", timeZone: "UTC" }).format(calendarDate);
  const shortMonth = new Intl.DateTimeFormat(language, { month: "short", timeZone: "UTC" });
  const period = byMonth ? displayedYear : displayedMonth;
  const latestPeriod = byMonth ? currentMonth.slice(0, 4) : currentMonth;
  const earliestPeriod = byMonth ? firstMonth.slice(0, 4) : firstMonth;
  const step = byMonth ? 12 : 1;
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  const percent = new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2, signDisplay: "exceptZero" });
  const loading = loadingCharts || loadingTrades;
  const limited = [...charts.values(), ...trades.values()].some(entry => entry === null) ||
    [...days, ...months].some(period => period.totals.some(total => total.cents === null));
  const mock = [...charts.values()].some(series => series?.chartProviderId === "mock") || days.some(day => day.rows.some(row => row.mock)) || months.some(month => month.mock);

  return (
    <section className="profit-calendar" aria-labelledby="profit-calendar-title">
      <header className="profit-calendar-header">
        <HeaderIconButton icon="back" label={t("calendar.back")} onClick={onBack} />
        <div className="profit-calendar-heading">
          <h1 id="profit-calendar-title">{t("calendar.title")}</h1>
          <p>{t("calendar.method")}</p>
        </div>
        <div className="profit-calendar-views" role="group" aria-label={t("calendar.view")}>
          <button type="button" aria-pressed={!byMonth} onClick={() => setView("day")}>{t("calendar.byDay")}</button>
          <button type="button" aria-pressed={byMonth} onClick={() => setView("month")}>{t("calendar.byMonth")}</button>
        </div>
        <nav className="profit-calendar-nav" aria-label={t(byMonth ? "calendar.yearNavigation" : "calendar.navigation")}>
          <button className="secondary-btn" type="button" onClick={() => setMonth(currentMonth)} disabled={period === latestPeriod}>
            {t(byMonth ? "calendar.thisYear" : "calendar.thisMonth")}
          </button>
          <HeaderIconButton icon="previous" label={t(byMonth ? "calendar.previousYear" : "calendar.previous")} disabled={period <= earliestPeriod} onClick={() => setMonth(calendarMonth(displayedMonth, -step))} />
          <strong aria-live="polite">{byMonth ? yearLabel : monthLabel}</strong>
          <HeaderIconButton icon="next" label={t(byMonth ? "calendar.nextYear" : "calendar.next")} disabled={period >= latestPeriod} onClick={() => setMonth(calendarMonth(displayedMonth, step))} />
        </nav>
      </header>
      <div className="profit-calendar-status" role="status">
        {!stocks.length ? t("calendar.empty") : loading ? t("calendar.loading") : [limited && t("calendar.partial"), mock && t("calendar.mock")].filter(Boolean).join(" · ")}
      </div>
      <div className="profit-calendar-scroll" aria-busy={loading}>
        {byMonth ? <div className="profit-year">
          <div className="profit-year-months" role="group" aria-label={t("calendar.monthlyTotal")}>
            {months.map(entry => (
              <button type="button" className="profit-month" key={entry.month} aria-pressed={entry.month === displayedMonth}
                aria-current={entry.month === currentMonth ? "date" : undefined} disabled={entry.month > currentMonth}
                onClick={() => setMonth(entry.month)}>
                <time dateTime={entry.month}>{shortMonth.format(new Date(entry.month + "-01T00:00:00Z"))}</time>
                {loading && entry.month <= currentMonth ? <small>--</small> :
                  entry.totals.length ? entry.totals.map(total => (
                    <strong key={total.currency} className={showProfit ? direction(total.cents) : undefined}>
                      {showProfit ? formatProfitTotal(total, language) : "***"}
                    </strong>
                  )) : <small>{t(entry.month > currentMonth ? "calendar.futureMonth" : entry.month < firstMonth && stocks.length ? "calendar.unavailableMonth" : "calendar.emptyMonth")}</small>}
              </button>
            ))}
          </div>
          {selectedMonth && <section className="profit-month-details" aria-labelledby="profit-month-details-title">
            <header>
              <h2 id="profit-month-details-title">{monthLabel} · {t("calendar.monthDetails")}</h2>
              <button type="button" className="secondary-btn" disabled={displayedMonth < firstMonth} onClick={() => setView("day")}>{t("calendar.dailyDetails")}</button>
            </header>
            {selectedMonth.totals.length > 0 && <div className="profit-day-total">
              <small>{t("calendar.monthlyTotal")}</small>
              {!showProfit ? <strong>***</strong> : loading ? <strong>--</strong> :
                selectedMonth.totals.map(total => <strong className={direction(total.cents)} key={total.currency}>{formatProfitTotal(total, language)}</strong>)}
            </div>}
            {loading ? <p>{t("calendar.loading")}</p> : selectedMonth.rows.length === 0 ?
              <p>{t(selectedMonth.totals.length ? "calendar.partial" : displayedMonth < firstMonth && stocks.length ? "calendar.unavailableMonth" : "calendar.emptyMonth")}</p> :
              <ul className="profit-month-stocks">
                {selectedMonth.rows.map(({ stock: { key, card }, profit }) => {
                  const name = quotes.get(key)?.name || card.name;
                  return <li key={key}>
                    <span className="profit-stock-name" title={name}>{name}<small>{card.market} {card.symbol}</small></span>
                    <strong className={showProfit ? direction(profit.cents) : undefined}>{showProfit ? formatProfitTotal(profit, language) : "***"}</strong>
                  </li>;
                })}
              </ul>}
          </section>}
        </div> : <>
          <div className="profit-calendar-weekdays">
            {Array.from({ length: 7 }, (_, day) => <span key={day}>{weekday.format(Date.UTC(2024, 0, 7 + day))}</span>)}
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
        </>}
      </div>
    </section>
  );
}
