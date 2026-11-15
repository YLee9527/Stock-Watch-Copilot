import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { selectionService } from "../../services/selection/SelectionService";
import { selectionError, selectionLabel, selectionNumber } from "../../services/selection/presentation";
import type { ConditionDraft, ConditionDraftJob } from "../../types/selection";

const active = (job: ConditionDraftJob | null) => job?.status === "queued" || job?.status === "running";
const stateName = (state: ConditionDraftJob["status"], zh: boolean) => ({ queued: zh ? "等待处理" : "Queued", running: zh ? "生成中" : "Generating", completed: zh ? "待你审核" : "Ready for review", failed: zh ? "失败" : "Failed", cancelled: zh ? "已取消" : "Cancelled", interrupted: zh ? "中断，未自动重试" : "Interrupted, not retried" })[state];

export function NaturalConditionDraft({ zh, onApply }: { zh: boolean; onApply: (draft: ConditionDraft) => void }) {
  const [text, setText] = useState("");
  const [confirmedCall, setConfirmedCall] = useState(false);
  const [acceptedMapping, setAcceptedMapping] = useState(false);
  const [job, setJob] = useState<ConditionDraftJob | null>(null);
  const [history, setHistory] = useState<ConditionDraftJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleteId, setDeleteId] = useState("");
  const generation = useRef(0), locked = useRef(false);
  useEffect(() => {
    if (!isTauri()) return;
    const current = ++generation.current;
    void selectionService.draftHistory().then(items => {
      if (current !== generation.current) return;
      setHistory(items); setJob(items.find(active) ?? items[0] ?? null);
    }).catch(e => { if (current === generation.current) setError(selectionError(e, zh)); });
    return () => { generation.current += 1; };
  }, [zh]);
  useEffect(() => {
    if (!job || !active(job)) return;
    const current = generation.current;
    const timer = setInterval(() => {
      void selectionService.draftGet(job.id).then(value => {
        if (current !== generation.current) return;
        setJob(value);
        if (!active(value)) void selectionService.draftHistory().then(items => { if (current === generation.current) setHistory(items); }).catch(() => {});
      }).catch(e => { if (current === generation.current) setError(selectionError(e, zh)); });
    }, 1200);
    return () => clearInterval(timer);
  }, [job?.id, job?.status, zh]);
  async function start() {
    if (locked.current || !confirmedCall || !text.trim()) return;
    locked.current = true; setBusy(true); setError(""); setAcceptedMapping(false);
    const current = generation.current;
    try {
      const next = await selectionService.draftStart(text.trim(), crypto.randomUUID());
      if (current !== generation.current) return;
      setJob(next); setConfirmedCall(false);
      const items = await selectionService.draftHistory();
      if (current === generation.current) setHistory(items);
    } catch (e) { if (current === generation.current) setError(selectionError(e, zh)); }
    finally { if (current === generation.current) { setBusy(false); locked.current = false; } }
  }
  async function cancel() {
    if (!job) return;
    try { await selectionService.draftCancel(job.id); setJob(await selectionService.draftGet(job.id)); }
    catch (e) { setError(selectionError(e, zh)); }
  }
  const canApply = job?.draft?.parsed.segments.some(s => s.state === "supported");
  return <details className="selection-natural-draft"><summary>{zh ? "用自然语言生成条件草案" : "Draft conditions with natural language"}</summary>
    <p>{zh ? "仅把你输入的筛选要求发送给已配置模型；不读取私人持仓或笔记，不联网检索，不执行筛选。模糊词与不支持项需要逐项审核。" : "Sends only your screening request to the configured model. No personal holdings or notes, web research, or screening execution. Review ambiguity and unsupported requirements individually."}</p>
    <textarea aria-label={zh ? "自然语言选股要求" : "Natural language screening request"} value={text} maxLength={4000} disabled={busy || active(job)} onChange={e => { setText(e.target.value); setConfirmedCall(false); }} placeholder={zh ? "例如：沪深主板，成交额至少1亿元，价格不超过30元；我也关心利润增长。" : "Example: main boards, amount at least CNY 100m, price at most CNY 30; also consider profit growth."} />
    <label><input type="checkbox" checked={confirmedCall} disabled={busy || active(job)} onChange={e => setConfirmedCall(e.target.checked)} />{zh ? "确认启动一次草案生成任务（应用不自动重试，最长120秒）；实际 token 和费用目前未知，不是零费用。" : "Confirm one draft generation task (no automatic app retry, up to 120 seconds). Actual tokens and cost are unknown, not zero."}</label>
    <button type="button" disabled={busy || active(job) || !confirmedCall || !text.trim()} onClick={() => void start()}>{zh ? "调用模型生成草案" : "Generate draft with model"}</button>
    {error && <p role="alert">{error}</p>}
    {job && <section aria-label={zh ? "条件草案审核" : "Condition draft review"}>
      <p role="status">{zh ? "草案状态：" : "Draft status: "}{stateName(job.status, zh)}</p>
      <p>{zh ? "实际费用未知；取消不撤销已产生的用量。" : "Actual cost unknown; cancellation does not undo incurred usage."}</p>
      {job.error && <p>{selectionError(job.error, zh)}</p>}
      {active(job) && <button type="button" onClick={() => void cancel()}>{zh ? "取消草案生成" : "Cancel draft generation"}</button>}
      {job.draft && <><DraftMapping draft={job.draft} zh={zh} /><label><input type="checkbox" checked={acceptedMapping} onChange={e => setAcceptedMapping(e.target.checked)} />{zh ? "已逐项核对原文与映射；仅应用已支持条件，不支持或待澄清项不会执行，原文会保留。" : "Reviewed the original request and mapping. Apply supported conditions only; unsupported or ambiguous requirements are not executed and remain recorded."}</label><button type="button" disabled={!acceptedMapping || !canApply || busy} onClick={() => { onApply(job.draft!); setAcceptedMapping(false); }}>{zh ? "应用已审核条件（不运行）" : "Apply reviewed conditions (do not run)"}</button></>}
    </section>}
    <details><summary>{zh ? "草案历史（最近30份）" : "Draft history (latest 30)"}</summary><ul>{history.map(item => <li key={item.id}><button type="button" disabled={busy || active(job)} onClick={() => { setJob(item); setAcceptedMapping(false); setDeleteId(""); }}>{item.requestText.slice(0, 60)} · {stateName(item.status, zh)}</button>{!active(item) && <button type="button" disabled={busy} onClick={() => setDeleteId(item.id)}>{zh ? "删除…" : "Delete…"}</button>}</li>)}</ul>{deleteId && <div role="alert"><p>{zh ? "仅删除这份草案历史；已保存选股运行中的原文副本仍保留。" : "Deletes this draft history only. Applied copies in saved selection runs remain."}</p><button type="button" onClick={() => setDeleteId("")}>{zh ? "取消" : "Cancel"}</button><button type="button" onClick={() => void selectionService.draftDelete(deleteId).then(async () => { if (job?.id === deleteId) setJob(null); setDeleteId(""); setHistory(await selectionService.draftHistory()); }).catch(e => setError(selectionError(e, zh)))}>{zh ? "确认删除草案" : "Confirm draft deletion"}</button></div>}</details>
  </details>;
}

export function DraftMapping({ draft, zh }: { draft: ConditionDraft; zh: boolean }) {
  return <div className="selection-draft-mapping"><p><strong>{zh ? "原始要求" : "Original request"}</strong>：{draft.requestText}</p><p>{draft.model} · {draft.version} · {draft.parsed.scopeExplanation}</p><ol>{draft.parsed.segments.map((segment, i) => <li key={i}><strong>{segment.text}</strong> · {segment.state === "supported" ? (zh ? "已支持" : "Supported") : segment.state === "unsupported" ? (zh ? "不支持，未应用" : "Unsupported, not applied") : (zh ? "需要澄清，未应用" : "Needs clarification, not applied")}<p>{segment.explanation}</p></li>)}</ol><ul>{draft.parsed.conditions.map((condition, i) => <li key={i}>{selectionLabel(condition.field, zh)}：{selectionNumber(condition.min)} ～ {selectionNumber(condition.max)}<p>{condition.definition}</p><small>{zh ? "模型映射，需用户确认" : "Model interpretation, user confirmation required"}</small></li>)}</ul></div>;
}
