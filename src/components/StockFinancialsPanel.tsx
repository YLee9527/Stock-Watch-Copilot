import { useEffect, useRef, useState, type ReactNode } from "react";
import type { StockCard } from "../types/domain";
import { financialAmount, financialStatements, grossMarginPercent, type FinancialMetric, type FinancialReport, type FinancialStatement } from "../services/financials/StockFinancials";
import { eastmoneyFinancialSource, loadEastmoneyFinancials, type FinancialSnapshot } from "../services/financials/EastmoneyFinancials";
import { openValidatedExternalUrl } from "../services/information/externalUrl";
import { canUseTauriTransport } from "../services/market/marketTransport";
import { financialAiInput } from "../services/financials/FinancialAi";
import { Select } from "./Select";
import { StockFinancialAiPanel } from "./StockFinancialAiPanel";
import { StockFinancialTrend } from "./StockFinancialTrend";
import "./stockFinancials.css";

type Translate = (zh: string, en: string) => string;
type FinancialView = "report" | "trend";

const labels = {
  revenue: ["营业收入", "Revenue"],
  cost: ["营业成本", "Cost of revenue"],
  netProfit: ["归母净利润", "Net profit attributable to owners"],
  assets: ["总资产", "Total assets"],
  liabilities: ["总负债", "Total liabilities"],
  equity: ["股东权益合计", "Total equity"],
  operatingCashFlow: ["经营现金流净额", "Operating cash flow"],
  investingCashFlow: ["投资活动现金流净额", "Investing cash flow"],
  financingCashFlow: ["筹资活动现金流净额", "Financing cash flow"]
} as const;

const statements = {
  income: ["利润表", "Income statement"],
  balance: ["资产负债表", "Balance sheet"],
  cash: ["现金流量表", "Cash flow statement"]
} as const;

const filingPeriods = {
  "03-31": ["一季报", "Q1"],
  "06-30": ["半年报", "Half year"],
  "09-30": ["三季报", "Q3"],
  "12-31": ["年报", "Annual report"]
} as const;

function FinancialBasisSwitch({ singleQuarter, onChange, l }: {
  singleQuarter: boolean;
  onChange: (singleQuarter: boolean) => void;
  l: Translate;
}) {
  return <div role="group" aria-label={l("统计口径", "Measurement period")} className="stock-finance-segments">
    <button type="button" aria-pressed={!singleQuarter} onClick={() => onChange(false)}>{l("年内累计", "Year to date")}</button>
    <button type="button" aria-pressed={singleQuarter} onClick={() => onChange(true)}>{l("单季度", "Quarter only")}</button>
  </div>;
}

export function StockFinancialsPanel({ card, instrument, chinese, aiAvailable }: {
  card: StockCard;
  instrument: string;
  chinese: boolean;
  aiAvailable: boolean;
}) {
  const l: Translate = (zh, en) => chinese ? zh : en;
  const [snapshot, setSnapshot] = useState<FinancialSnapshot>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sourceError, setSourceError] = useState(false);
  const [view, setView] = useState<FinancialView>("report");
  const scroll = useRef<HTMLDivElement>(null);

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

  const notices = card.market === "BJ" ? "https://www.bse.cn/" : `https://data.eastmoney.com/notices/stock/${instrument.slice(-6)}.html`;
  const sourceLink = (href: string, text: string) =>
    <a className="stock-finance-source-link" href={href} target="_blank" rel="noreferrer" onClick={(event) => {
      if (!canUseTauriTransport()) return;
      event.preventDefault();
      setSourceError(false);
      void openValidatedExternalUrl(href).then(opened => setSourceError(!opened)).catch(() => setSourceError(true));
    }}>{text} <span aria-hidden="true">↗</span></a>;

  const filingLink = (end: string) => {
    const original = snapshot?.originalReports[end];
    return original ? sourceLink(original, l("财报原文", "Original filing")) : null;
  };

  function changeView(next: FinancialView) {
    if (next === view) return;
    setView(next);
    scroll.current?.scrollTo({ top: 0 });
  }

  return <section className="stock-financials" aria-label={l("财务数据", "Financial data")}>
    <header className="stock-finance-toolbar">
      <nav className="stock-finance-tabs" aria-label={l("财务视图", "Financial views")}>
        <button type="button" aria-pressed={view === "report"} onClick={() => changeView("report")}>{l("财报", "Reports")}</button>
        <button type="button" aria-pressed={view === "trend"} onClick={() => changeView("trend")}>{l("趋势", "Trends")}</button>
      </nav>
      <div className="stock-finance-controls stock-finance-source">
        <span>{l("数据来源", "Source")} {sourceLink(eastmoneyFinancialSource(instrument), l("东方财富", "Eastmoney"))}</span>
        <button type="button" className="ghost-btn" disabled={loading} aria-label={l("刷新财务数据", "Refresh financials")} onClick={() => setRefresh(count => count + 1)}>
          {l("刷新", "Refresh")}
        </button>
      </div>
    </header>
    <div ref={scroll} className="stock-finance-scroll">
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
      {!loading && !snapshot?.reports.length && !loadError && !snapshot?.unavailable.length && <p role="status">{l("东方财富暂无该证券的人民币财报。", "Eastmoney has no CNY financial statements for this security.")}</p>}
      {snapshot?.reports.length ? <>
        <div className="stock-finance-view" hidden={view !== "report"}>
          <StockFinancialReport reports={snapshot.reports} chinese={chinese} l={l} instrument={instrument} aiAvailable={aiAvailable}
            originalLink={filingLink} noticesLink={sourceLink(notices, l("公开公告", "Public filings"))} />
        </div>
        <div className="stock-finance-view" hidden={view !== "trend"}>
          <StockFinancialTrend reports={snapshot.reports} chinese={chinese} l={l} instrument={instrument} aiAvailable={aiAvailable} originalLink={filingLink} />
        </div>
      </> : null}
    </div>
  </section>;
}

