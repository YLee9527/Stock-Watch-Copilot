import type { AiAnalysisResult, AiRiskLevel, StockAnalysisReport } from "../../types/domain";

export function parseAiAnalysisResult(report: StockAnalysisReport): AiAnalysisResult | null {
  try {
    const parsed = JSON.parse(report.resultJson) as Partial<AiAnalysisResult>;
    if (!Array.isArray(parsed.keyReasons) || !Array.isArray(parsed.mainRisks) || typeof parsed.summary !== "string") {
      return null;
    }

    return {
      quoteJudgments: normalizeStringArray(parsed.quoteJudgments),
      newsJudgments: normalizeStringArray(parsed.newsJudgments),
      aiReasoning: normalizeStringArray(parsed.aiReasoning),
      referenceBuyRange: {
        low: numberOrNull(parsed.referenceBuyRange?.low),
        high: numberOrNull(parsed.referenceBuyRange?.high)
      },
      referenceSellRange: {
        low: numberOrNull(parsed.referenceSellRange?.low),
        high: numberOrNull(parsed.referenceSellRange?.high)
      },
      riskLevel: normalizeRiskLevel(parsed.riskLevel),
      summary: parsed.summary,
      keyReasons: normalizeStringArray(parsed.keyReasons),
      mainRisks: normalizeStringArray(parsed.mainRisks),
      watchPoints: normalizeStringArray(parsed.watchPoints),
      disclaimer: typeof parsed.disclaimer === "string" ? parsed.disclaimer : "",
      limitations: normalizeStringArray(parsed.limitations),
      newsSnapshot: {
        hasNewsData: Boolean(parsed.newsSnapshot?.hasNewsData),
        newsDataUpdatedAt:
          typeof parsed.newsSnapshot?.newsDataUpdatedAt === "string" ? parsed.newsSnapshot.newsDataUpdatedAt : null,
        unavailableReason:
          typeof parsed.newsSnapshot?.unavailableReason === "string" ? parsed.newsSnapshot.unavailableReason : null,
        items: Array.isArray(parsed.newsSnapshot?.items) ? parsed.newsSnapshot.items : []
      }
    };
  } catch {
    return null;
  }
}

function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function normalizeRiskLevel(value: unknown): AiRiskLevel {
  return value === "low" || value === "medium" || value === "high" || value === "veryHigh" || value === "unknown"
    ? value
    : "unknown";
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
