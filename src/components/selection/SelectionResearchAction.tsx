import { useEffect, useRef, useState } from "react";
import { researchPlugins, type ResearchPluginId, type ResearchPluginStatus } from "../../services/analysis/ResearchPluginService";
import { capabilityNames } from "../research/ResearchUsage";
import { selectionService } from "../../services/selection/SelectionService";
import { selectionError } from "../../services/selection/presentation";
import type { Candidate } from "../../types/selection";

export function SelectionResearchAction({ runId, candidate, zh }: { runId: string; candidate: Candidate; zh: boolean }) {
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState("");
  const [plugins, setPlugins] = useState<ResearchPluginStatus | null>(null);
  const [capabilities, setCapabilities] = useState<ResearchPluginId[]>([]);
  const [task, setTask] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false), epoch = useRef(0);
  useEffect(() => {
    epoch.current += 1; setOpen(false); setGoal(""); setPlugins(null); setCapabilities([]); setTask(""); setError(""); setBusy(false); locked.current = false;
    return () => { epoch.current += 1; };
  }, [runId, candidate.instrumentId]);
  async function reveal() {
    setOpen(true);
    const current = epoch.current;
    try { const status = await researchPlugins.status(); if (current === epoch.current) setPlugins(status); }
    catch (e) { if (current === epoch.current) setError(selectionError(e, zh)); }
  }
  async function create() {
    if (locked.current || !goal.trim()) return;
    const current = epoch.current; locked.current = true; setBusy(true); setError("");
    try {
      const created = await selectionService.createResearch({ runId, instrumentId: candidate.instrumentId, goal: goal.trim(), language: zh ? "zh-CN" : "en-US", capabilities });
      if (current !== epoch.current) return;
      setTask(created.task);
      await selectionService.openResearch(created.task);
    } catch (e) { if (current === epoch.current) setError(selectionError(e, zh)); }
    finally { if (current === epoch.current) { setBusy(false); locked.current = false; } }
  }
  return <section className="selection-research-action" aria-label={zh ? "转交研究工作台" : "Hand off to research"}>
    <h4>{zh ? "深入研究" : "Further research"}</h4>
    {!open ? <button type="button" onClick={() => void reveal()}>{zh ? "交给工作台研究…" : "Research in workspace…"}</button> : <>
      <p>{zh ? "无需先加入看板。保存研究草案会保留本次规则、冻结行情和已保存公司线索，不包含私人计划、持仓或交易；此步骤不调用模型。" : "No watchboard card required. The research draft retains frozen rules, quotes and saved company leads, without personal plans, positions or trades. This step does not call a model."}</p>
      {!task ? <><textarea aria-label={zh ? "研究问题" : "Research question"} value={goal} maxLength={4000} disabled={busy} onChange={e => setGoal(e.target.value)} placeholder={zh ? "希望核查哪些经营事实、风险或反证？" : "Which business facts, risks or counterevidence should be checked?"} />
        <fieldset disabled={busy}><legend>{zh ? "后续研究允许的能力" : "Capabilities for subsequent research"}</legend>{plugins?.plugins.map(plugin => <label key={plugin.id}><input type="checkbox" checked={capabilities.includes(plugin.id)} disabled={!plugin.enabled || !plugin.compatible} onChange={() => setCapabilities(current => current.includes(plugin.id) ? current.filter(id => id !== plugin.id) : [...current, plugin.id])} />{capabilityNames[plugin.id][zh ? 0 : 1]}{!plugin.enabled || !plugin.compatible ? (zh ? "（未就绪）" : " (not ready)") : ""}</label>)}{!plugins && <p>{zh ? "能力状态未加载；可先保存无扩展能力的草案。" : "Capability status unavailable; the draft can be saved without extensions."}</p>}</fieldset>
        <button type="button" disabled={busy || !goal.trim()} onClick={() => void create()}>{busy ? (zh ? "正在保存…" : "Saving…") : (zh ? "保存研究草案并打开工作台" : "Save research draft and open workspace")}</button></> : <>
        <p role="status">{zh ? "研究草案已保存，尚未调用模型。请在工作台核对后发送。" : "Research draft saved; no model has been called. Review and send from the workspace."}</p>
        <button type="button" disabled={busy} onClick={() => void selectionService.openResearch(task).catch(e => setError(selectionError(e, zh)))}>{zh ? "打开已有研究草案" : "Open saved research draft"}</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </>}
  </section>;
}
