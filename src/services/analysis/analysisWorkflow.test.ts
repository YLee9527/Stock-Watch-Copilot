import { describe, expect, it } from "vitest";
import type { StockAnalysisReport } from "../../types/domain";
import { shouldConfirmRepeatAnalysis } from "./analysisWorkflow";

describe("analysisWorkflow", () => {
  it("confirms repeat analysis only for latest success with the same type and horizon", () => {
    const report = sampleReport({ analysisType: "quick", analysisHorizon: "short" });

    expect(shouldConfirmRepeatAnalysis(report, "quick", "short")).toBe(true);
    expect(shouldConfirmRepeatAnalysis(report, "deep", "short")).toBe(false);
    expect(shouldConfirmRepeatAnalysis(report, "quick", "medium")).toBe(false);
    expect(shouldConfirmRepeatAnalysis({ ...report, status: "failed" }, "quick", "short")).toBe(false);
    expect(shouldConfirmRepeatAnalysis(null, "quick", "short")).toBe(false);
  });
});

function sampleReport(input: Pick<StockAnalysisReport, "analysisType" | "analysisHorizon">): StockAnalysisReport {
  return {
    id: "analysis-1",
    stockCardId: "card-1",
    market: "SZ",
    symbol: "000001",
    stockName: "Sample",
    analysisProvider: "openai-compatible",
    analysisType: input.analysisType,
    analysisHorizon: input.analysisHorizon,
    analysisDepth: input.analysisType,
    inputSnapshotJson: "{}",
    newsSnapshotJson: "{}",
    resultJson: "{}",
    summary: "summary",
    riskLevel: "medium",
    referenceBuyLow: null,
    referenceBuyHigh: null,
    referenceSellLow: null,
    referenceSellHigh: null,
    hasNewsData: false,
    newsDataUpdatedAt: null,
    quoteUpdatedAt: null,
    analysisStartedAt: "2026-06-05T00:00:00.000Z",
    analysisCompletedAt: "2026-06-05T00:01:00.000Z",
    status: "success",
    errorMessage: null,
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:01:00.000Z"
  };
}
