import { describe, expect, it } from "vitest";
import type { SelectionReviewSummary } from "../../types/selection";
import { reviewStatusLabel } from "./reviewStatus";
const summary: SelectionReviewSummary = { instrumentId: "CN:SH:600000", batchId: "b", taskId: "t", runId: "r", status: "completed", model: "fixture", evidenceState: "supported", checkedAtMs: 100, hasReport: true };
describe("supplemental review labels", () => {
  it("never treats unavailable state as no review and never treats a quote match as a cleared risk", () => {
    expect(reviewStatusLabel(undefined, false, true)).toBe("核查状态未确认");
    expect(reviewStatusLabel(undefined, true, true)).toBe("无批次核查");
    expect(reviewStatusLabel(summary, true, true)).toBe("引文匹配");
    expect(reviewStatusLabel({ ...summary, evidenceState: "conflict" }, true, true)).toBe("数值差异待核对");
  });
  it("uses current attempt status and distinguishes a missing report or review structure", () => {
    expect(reviewStatusLabel({ ...summary, status: "cancelled" }, true, true)).toBe("核查已取消");
    expect(reviewStatusLabel({ ...summary, status: "running" }, true, true)).toBe("核查中");
    expect(reviewStatusLabel({ ...summary, hasReport: false }, true, true)).toBe("报告缺失，核查不可用");
    expect(reviewStatusLabel({ ...summary, evidenceState: null }, true, true)).toBe("缺少核查结构");
  });
});