function StockFinancialReport({ reports, instrument, chinese, aiAvailable, l, originalLink, noticesLink }: {
  reports: FinancialReport[];
  instrument: string;
  chinese: boolean;
  aiAvailable: boolean;
  l: Translate;
  originalLink: (end: string) => ReactNode;
  noticesLink: ReactNode;
}) {
  const [period, setPeriod] = useState("");
  const [singleQuarter, setSingleQuarter] = useState(false);
  const [statement, setStatement] = useState<FinancialStatement>("income");
  const selected = reports.find(({ end }) => end === period) ?? reports[0];
  const year = Number(selected.end.slice(0, 4));
  const suffix = selected.end.slice(5);
  const previousEnd = `${year - 1}-${suffix}`;
  const prior = reports.find(({ end }) => end === previousEnd);
  const month = Number(selected.end.slice(5, 7));
  const from = `${year}-${singleQuarter ? String(month - 2).padStart(2, "0") : "01"}-01`;
  const unit = l("亿元", "CNY 100m");
  const formatter = new Intl.NumberFormat(chinese ? "zh-CN" : "en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amountText = (amount: number | null) => amount === null ? "—" : formatter.format(amount / 1e10);
  const currentAmount = (metric: FinancialMetric) => financialAmount(reports, selected, metric, singleQuarter);
  const revenue = currentAmount("revenue");
  const margin = grossMarginPercent(revenue, currentAmount("cost"));
  const analysisInput = financialAiInput(reports, prior ? [prior.end, selected.end] : [selected.end], "report", singleQuarter ? "quarter" : "yearToDate");

  return <>
    <section className="stock-finance-panel stock-finance-overview" aria-label={l("财务概览", "Financial overview")}>
      <header className="stock-finance-heading stock-finance-report-filter">
        <div className="stock-finance-controls">
          <span className="stock-finance-field">
            <span>{l("报告期", "Report period")}</span>
            <Select aria-label={l("报告期", "Report period")} value={selected.end} onChange={event => setPeriod(event.target.value)}>
              {reports.map(({ end }) => {
                const name = filingPeriods[end.slice(5) as keyof typeof filingPeriods];
                return <option key={end} value={end}>{`${end.slice(0, 4)} ${name ? l(name[0], name[1]) : end.slice(5)}`}</option>;
              })}
            </Select>
          </span>
          <FinancialBasisSwitch singleQuarter={singleQuarter} onChange={setSingleQuarter} l={l} />
        </div>
        {originalLink(selected.end) ?? noticesLink}
      </header>
      <p className="stock-finance-period">{l("统计区间", "Period")} {from} – {selected.end}</p>
      <dl className="stock-finance-metrics">
        <div><dt>{l(...labels.revenue)}</dt><dd>{amountText(revenue)} <small>{unit}</small></dd></div>
        <div><dt>{l(...labels.netProfit)}</dt><dd>{amountText(currentAmount("netProfit"))} <small>{unit}</small></dd></div>
        <div><dt>{l("毛利率", "Gross margin")}</dt><dd>{margin === null ? "—" : formatter.format(margin) + "%"}</dd></div>
        <div><dt>{l(...labels.operatingCashFlow)}</dt><dd>{amountText(currentAmount("operatingCashFlow"))} <small>{unit}</small></dd></div>
      </dl>
    </section>
    <section className="stock-finance-panel" aria-label={l("三大报表", "Financial statements")}>
      <header className="stock-finance-heading stock-finance-table-toolbar">
        <div role="group" aria-label={l("报表类型", "Statement type")} className="stock-finance-segments">
          {(Object.keys(statements) as FinancialStatement[]).map(type => (
            <button key={type} type="button" aria-pressed={statement === type} onClick={() => setStatement(type)}>
              {l(statements[type][0], statements[type][1])}
            </button>
          ))}
        </div>
        <p>{statement === "balance" && l("期末余额 · ", "Period-end balances · ")}{unit}</p>
      </header>
      <table className="stock-finance-statement">
        <thead><tr><th scope="col">{l("财务科目", "Financial line item")}</th>
          <th scope="col"><span>{l("本期", "Current period")}</span><small>{selected.end}</small></th>
          <th scope="col"><span>{l("上年同期", "Prior-year period")}</span><small>{previousEnd}</small></th>
        </tr></thead>
        <tbody>{financialStatements[statement].map(item =>
          <tr key={item}><th scope="row">{l(labels[item][0], labels[item][1])}</th>
            <td>{amountText(currentAmount(item))}</td>
            <td>{amountText(financialAmount(reports, prior, item, singleQuarter))}</td>
          </tr>)}</tbody>
      </table>
    </section>
    <StockFinancialAiPanel instrument={instrument} chinese={chinese} available={aiAvailable} input={analysisInput} scope="report" sourceLink={originalLink} />
  </>;
}
