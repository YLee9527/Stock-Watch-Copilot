import { useState, type ChangeEvent, type CSSProperties } from "react";
import type { StockCard } from "../types/domain";
import {
  financialAmount, financialCsvHeader, financialStatements, loadFinancialReports,
  maxFinancialCsvBytes, parseFinancialCsv, saveFinancialReports
} from "../services/financials/StockFinancials";
import { openValidatedExternalUrl } from "../services/information/externalUrl";
import { canUseTauriTransport } from "../services/market/marketTransport";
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

export function StockFinancialsPanel({ card, instrument, chinese }: { card: StockCard; instrument: string; chinese: boolean }) {
  const l = (zh: string, en: string) => chinese ? zh : en;
  const [reports, setReports] = useState(() => loadFinancialReports(instrument));
  const [period, setPeriod] = useState("");
  const [singleQuarter, setSingleQuarter] = useState(false);
  const [fullYears, setFullYears] = useState(false);
  const [metric, setMetric] = useState<"revenue" | "netProfit">("revenue");
  const [statement, setStatement] = useState<keyof typeof statements>("income");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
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
  const margin = revenue !== null && revenue > 0 && cost !== null ? formatter.format((revenue - cost) / revenue * 100) + "%" : "—";
  const unit = l("亿元", "CNY 100m");
  const original = selected?.original;
  const notices = card.market === "SH" || card.market === "SZ"
    ? `https://data.eastmoney.com/notices/stock/${instrument.slice(-6)}.html`
    : "https://www.bse.cn/";

  async function importReports(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setImporting(true);
    setError("");
    try {
      if (file.size > maxFinancialCsvBytes) throw new Error("File too large");
      const imported = parseFinancialCsv(await file.text(), instrument);
      const saved = saveFinancialReports(instrument, imported);
      setReports(saved);
      setPeriod(imported[0].end);
    } catch {
      setError(l("导入失败。请检查股票代码、报告期、字段格式与本地存储空间，已有数据已保留。", "Import failed. Check the security, periods, fields, and local storage space. Existing reports were kept."));
    } finally {
      setImporting(false);
    }
  }

  function sourceLink(href: string, text: string) {
    return <a className="ghost-btn" href={href} target="_blank" rel="noreferrer" onClick={(event) => {
      if (!canUseTauriTransport()) return;
      event.preventDefault();
      void openValidatedExternalUrl(href).then((opened) => {
        if (!opened) setError(l("无法打开来源链接。", "Could not open the source link."));
      }).catch(() => setError(l("无法打开来源链接。", "Could not open the source link.")));
    }}>{text} ↗</a>;
  }

  const month = Number(selected?.end.slice(5, 7));
  const startMonth = singleQuarter ? String(month - 2).padStart(2, "0") : "01";
  const from = `${year}-${startMonth}-01`;

  return <section className="stock-financials" aria-label={l("财务数据", "Financial data")}>
    <header className="stock-finance-heading">
      <div><h2>{l("财务概览", "Financial overview")}</h2>
        <p>{selected ? `${l("统计区间", "Period")} ${from} – ${selected.end}` : l("导入合并报表数据后查看财务指标、趋势和三大报表。", "Import consolidated report data to view metrics, trends, and statements.")}</p>
      </div>
      <div className="stock-finance-controls">
        {original && sourceLink(original, l("来源原文", "Source document"))}
        {sourceLink(notices, l("公开公告", "Public filings"))}
        <label className="ghost-btn stock-finance-import">{l("导入 CSV", "Import CSV")}
          <input aria-label={l("导入财务 CSV", "Import financial CSV")} type="file" accept=".csv,text/csv" disabled={importing} onChange={importReports} />
        </label>
      </div>
    </header>
    {error && <p role="alert" className="stock-finance-error">{error}</p>}
    <details className="stock-finance-template"><summary>{l("CSV 模板与说明", "CSV template and instructions")}</summary>
      <p>{l("复制表头到 UTF-8 CSV。每行填一份合并报表，金额使用人民币元，利润表与现金流量表填年内累计值。缺项留空，来源链接可选。", "Copy the header into a UTF-8 CSV. Provide one consolidated statement per row in CNY yuan. Income and cash flow must be year-to-date. Leave missing values blank. The source URL is optional.")}</p>
      <p>{l("当前股票填写", "Security for this stock:")} <code>{instrument}</code> · {l("报告期末示例", "Period-end example:")} <code>2025-12-31</code></p>
      <code className="stock-finance-csv">{financialCsvHeader}</code>
    </details>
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
        {points.length ? <ul className="stock-finance-chart">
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
        </ul> : <p>{l("所选范围内没有已导入的报告。", "No imported reports match this range.")}</p>}
      </section>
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
