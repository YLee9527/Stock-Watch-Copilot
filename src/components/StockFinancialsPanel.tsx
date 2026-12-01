import { useEffect, useState, type CSSProperties } from "react";
import type { StockCard } from "../types/domain";
import { financialAmount, financialStatements, grossMarginPercent } from "../services/financials/StockFinancials";
import { eastmoneyFinancialSource, loadEastmoneyFinancials, type FinancialSnapshot } from "../services/financials/EastmoneyFinancials";
import { openValidatedExternalUrl } from "../services/information/externalUrl";
import { canUseTauriTransport } from "../services/market/marketTransport";
import { financialAiInput } from "../services/financials/FinancialAi";
import { StockFinancialAiPanel } from "./StockFinancialAiPanel";
import "./stockFinancials.css";

const labels = {
  revenue: ["营业收入", "Revenue"],
  cost: ["营业成本", "Cost of revenue"],
  netProfit: ["归母净利润", "Net profit attributable to owners"],
  assets: ["总资产", "Total assets"],
  liabilities: ["总负债", "Total liabilities"],
  equity: ["股东权益合计", "Total equity"],
  operatingCashFlow: ["经营活动现金流净额", "Operating cash flow"],
  investingCashFlow: ["投资活动现金流净额", "Investing cash flow"],
  financingCashFlow: ["筹资活动现金流净额", "Financing cash flow"]
} as const;

const statements = {
  income: ["利润表", "Income statement"],
  balance: ["资产负债表", "Balance sheet"],
  cash: ["现金流量表", "Cash flow statement"]
} as const;

