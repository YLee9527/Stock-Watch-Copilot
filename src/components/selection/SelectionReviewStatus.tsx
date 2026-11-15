import { useEffect, useState } from "react";
import type { SelectionReviewSummary } from "../../types/selection";
import { selectionService } from "../../services/selection/SelectionService";
import { selectionError } from "../../services/selection/presentation";
import { reviewStatusLabel } from "../../services/selection/reviewStatus";

export function useSelectionReviewSummaries(runId: string | null, fingerprint: string | null) {
  const [state, setState] = useState<{ runId: string | null; fingerprint: string | null; rows: SelectionReviewSummary[]; loaded: boolean; error: unknown }>({ runId: null, fingerprint: null, rows: [], loaded: false, error: null });
  useEffect(() => {
    if (!runId || !fingerprint) return;
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try { const rows = await selectionService.reviewLatest(runId!, fingerprint!); if (!disposed) setState({ runId, fingerprint, rows, loaded: true, error: null }); }
      catch (error) { if (!disposed) setState({ runId, fingerprint, rows: [], loaded: false, error }); }
      finally { if (!disposed) timer = setTimeout(() => void refresh(), 3000); }
    }
    void refresh();
    return () => { disposed = true; clearTimeout(timer); };
  }, [runId, fingerprint]);
  return state.runId === runId && state.fingerprint === fingerprint ? state : { runId, fingerprint, rows: [], loaded: false, error: null };
}

export function SelectionReviewStatus({ summary, loaded, zh }: { summary?: SelectionReviewSummary; loaded: boolean; zh: boolean }) {
  const [error, setError] = useState("");
  return <section className="selection-followup-review" aria-label={zh ? "后续批次核查状态" : "Follow-up batch review status"}>
    <h4>{zh ? "后续批次 AI 核查" : "Follow-up batch AI review"}</h4>
    <p>{reviewStatusLabel(summary, loaded, zh)}</p>
    <p>{zh ? "这是后续研究状态。冻结规则和风险检查不变；引文匹配只验证指定文字，不验证模型解释、预测、发布时间或整篇报告。" : "This is follow-up research. Frozen rules and risk checks are unchanged. Quote matches verify specified text, not model interpretations, predictions, publication times or the full report."}</p>
    {summary && <>
      {summary.checkedAtMs != null && summary.status === "completed" && <p>{zh ? "核查记录时间：" : "Review recorded: "}{new Date(summary.checkedAtMs).toLocaleString(zh ? "zh-CN" : "en-US")}</p>}
      <p>{summary.model || (zh ? "未派发模型或模型未记录" : "Model not dispatched or not recorded")}</p>
      <button type="button" onClick={() => void selectionService.openResearch(summary.taskId).catch(e => setError(selectionError(e, zh)))}>{zh ? "打开对应核查任务" : "Open associated review task"}</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
