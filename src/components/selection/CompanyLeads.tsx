import { useEffect, useRef, useState } from "react";
import { companyInformationService } from "../../services/information/SinaCompanyInformationService";
import { openValidatedExternalUrl } from "../../services/information/externalUrl";
import { selectionService } from "../../services/selection/SelectionService";
import { selectionError } from "../../services/selection/presentation";
import type { CompanyInformationKind, CompanyInformationState } from "../../types/domain";
import type { Candidate, CompanyLeadBundle } from "../../types/selection";

export function CompanyLeads({ runId, candidate, zh }: { runId: string; candidate: Candidate; zh: boolean }) {
  const [bundle, setBundle] = useState<CompanyLeadBundle | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const fetching = useRef(false);
  useEffect(() => {
    const current = ++generation.current;
    setBundle(null); setError(""); setBusy(false); fetching.current = false;
    void selectionService.companyLeads(runId, candidate.instrumentId).then(value => {
      if (current === generation.current) setBundle(value);
    }).catch(e => { if (current === generation.current) setError(selectionError(e, zh)); });
    return () => { generation.current += 1; };
  }, [runId, candidate.instrumentId, zh]);

  async function collect() {
    if (fetching.current) return;
    const current = ++generation.current;
    fetching.current = true; setBusy(true); setError("");
    try {
      const snapshot = await companyInformationService.loadSnapshot({ market: candidate.market as "SH" | "SZ" | "BJ", symbol: candidate.symbol }, !!bundle);
      if (current !== generation.current) return;
      const saved = await selectionService.saveCompanyLeads(runId, candidate.instrumentId, snapshot);
      if (current === generation.current) setBundle(saved);
    } catch (e) { if (current === generation.current) setError(selectionError(e, zh)); }
    finally { if (current === generation.current) { setBusy(false); fetching.current = false; } }
  }
  async function open(url: string) {
    try { if (!await openValidatedExternalUrl(url)) setError(zh ? "无法打开该来源链接。" : "Could not open the source link."); }
    catch (e) { setError(selectionError(e, zh)); }
  }
  const sourceName = (kind: CompanyInformationKind) => ({ companyNews: zh ? "公司资讯" : "Company news", companyAnnouncement: zh ? "公司公告" : "Announcements", researchReport: zh ? "研究报告" : "Research reports" })[kind];
  const sourceState = (state: CompanyInformationState) => ({ fresh: zh ? "已获取" : "Fetched", cached: zh ? "旧缓存（刷新失败）" : "Cached (refresh failed)", empty: zh ? "列表为空" : "Empty list", error: zh ? "获取失败" : "Failed", unsupported: zh ? "不支持此市场" : "Market unsupported" })[state];
  return <section className="selection-company-leads" aria-label={zh ? "公司资料线索" : "Company research leads"} aria-busy={busy}>
    <h4>{zh ? "公司资讯 / 公告 / 研报" : "News / Announcements / Reports"}</h4>
    <p>{zh ? "沿用卡片详情的数据接口；列表是待核查线索，研报属于观点，均不代表原文或财务事实已验证。" : "Uses the same data as card details. Lists are unverified leads and reports contain opinions; original documents and financial facts remain unverified."}</p>
    <button type="button" disabled={busy} onClick={() => void collect()}>{busy ? (zh ? "正在获取并保存…" : "Fetching and saving…") : bundle ? (zh ? "刷新公司资料" : "Refresh company leads") : (zh ? "获取公司资料" : "Fetch company leads")}</button>
    {error && <p role="alert">{error}</p>}
    {bundle && <>
      <p>{zh ? "核查资料采集于 " : "Collected "}{new Date(bundle.reviewAtMs).toLocaleString()}</p>
      <ul className="selection-source-states">{Object.values(bundle.snapshot.sources).map(source => <li key={source.kind}>{sourceName(source.kind)}：{sourceState(source.state)}{source.fetchedAt && <small>{zh ? "来源抓取时间 " : "Source fetched "}{new Date(source.fetchedAt).toLocaleString()}</small>}{source.errorMessage && <small>{source.errorMessage}</small>}</li>)}</ul>
      {bundle.leads.length === 0 ? <p>{zh ? "暂无可用列表线索；不表示公司没有公告或风险。" : "No available list leads. This does not establish an absence of announcements or risks."}</p> : <details open><summary>{zh ? `已保存线索（${bundle.leads.length}）` : `Saved leads (${bundle.leads.length})`}</summary><ol className="selection-company-items">{bundle.leads.map(lead => <li key={lead.referenceKey}>
        <span>{sourceName(lead.item.kind)} · {lead.item.sourceName}</span>
        {lead.item.url ? <button type="button" className="selection-source-link" onClick={() => void open(lead.item.url!)}>{lead.item.title}</button> : <strong>{lead.item.title}</strong>}
        <small>{zh ? "发布 " : "Published "}{lead.item.publishedAt ?? (zh ? "未知" : "unknown")}</small>
        <small>{lead.timing === "afterCutoff" ? (zh ? "后续资料：晚于原运行截止时点，不回填原始结果。" : "Later information: after the original cutoff; original results remain unchanged.") : lead.timing === "unknown" ? (zh ? "发布时间精度不足或未知，不能证明当时已可获知。" : "Publication time is unknown or too imprecise to establish availability at the cutoff.") : (zh ? "列表报告的发布时间不晚于截止时点；原文及转载关系仍待核实。" : "List-reported publication is no later than cutoff; original source and republication chain remain unverified.")}</small>
        {lead.item.organization && <small>{lead.item.organization}{lead.item.analyst ? ` · ${lead.item.analyst}` : ""}</small>}
        <small>{zh ? "未核查 · 不计入独立支持证据" : "Unverified · Not independent supporting evidence"}</small>
      </li>)}</ol></details>}
    </>}
  </section>;
}
