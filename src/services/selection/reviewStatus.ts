import type { SelectionReviewSummary } from "../../types/selection";

export function reviewStatusLabel(summary: SelectionReviewSummary | undefined, loaded: boolean, zh: boolean): string {
  if (!loaded) return zh ? "核查状态未确认" : "Review status unconfirmed";
  if (!summary) return zh ? "无批次核查" : "No batch review";
  if (summary.status === "completed") {
    if (!summary.hasReport) return zh ? "报告缺失，核查不可用" : "Report missing; review unavailable";
    if (!summary.evidenceState) return zh ? "缺少核查结构" : "Structured review missing";
    return ({ supported: zh ? "引文匹配" : "Source quotes matched", insufficient: zh ? "证据不足" : "Insufficient evidence", conflict: zh ? "数值差异待核对" : "Numeric differences to check" })[summary.evidenceState];
  }
  return ({ queued: zh ? "核查排队中" : "Review queued", running: zh ? "核查中" : "Reviewing", failed: zh ? "核查失败" : "Review failed", cancelled: zh ? "核查已取消" : "Review cancelled", interrupted: zh ? "核查已中断" : "Review interrupted" })[summary.status] ?? (zh ? "核查状态未知" : "Unknown review status");
}
