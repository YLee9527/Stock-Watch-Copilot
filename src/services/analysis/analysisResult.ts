import type { AiAnalysisResult, AiNewsSnapshot, AiRiskLevel, StockAnalysisReport } from "../../types/domain";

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
      newsSnapshot: parseAuthoritativeNewsSnapshot(report.newsSnapshotJson) ?? normalizeLegacyNewsSnapshot(parsed.newsSnapshot)
    };
  } catch {
    return null;
  }
}

function parseAuthoritativeNewsSnapshot(value: string): AiNewsSnapshot | null {
  try {
    const parsed = JSON.parse(value) as Partial<AiNewsSnapshot>;
    return Array.isArray(parsed.sources) ? normalizeNewsSnapshot(parsed) : null;
  } catch {
    return null;
  }
}

function normalizeLegacyNewsSnapshot(value: unknown): AiNewsSnapshot {
  return normalizeNewsSnapshot(value) ?? {
    hasNewsData: false,
    newsDataUpdatedAt: null,
    unavailableReason: "Latest news unavailable",
    items: [],
    sources: []
  };
}

function normalizeNewsSnapshot(value: unknown): AiNewsSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const snapshot = value as Partial<AiNewsSnapshot>;
  if (!Array.isArray(snapshot.items)) return null;
  return {
    hasNewsData: Boolean(snapshot.hasNewsData),
    newsDataUpdatedAt: typeof snapshot.newsDataUpdatedAt === "string" ? snapshot.newsDataUpdatedAt : null,
    unavailableReason: typeof snapshot.unavailableReason === "string" ? snapshot.unavailableReason : null,
    items: snapshot.items.map(normalizeNewsItem).filter((item): item is AiNewsSnapshot["items"][number] => item !== null),
    sources: Array.isArray(snapshot.sources) ? snapshot.sources : []
  };
}

function normalizeNewsItem(value: unknown): AiNewsSnapshot["items"][number] | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.sourceName !== "string" || typeof item.title !== "string") return null;
  return {
    category: item.category === "companyNews" || item.category === "companyAnnouncement" || item.category === "researchReport" ? item.category : null,
    cacheState: item.cacheState === "fresh" || item.cacheState === "cached" ? item.cacheState : null,
    sourceName: item.sourceName,
    title: item.title,
    url: typeof item.url === "string" ? item.url : null,
    publishedAt: typeof item.publishedAt === "string" ? item.publishedAt : null,
    summary: typeof item.summary === "string" ? item.summary : "",
    relevance: typeof item.relevance === "string" ? item.relevance : null
  };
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
