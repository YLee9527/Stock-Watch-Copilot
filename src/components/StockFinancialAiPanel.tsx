import { useState, type ReactNode } from "react";
import { runFinancialAi, type FinancialAiInput, type FinancialAiResult } from "../services/financials/FinancialAi";

export function StockFinancialAiPanel({ instrument, chinese, available, report, trend, sourceLink }: {
  instrument: string;
  chinese: boolean;
  available: boolean;
  report: FinancialAiInput | null;
  trend: FinancialAiInput | null;
  sourceLink: (end: string) => ReactNode;
}) {
  const l = (zh: string, en: string) => chinese ? zh : en;
  const [scope, setScope] = useState<"report" | "trend">("report");
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState<{ key: string; result?: FinancialAiResult; error?: string }>();
  const input = scope === "report" ? report : trend;
  const key = JSON.stringify([instrument, chinese, input]);
  const current = response?.key === key ? response : undefined;
  const formatter = new Intl.NumberFormat(chinese ? "zh-CN" : "en", { maximumFractionDigits: 2 });

  function amount(value: number | null, percent = false) {
    if (value === null) return "—";
    return formatter.format(value) + (percent ? "%" : "");
  }

  async function analyze() {
    if (!input || !available || running) return;
    setRunning(true);
    setResponse(undefined);
    try {
      const result = await runFinancialAi(instrument, chinese ? "zh-CN" : "en", input);
      setResponse({ key, result });
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      const message = code === "modelUnavailable"
        ? l("请在「设置 → 模型」检查普通分析模型及授权。", "Check the analysis model and its credentials in Settings → Models.")
        : code === "invalidResponse"
          ? l("模型返回的解读格式或引用无效，可以重试。", "The model returned an invalid format or citation. Try again.")
          : l("暂时无法生成解读，请检查模型连接后重试。", "Could not generate an interpretation. Check the model connection and retry.");
      setResponse({ key, error: message });
    } finally {
      setRunning(false);
    }
  }

  const basis = input?.basis === "annual" ? l("完整年度", "Full years")
    : input?.basis === "quarter" ? l("单季度", "Quarter only") : l("年内累计", "Year to date");

  return <section className="stock-finance-panel" aria-label={l("AI 解读", "AI interpretation")}>
    <header className="stock-finance-heading">
      <div>
        <h3>{l("AI 解读", "AI interpretation")}</h3>
        <p>{l("点击后将所选财务指标发给普通分析模型。", "Runs on demand using the selected metrics and your analysis model.")}</p>
      </div>
      <div className="stock-finance-controls">
        <div className="stock-finance-segments" role="group" aria-label={l("解读范围", "Interpretation scope")}>
          <button type="button" aria-pressed={scope === "report"} onClick={() => setScope("report")}>{l("所选报告期", "Selected report")}</button>
          <button type="button" aria-pressed={scope === "trend"} onClick={() => setScope("trend")}>{l("当前趋势", "Current trend")}</button>
        </div>
        <button type="button" className="ghost-btn" disabled={!available || !input || running} onClick={() => void analyze()}>
          {l("开始解读", "Interpret")}
        </button>
      </div>
    </header>
    {!available && <p>{l("在桌面版「设置 → 模型」配置普通分析模型后可用。", "Configure an analysis model in desktop Settings → Models first.")}</p>}
    {scope === "trend" && !input && <p>{l("至少需要两个报告期的营收或归母净利润。", "Trend interpretation needs revenue or net profit from at least two periods.")}</p>}
    {scope === "report" && !input && <p>{l("所选报告期缺少可用于解读的财务指标。", "There are no usable metrics for the selected report.")}</p>}
    {running && <p role="status">{l("正在生成财务解读…", "Generating financial interpretation…")}</p>}
    {current?.error && <p role="alert" className="stock-finance-error">{current.error}</p>}
    {current?.result && input && <>
      <p>{basis} · {current.result.model}</p>
      <ul className="stock-finance-observations">
        {current.result.observations.map((observation, index) => <li key={index}>
          <span>{observation.text}</span> <small>{l("依据", "Evidence")} {observation.evidenceIds.join(" · ")}</small>
        </li>)}
      </ul>
      <details className="stock-finance-evidence">
        <summary>{l("查看解读依据", "View evidence")} · {l("亿元", "CNY 100m")}</summary>
        <div className="stock-finance-evidence-table">
          <table>
            <thead><tr>
              <th scope="col">{l("报告期", "Report period")}</th>
              <th scope="col">{l("营收", "Revenue")}</th>
              <th scope="col">{l("归母净利润", "Net profit")}</th>
              {scope === "report" && <><th scope="col">{l("毛利率", "Gross margin")}</th><th scope="col">{l("经营现金流净额", "Operating cash flow")}</th></>}
              <th scope="col">{l("营收同比", "Revenue YoY")}</th>
              <th scope="col">{l("利润同比", "Profit YoY")}</th>
              <th scope="col">{l("原文", "Filing")}</th>
            </tr></thead>
            <tbody>{input.evidence.map(evidence => <tr key={evidence.id}>
              <th scope="row"><small>{evidence.id}</small> {evidence.end}</th>
              <td>{amount(evidence.revenue)}</td><td>{amount(evidence.netProfit)}</td>
              {scope === "report" && <><td>{amount(evidence.grossMargin, true)}</td><td>{amount(evidence.operatingCashFlow)}</td></>}
              <td>{amount(evidence.revenueYoy, true)}</td><td>{amount(evidence.profitYoy, true)}</td>
              <td>{sourceLink(evidence.end) ?? "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
      <p>{l("变动原因需核对财报原文。", "Check the original filing for the causes of changes.")}</p>
    </>}
  </section>;
}
