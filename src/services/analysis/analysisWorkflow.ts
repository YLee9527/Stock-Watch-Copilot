import type { AiAnalysisHorizon, AiAnalysisType, StockAnalysisReport } from "../../types/domain";

export function shouldConfirmRepeatAnalysis(
  latestReport: StockAnalysisReport | null | undefined,
  analysisType: AiAnalysisType,
  analysisHorizon: AiAnalysisHorizon
): boolean {
  return Boolean(
    latestReport &&
      latestReport.status === "success" &&
      latestReport.analysisType === analysisType &&
      latestReport.analysisHorizon === analysisHorizon
  );
}