export function StockFinancialsPanel({ card, instrument, chinese, aiAvailable }: {
  card: StockCard;
  instrument: string;
  chinese: boolean;
  aiAvailable: boolean;
}) {
  const l = (zh: string, en: string) => chinese ? zh : en;
  const [snapshot, setSnapshot] = useState<FinancialSnapshot>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sourceError, setSourceError] = useState(false);
  const reports = snapshot?.reports ?? [];

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    void loadEastmoneyFinancials(instrument, refresh > 0)
      .then(result => { if (active) setSnapshot(result); })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [instrument, refresh]);
  const [period, setPeriod] = useState("");
  const [singleQuarter, setSingleQuarter] = useState(false);
  const [fullYears, setFullYears] = useState(false);
  const [metric, setMetric] = useState<"revenue" | "netProfit">("revenue");
  const [statement, setStatement] = useState<keyof typeof statements>("income");
  const selected = reports.find(({ end }) => end === period) ?? reports[0];
  const year = Number(selected?.end.slice(0, 4));
  const suffix = selected?.end.slice(5);
  const prior = reports.find(({ end }) => end === `${year - 1}-${suffix}`);
  const trendSuffix = fullYears ? "12-31" : suffix;
  const availableYears = reports.filter(({ end }) => end.slice(5) === trendSuffix).map(({ end }) => Number(end.slice(0, 4)));
  const firstYear = Math.max((availableYears[0] ?? 0) - 7, availableYears.at(-1) ?? 0);
  const points = availableYears.length ? Array.from({ length: availableYears[0] - firstYear + 1 }, (_, index) => {
    const pointYear = firstYear + index;
    const report = reports.find(({ end }) => end === `${pointYear}-${trendSuffix}`);
    return { year: pointYear, value: financialAmount(reports, report, metric, !fullYears && singleQuarter) };
  }) : [];
  const highest = Math.max(0, ...points.map(({ value }) => value ?? 0));
  const lowest = Math.min(0, ...points.map(({ value }) => value ?? 0));
  const range = highest - lowest || 1;
  const zero = highest / range * 100;

  const formatter = new Intl.NumberFormat(chinese ? "zh-CN" : "en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amountText = (amount: number | null) => amount === null ? "—" : formatter.format(amount / 1e10);
  const revenue = financialAmount(reports, selected, "revenue", singleQuarter);
  const cost = financialAmount(reports, selected, "cost", singleQuarter);
  const grossMargin = grossMarginPercent(revenue, cost);
  const margin = grossMargin === null ? "—" : formatter.format(grossMargin) + "%";
  const basis = singleQuarter ? "quarter" : "yearToDate";
  const reportAiInput = selected
    ? financialAiInput(reports, prior ? [prior.end, selected.end] : [selected.end], "report", basis)
    : null;
  const trendAiInput = financialAiInput(reports, points.map(({ year }) => `${year}-${trendSuffix}`), "trend", fullYears ? "annual" : basis);
  const unit = l("亿元", "CNY 100m");
  const original = selected && snapshot?.originalReports[selected.end];
  const notices = card.market === "SH" || card.market === "SZ"
    ? `https://data.eastmoney.com/notices/stock/${instrument.slice(-6)}.html`
    : "https://www.bse.cn/";

  function sourceLink(href: string, text: string) {
    return <a className="ghost-btn" href={href} target="_blank" rel="noreferrer" onClick={(event) => {
      if (!canUseTauriTransport()) return;
      event.preventDefault();
      setSourceError(false);
      void openValidatedExternalUrl(href).then(opened => setSourceError(!opened)).catch(() => setSourceError(true));
    }}>{text} ↗</a>;
  }

  const month = Number(selected?.end.slice(5, 7));
  const startMonth = singleQuarter ? String(month - 2).padStart(2, "0") : "01";
  const from = `${year}-${startMonth}-01`;

  return <section className="stock-financials" aria-label={l("财务数据", "Financial data")}>
    <header className="stock-finance-heading">
      <div><h2>{l("财务概览", "Financial overview")}</h2>
        {selected && <p>{l("统计区间", "Period")} {from} – {selected.end}</p>}
        <p>{l("数据来源：东方财富", "Source: Eastmoney")}</p>
      </div>
      <div className="stock-finance-controls">
        {sourceLink(eastmoneyFinancialSource(instrument), l("查看东方财富", "View on Eastmoney"))}
        {original ? sourceLink(original, l("财报原文", "Original filing")) : sourceLink(notices, l("公开公告", "Public filings"))}
        <button type="button" className="ghost-btn" disabled={loading} onClick={() => setRefresh(count => count + 1)}>{l("刷新财务数据", "Refresh financials")}</button>
      </div>
    </header>
    {loading && <p role="status">{l("正在读取东方财富财报…", "Loading financial statements from Eastmoney…")}</p>}
    {sourceError && <p role="alert" className="stock-finance-error">{l("无法打开来源链接。", "Could not open the source link.")}</p>}
    {snapshot?.stale.length ? <p role="status" className="stock-finance-error">
      {l("刷新失败，以下报表显示上次取到的数据：", "Refresh failed. Showing saved data for: ")}
      {snapshot.stale.map(kind => l(statements[kind][0], statements[kind][1])).join(l("、", ", "))}
    </p> : null}
    {snapshot?.unavailable.length ? <p role="alert" className="stock-finance-error">
      {l("暂时无法读取：", "Currently unavailable: ")}
      {snapshot.unavailable.map(kind => l(statements[kind][0], statements[kind][1])).join(l("、", ", "))}
    </p> : null}
    {loadError && <p role="alert" className="stock-finance-error">{l("读取财报失败，请刷新重试。", "Could not load financial reports. Refresh to retry.")}</p>}
    {!loading && !selected && !loadError && !snapshot?.unavailable.length && <p role="status">{l("东方财富暂无该证券的人民币财报。", "Eastmoney has no CNY financial statements for this security.")}</p>}
    {selected && <>
      <div className="stock-finance-controls">
        <label>{l("报告期", "Report period")} <select value={selected.end} onChange={(event) => setPeriod(event.target.value)}>
          {reports.map(({ end }) => <option key={end}>{end}</option>)}
        </select></label>
        <div role="group" aria-label={l("统计口径", "Measurement period")} className="stock-finance-segments">
          <button type="button" aria-pressed={!singleQuarter} onClick={() => setSingleQuarter(false)}>{l("年内累计", "Year to date")}</button>
          <button type="button" aria-pressed={singleQuarter} onClick={() => setSingleQuarter(true)}>{l("单季度", "Quarter only")}</button>
        </div>
      </div>
      <dl className="stock-finance-metrics">
        <div><dt>{l(...labels.revenue)}</dt><dd>{amountText(revenue)} <small>{unit}</small></dd></div>
        <div><dt>{l(...labels.netProfit)}</dt><dd>{amountText(financialAmount(reports, selected, "netProfit", singleQuarter))} <small>{unit}</small></dd></div>
        <div><dt>{l("毛利率", "Gross margin")}</dt><dd>{margin}</dd></div>
        <div><dt>{l(...labels.operatingCashFlow)}</dt><dd>{amountText(financialAmount(reports, selected, "operatingCashFlow", singleQuarter))} <small>{unit}</small></dd></div>
      </dl>
      <section className="stock-finance-panel" aria-label={l("指标趋势", "Financial trends")}>
        <header className="stock-finance-heading">
          <div><h3>{l("指标趋势", "Financial trends")}</h3><p>{fullYears ? l("完整会计年度", "Full fiscal years") : l(singleQuarter ? "历年同一季度" : "历年同期累计", singleQuarter ? "Same quarter across years" : "Same year-to-date period across years")} · {unit}</p></div>
          <div className="stock-finance-controls">
            <div role="group" aria-label={l("趋势范围", "Trend range")} className="stock-finance-segments">
              <button type="button" aria-pressed={!fullYears} onClick={() => setFullYears(false)}>{l("历年同期", "Comparable periods")}</button>
              <button type="button" aria-pressed={fullYears} onClick={() => setFullYears(true)}>{l("完整年度", "Full years")}</button>
            </div>
            <div role="group" aria-label={l("趋势指标", "Trend metric")} className="stock-finance-segments">
              <button type="button" aria-pressed={metric === "revenue"} onClick={() => setMetric("revenue")}>{l("营收", "Revenue")}</button>
              <button type="button" aria-pressed={metric === "netProfit"} onClick={() => setMetric("netProfit")}>{l("归母净利润", "Net profit")}</button>
            </div>
          </div>
        </header>
        {points.some(point => point.value !== null) ? <ul className="stock-finance-chart">
          {points.map(({ year: pointYear, value }) => <li key={pointYear}>
            <strong>{amountText(value)}</strong>
            <div className="stock-finance-plot" aria-hidden="true" style={{ "--finance-zero": `${zero}%` } as CSSProperties}>
              {value !== null && <span data-selected={!fullYears && pointYear === year} style={{
                top: `${value >= 0 ? (highest - value) / range * 100 : zero}%`,
                height: `${Math.abs(value) / range * 100}%`
              }} />}
            </div>
            <span>{pointYear}</span>
          </li>)}
        </ul> : <p>{l("所选范围内没有可用的指标数据。", "No values are available for this range.")}</p>}
      </section>
      <StockFinancialAiPanel instrument={instrument} chinese={chinese} available={aiAvailable} report={reportAiInput} trend={trendAiInput}
        sourceLink={end => {
          const url = snapshot?.originalReports[end];
          return url ? sourceLink(url, l("财报原文", "Original filing")) : null;
        }} />
      <section className="stock-finance-panel" aria-label={l("三大报表", "Financial statements")}>
        <header className="stock-finance-heading"><h3>{l("三大报表", "Financial statements")}</h3><p>{statement === "balance" && l("期末余额 · ", "Period-end balances · ")}{unit}</p></header>
        <div role="group" aria-label={l("报表类型", "Statement type")} className="stock-finance-segments">
          {(Object.keys(statements) as (keyof typeof statements)[]).map((type) =>
            <button key={type} type="button" aria-pressed={statement === type} onClick={() => setStatement(type)}>{l(statements[type][0], statements[type][1])}</button>)}
        </div>
        <table>
          <thead><tr><th scope="col">{l("财务科目", "Financial line item")}</th><th scope="col">{selected.end}</th><th scope="col">{year - 1}-{suffix}</th></tr></thead>
          <tbody>{financialStatements[statement].map((item) =>
            <tr key={item}><th scope="row">{l(labels[item][0], labels[item][1])}</th>
              <td>{amountText(financialAmount(reports, selected, item, singleQuarter))}</td>
              <td>{amountText(financialAmount(reports, prior, item, singleQuarter))}</td>
            </tr>)}</tbody>
        </table>
      </section>
    </>}
  </section>;
}
