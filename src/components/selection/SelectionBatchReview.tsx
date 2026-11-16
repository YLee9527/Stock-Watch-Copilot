import { useEffect, useRef, useState } from "react";
import { selectionService } from "../../services/selection/SelectionService";
import { companyInformationService } from "../../services/information/SinaCompanyInformationService";
import { researchPlugins, type ResearchPluginId, type ResearchPluginStatus } from "../../services/analysis/ResearchPluginService";
import { selectionError, selectionLabel as label } from "../../services/selection/presentation";
import { capabilityNames, ResearchUsage, ResearchTokens } from "../research/ResearchUsage";
import { batchTokenUsage } from "../../services/selection/tokenAccounting";
import { ResearchMarkdown, ResearchLink } from "../research/ResearchMarkdown";
import type { SelectionReviewBatch, SelectionReviewPlan, SelectionReviewPolicy } from "../../types/selection";

export function SelectionBatchReview({ runId, zh }: { runId: string; zh: boolean }) {
  const [open, setOpen] = useState(false), [limit, setLimit] = useState<5 | 10 | 20>(5);
  const [preview, setPreview] = useState(false), [capabilities, setCapabilities] = useState<ResearchPluginId[]>([]);
  const [plugins, setPlugins] = useState<ResearchPluginStatus | null>(null);
  const [goal, setGoal] = useState(zh ? "核查经营事实、财务披露、风险与反证；说明证据缺口及需要重新研究的条件。" : "Check business facts, financial disclosures, risks and counterevidence; explain gaps and invalidation conditions.");
  const [plan, setPlan] = useState<SelectionReviewPlan | null>(null), [batches, setBatches] = useState<SelectionReviewBatch[]>([]);
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [progress, setProgress] = useState("");
  const [error, setError] = useState(""), [retry, setRetry] = useState<{ batch: string; instrument: string } | null>(null);
  const epoch = useRef(0), locked = useRef(false), stop = useRef(false);
  const dispatchKey = useRef<{ policy: string; key: string } | null>(null);
  const policy: SelectionReviewPolicy = { limit, includePreview: preview, capabilities, language: zh ? "zh-CN" : "en-US", goal };
  const signature = JSON.stringify(policy);
  useEffect(() => { setPlan(null); setConfirmed(false); }, [signature]);
  useEffect(() => {
    const token = ++epoch.current; setBatches([]); setPlan(null); setConfirmed(false); setError(""); dispatchKey.current = null;
    return () => { if (token === epoch.current) { epoch.current++; stop.current = true; } };
  }, [runId]);
  useEffect(() => {
    if (!open) return;
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try { const rows = await selectionService.reviewHistory(runId); if (!disposed) setBatches(rows); }
      catch (e) { if (!disposed) setError(selectionError(e, zh)); }
      finally { if (!disposed) timer = setTimeout(() => void refresh(), 3000); }
    };
    void refresh();
    void researchPlugins.status().then(value => { if (!disposed) setPlugins(value); }).catch(e => { if (!disposed) setError(selectionError(e, zh)); });
    return () => { disposed = true; clearTimeout(timer); };
  }, [open, runId, zh]);
  async function perform(action: () => Promise<void>) {
    if (locked.current) return;
    const token = epoch.current; locked.current = true; setBusy(true); setError("");
    try { await action(); } catch (e) { if (token === epoch.current) setError(selectionError(e, zh)); }
    finally { locked.current = false; if (token === epoch.current) { setBusy(false); setProgress(""); } }
  }
  async function start() {
    if (!plan || !confirmed || !plan.candidates.length) return;
    const token = epoch.current; stop.current = false;
    // The native planner selects identities again; list collection cannot change eligibility.
    for (const [index, candidate] of plan.candidates.entries()) {
      if (stop.current || token !== epoch.current) return;
      setProgress(zh ? `正在采集公司资料 ${index + 1}/${plan.candidates.length}` : `Collecting company leads ${index + 1}/${plan.candidates.length}`);
      const snapshot = await companyInformationService.loadSnapshot({ market: candidate.market as "SH" | "SZ" | "BJ", symbol: candidate.symbol });
      if (stop.current || token !== epoch.current) return;
      await selectionService.saveCompanyLeads(runId, candidate.instrumentId, snapshot);
    }
    if (stop.current || token !== epoch.current) return;
    if (dispatchKey.current?.policy !== signature) dispatchKey.current = { policy: signature, key: crypto.randomUUID() };
    setProgress(zh ? "正在提交队列；可稍后取消批次" : "Submitting to queue; cancel the batch once submitted");
    const batch = await selectionService.reviewStart(runId, policy, dispatchKey.current.key);
    if (token === epoch.current) { setBatches(old => [batch, ...old.filter(b => b.id !== batch.id)]); setConfirmed(false); setPlan(null); dispatchKey.current = null; }
  }
  const status = (value: string) => ({ queued: zh ? "排队中" : "Queued", running: zh ? "核查中" : "Running", reviewing: zh ? "核查中" : "Reviewing", completed: zh ? "已完成" : "Completed", partial: zh ? "部分完成" : "Partial", failed: zh ? "失败" : "Failed", interrupted: zh ? "已中断" : "Interrupted", cancelled: zh ? "已取消" : "Cancelled" })[value] ?? value;
  return <section className="selection-batch-review" aria-label={zh ? "批次 AI 核查" : "Batch AI review"}>
    <button type="button" disabled={busy} onClick={() => setOpen(v => !v)}>{zh ? "批次 AI 核查…" : "Batch AI review…"}</button>
    {open && <>
      <p>{zh ? "只核查冻结结果中指定数量的候选，先复用公司资讯、公告和研报列表，再进入共享研究队列。资料可能缺失；不会改写规则结果或放行未知风险。" : "Review a limited set of frozen candidates using shared company lists and the research queue. Missing information does not change rules or clear unknown risks."}</p>
      <fieldset disabled={busy}><legend>{zh ? "核查范围与能力" : "Scope and capabilities"}</legend>
        <label>{zh ? "最多候选数" : "Candidate limit"}<select value={limit} onChange={e => setLimit(Number(e.target.value) as 5 | 10 | 20)}>{[5, 10, 20].map(n => <option key={n}>{n}</option>)}</select></label>
        <label><input type="checkbox" checked={preview} onChange={e => setPreview(e.target.checked)} />{zh ? "包含风险未核实的预览候选（不代表正式入选）" : "Include unverified preview candidates (not formal selections)"}</label>
        <textarea aria-label={zh ? "批次核查问题" : "Batch review question"} value={goal} maxLength={4000} onChange={e => setGoal(e.target.value)} />
        {plugins?.plugins.map(p => <label key={p.id}><input type="checkbox" checked={capabilities.includes(p.id)} disabled={!p.enabled || !p.compatible} onChange={() => setCapabilities(current => current.includes(p.id) ? current.filter(id => id !== p.id) : [...current, p.id])} />{capabilityNames[p.id][zh ? 0 : 1]}{!p.enabled || !p.compatible ? (zh ? "（未就绪）" : " (not ready)") : ""}</label>)}
        <button type="button" disabled={!goal.trim()} onClick={() => void perform(async () => { setPlan(null); setConfirmed(false); setPlan(await selectionService.reviewPlan(runId, policy)); })}>{zh ? "预览候选与调用上限" : "Preview candidates and call limits"}</button>
      </fieldset>
      {plan && <div>
        <p>{zh ? `初次最多派发 ${plan.initialDispatches} 个研究任务；逐项手动重试一次后，本批次累计最多 ${plan.maximumDispatches} 次应用派发。模型内部调用、工具调用、Token 和实际费用无法预估。不会自动重试。` : `Initially ${plan.initialDispatches} research dispatches; at most ${plan.maximumDispatches} including one explicit retry per item. Internal model calls, tools, tokens and fees cannot be estimated. No automatic retries.`}</p>
        <ul>{plan.candidates.map(c => <li key={c.instrumentId}>{c.name} · {c.market} {c.symbol}{plan.preview ? (zh ? " · 预览核查" : " · Preview review") : ""}</li>)}</ul>
        {!plan.candidates.length && <p>{zh ? "该范围没有候选；可主动选择预览范围或调整后重新筛选。" : "No candidates in this scope; explicitly enable previews or rerun screening."}</p>}
        <label><input type="checkbox" disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{zh ? "我已核对候选、公开资料范围与调用上限，同意提交模型核查（可能产生费用）" : "I reviewed candidates, public data and dispatch limits, and agree to model review (fees may apply)"}</label>
        <button type="button" disabled={busy || !confirmed || !plan.candidates.length} onClick={() => void perform(start)}>{zh ? "采集资料并提交核查" : "Collect leads and submit review"}</button>
      </div>}
      {busy && <p role="status">{progress || (zh ? "正在处理…" : "Processing…")}{progress.startsWith(zh ? "正在采集" : "Collecting") && <button type="button" onClick={() => { stop.current = true; setProgress(zh ? "正在停止；等待当前资料请求结束" : "Stopping after current source request"); }}>{zh ? "停止资料采集" : "Stop collection"}</button>}</p>}
      {error && <p role="alert">{error}</p>}
      {batches.map(batch => <details key={batch.id} open>
        <summary>{new Date(batch.createdAtMs).toLocaleString()} · {status(batch.state)} · {batch.completed}/{batch.items.length}</summary>
        <p>{zh ? `累计应用派发 ${batch.totalDispatches}/${batch.maximumDispatches}；失败/中断/取消 ${batch.failed} 项。` : `App dispatches ${batch.totalDispatches}/${batch.maximumDispatches}; ${batch.failed} failed/interrupted/cancelled.`}</p>
        <details><summary>{zh ? "本批次累计用量（包含重试）" : "Cumulative batch usage (including retries)"}</summary>
          <p>{zh ? `已关联 ${batchTokenUsage(batch).recordedAttempts}/${batch.totalDispatches} 次派发的使用记录；旧记录缺少关联时不推测补齐。` : `Usage records linked for ${batchTokenUsage(batch).recordedAttempts}/${batch.totalDispatches} dispatches; missing historical links are not inferred.`}</p>
          <ResearchTokens tokens={batchTokenUsage(batch).tokens} zh={zh}/>
        </details>
        {batch.state === "reviewing" && <button type="button" disabled={busy} onClick={() => void perform(async () => { await selectionService.reviewCancel(batch.id); setBatches(await selectionService.reviewHistory(runId)); })}>{zh ? "取消本批次未完成核查" : "Cancel unfinished reviews"}</button>}
        {batch.items.map(item => <details key={item.instrumentId}>
          <summary>{item.name} · {status(item.status)} · {item.review ? (item.review.evidenceState === "supported" ? (zh ? "原文引文匹配" : "Source quotes matched") : item.review.evidenceState === "conflict" ? (zh ? "数值差异待核对" : "Numeric differences") : (zh ? "证据不足" : "Insufficient evidence")) : (zh ? "尚无核查结论" : "No checked evidence")}</summary>
          <p>{zh ? "AI 报告含模型观点。引文匹配仅证明指定文字见于允许的原始来源；不验证解释、预测、发布时间或全部报告内容，不替代风险检查。" : "Reports include model opinions. Quote matches verify specified text in an allowed primary source; interpretations, predictions, publication times and the full report are not verified. Risk checks remain unchanged."}</p>
          {item.sources.some(source => source.verified && source.sourceCheckVersion !== "document-text-1") && <p>{zh ? "此报告包含旧版片段匹配，尚未按当前正文检查规则复核；历史记录保持原样。" : "This report includes earlier excerpt checks, not rechecked under current document rules. Historical records are preserved."}</p>}
          {item.error && <p role="alert">{item.error}</p>}
          {item.review && <>
            <p>{zh ? "资料类型（AI 判断）" : "Document types (AI judgment)"}</p>
            {item.review.documents?.length ? <ul>{item.review.documents.map(document=><li key={document.evidenceIndex}>
              {({financialReport:zh?"财务报表":"Financial report",announcement:zh?"其他公告":"Other announcement",researchReport:zh?"研究报告":"Research report",news:zh?"资讯":"News",other:zh?"其他资料":"Other material",uncertain:zh?"无法确认":"Uncertain"})[document.kind]}
              {document.contentRead ? (zh?" · 模型报告已读取正文":" · Model reports reading content") : (zh?" · 未读取正文，初步判断":" · Content not read; preliminary judgment")}：{document.reason}
              {item.sources[document.evidenceIndex] && <ResearchLink url={item.sources[document.evidenceIndex].url}>{zh?"查看来源":"View source"}</ResearchLink>}
            </li>)}</ul> : <p>{zh?"尚无资料类型判断；不默认视为财务报表。":"No document classification; financial-report status is not assumed."}</p>}
            <ul>{item.review.claims.map((c, i) => <li key={i}>{c.claim.polarity === "counter" ? (zh ? "反证" : "Counterevidence") : c.claim.polarity === "supporting" ? (zh ? "支持线索" : "Supporting lead") : (zh ? "中性资料" : "Neutral")} · {c.matched ? (zh ? "引文匹配" : "Quote matched") : (zh ? "未验证" : "Unverified")}：{c.claim.text}{c.claim.period && ` (${c.claim.period})`}{c.claim.evidenceIndices.map(index => item.sources[index] ? <div key={index}><ResearchLink url={item.sources[index].url}>{zh ? `原始来源 ${index + 1}` : `Source ${index + 1}`}</ResearchLink><small>{zh ? " · 模型报告发布时间（未独立验证）：" : " · Model-reported publication (unverified): "}{item.sources[index].published || "—"}</small></div> : null)}</li>)}</ul>
            {item.review.conflicts.map(c => <p key={c.field}>{label(c.field, zh)}：{zh ? "冻结值" : "Frozen"} {c.frozenValue ?? "—"} / {zh ? "模型报值" : "Model"} {c.modelValue ?? "—"} · {zh ? "可能口径或时点不同；保留原值" : "Dates or definitions may differ; original retained"}</p>)}
            {[...item.review.risks, ...item.review.gaps, ...item.review.invalidationConditions].length > 0 && <ul>{[...item.review.risks, ...item.review.gaps, ...item.review.invalidationConditions].map((text, i) => <li key={i}>{text}</li>)}</ul>}
          </>}
          {item.report && <ResearchMarkdown text={item.report} />}
          <ResearchUsage usage={item.usage} running={item.status === "running"} zh={zh} />
          {item.attemptUsage && item.attemptUsage.length > 1 && <details><summary>{zh ? "此前尝试的使用记录" : "Earlier attempt usage"}</summary>{item.attemptUsage.filter(attempt=>attempt.runId!==item.runId).map(attempt=><div key={attempt.runId}><p>{status(attempt.status)}</p><ResearchUsage usage={attempt.usage} running={false} zh={zh}/></div>)}</details>}
          <p>{item.model || (zh ? "尚未派发模型" : "Model not dispatched")}</p>
          <button type="button" onClick={() => void selectionService.openResearch(item.taskId).catch(e => setError(selectionError(e, zh)))}>{zh ? "在工作台查看与继续研究" : "Open research workspace"}</button>
          {item.attempts < 2 && ["failed", "interrupted", "cancelled"].includes(item.status) && <button type="button" disabled={busy} onClick={() => setRetry({ batch: batch.id, instrument: item.instrumentId })}>{zh ? "重试此项…" : "Retry item…"}</button>}
        </details>)}
      </details>)}
      {retry && <div role="alert"><p>{zh ? "仅再派发此项一次，可能继续产生费用；取消或中断前的实际用量可能未知。原失败报告及使用记录保留。" : "Dispatch this item once more; fees may apply. Usage before cancellation or interruption may be unknown. Previous records remain."}</p><button type="button" disabled={busy} onClick={() => setRetry(null)}>{zh ? "取消" : "Cancel"}</button><button type="button" disabled={busy} onClick={() => void perform(async () => { await selectionService.reviewRetry(retry.batch, retry.instrument); setRetry(null); setBatches(await selectionService.reviewHistory(runId)); })}>{zh ? "确认重试一次" : "Confirm one retry"}</button></div>}
    </>}
  </section>;
}
