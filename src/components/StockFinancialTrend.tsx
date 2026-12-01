import { useState, type CSSProperties, type ReactNode } from "react";
import { financialAiInput } from "../services/financials/FinancialAi";
import { financialAmount, type FinancialReport } from "../services/financials/StockFinancials";
import { Select } from "./Select";
import { StockFinancialAiPanel } from "./StockFinancialAiPanel";

const quarterEnds = ["03-31", "06-30", "09-30", "12-31"];

const periods = [
  ["annual", "12-31", "annual", "完整年度", "Full years"],
  ["q1", "03-31", "quarter", "各年第一季度", "Q1 across years"],
  ["q2", "06-30", "quarter", "各年第二季度", "Q2 across years"],
  ["q3", "09-30", "quarter", "各年第三季度", "Q3 across years"],
  ["q4", "12-31", "quarter", "各年第四季度", "Q4 across years"],
  ["half", "06-30", "yearToDate", "各年前半年累计", "First half across years"],
  ["nine", "09-30", "yearToDate", "各年前三季度累计", "First nine months across years"]
] as const;

export function StockFinancialTrend({ reports, chinese, l, instrument, aiAvailable, originalLink }: {
  reports: FinancialReport[];
  chinese: boolean;
  l: (zh: string, en: string) => string;
  instrument: string;
  aiAvailable: boolean;
  originalLink: (end: string) => ReactNode;
}) {
  const [period, setPeriod] = useState("annual");
  const [quarterYear, setQuarterYear] = useState("");
  const [metric, setMetric] = useState<"revenue" | "netProfit">("revenue");
  const withinYear = period === "yearQuarters";
  const [, suffix, crossYearBasis, periodZh, periodEn] = periods.find(([value]) => value === period) ?? periods[0];
  const basis = withinYear ? "quarter" : crossYearBasis;
  const reportingYears = [...new Set(reports.map(({ end }) => end.slice(0, 4)))];
  const selectedYear = reportingYears.includes(quarterYear) ? quarterYear : reportingYears[0];
  const years = reports.filter(({ end }) => end.endsWith(suffix)).map(({ end }) => Number(end.slice(0, 4)));
  const last = years[0];
  const first = Math.max(last - 7, years.at(-1) ?? last);
  const ends = withinYear
    ? quarterEnds.map(quarterEnd => `${selectedYear}-${quarterEnd}`)
    : years.length ? Array.from({ length: last - first + 1 }, (_, index) => `${first + index}-${suffix}`) : [];
  const values = ends.map((end, index) => {
    const report = reports.find(item => item.end === end);
    const amount = financialAmount(reports, report, metric, basis === "quarter");
    return { end, label: withinYear ? `Q${index + 1}` : end.slice(0, 4), value: amount === null ? null : amount / 1e10 };
  });
  const high = Math.max(0, ...values.map(({ value }) => value ?? 0));
  const low = Math.min(0, ...values.map(({ value }) => value ?? 0));
  const rawStep = (high - low || 1) / 4;
  const order = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find(tick => tick * order >= rawStep) ?? 10) * order;
  const firstTick = Math.floor(low / step);
  const lastTick = Math.max(firstTick + 1, Math.ceil(high / step));
  const span = (lastTick - firstTick) * step;
  const position = (value: number) => ((lastTick * step - value) / span) * 100;
  const unit = l("亿元", "CNY 100m");
  const format = new Intl.NumberFormat(chinese ? "zh-CN" : "en", { maximumFractionDigits: 2 });
  const asAmount = new Intl.NumberFormat(chinese ? "zh-CN" : "en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lastPopulated = values.filter(({ value }) => value !== null).at(-1)?.end;
  const metricName = metric === "revenue" ? l("营业收入", "Revenue") : l("归母净利润", "Net profit");
  const input = financialAiInput(reports, ends, withinYear ? "yearQuarters" : "trend", basis);
  const caption = withinYear
    ? `${selectedYear} · ${l("各季度", "Quarter by quarter")}`
    : `${years.length ? `${first === last ? last : `${first}–${last}`} · ` : ""}${l(periodZh, periodEn)}`;

  return <>
    <section className="stock-finance-panel stock-finance-trend" aria-label={l("指标趋势", "Financial trends")}>
      <header className="stock-finance-heading">
        <div>
          <h3>{metricName}</h3>
          <p>{caption} · {unit}</p>
        </div>
        <div className="stock-finance-controls">
          <span className="stock-finance-field">
            <span>{l("对比期间", "Comparison period")}</span>
            <Select aria-label={l("对比期间", "Comparison period")} value={period} onChange={event => setPeriod(event.target.value)}>
              <option value="yearQuarters">{l("同年各季度", "Quarters within a year")}</option>
              {periods.map(([value, , , zh, en]) => <option key={value} value={value}>{l(zh, en)}</option>)}
            </Select>
          </span>
          {withinYear && <span className="stock-finance-field">
            <span>{l("年份", "Year")}</span>
            <Select aria-label={l("年份", "Year")} value={selectedYear} onChange={event => setQuarterYear(event.target.value)}>
              {reportingYears.map(year => <option key={year} value={year}>{year}</option>)}
            </Select>
          </span>}
          <div role="group" aria-label={l("趋势指标", "Trend metric")} className="stock-finance-segments">
            <button type="button" aria-pressed={metric === "revenue"} onClick={() => setMetric("revenue")}>{l("营收", "Revenue")}</button>
            <button type="button" aria-pressed={metric === "netProfit"} onClick={() => setMetric("netProfit")}>{l("归母净利润", "Net profit")}</button>
          </div>
        </div>
      </header>
      {(withinYear || values.some(({ value }) => value !== null)) ? <div className="stock-finance-chart-scroll">
        <div className="stock-finance-chart" style={{ "--finance-years": values.length, "--finance-year-offset": low < 0 ? "22px" : "11px" } as CSSProperties}>
          <div className="stock-finance-chart-axis" aria-hidden="true">
            {Array.from({ length: lastTick - firstTick + 1 }, (_, index) => {
              const tick = lastTick - index;
              return <span key={tick} className={tick === 0 ? "stock-finance-zero" : undefined} style={{ top: `${position(tick * step)}%` }}><small>{format.format(tick * step)}</small></span>;
            })}
          </div>
          <ul className="stock-finance-chart-values">
            {values.map(({ end, label, value }) => <li key={end}>
              {value === null ? <span className="stock-finance-no-point" style={{ top: `${position(0)}%` }}>—</span> :
                <div className="stock-finance-bar" data-negative={value < 0} data-selected={end === lastPopulated}
                  style={{ top: `${position(Math.max(0, value))}%`, height: `${Math.abs(value) / span * 100}%` }}>
                  <strong>{asAmount.format(value)}</strong>
                </div>}
              <span className="stock-finance-chart-year">{label}</span>
            </li>)}
          </ul>
        </div>
      </div> : <p className="stock-finance-trend-empty">{l("所选范围内没有可用的指标数据。", "No values are available for this range.")}</p>}
    </section>
    <StockFinancialAiPanel instrument={instrument} chinese={chinese} available={aiAvailable} input={input} scope="trend" sourceLink={originalLink} />
  </>;
}
