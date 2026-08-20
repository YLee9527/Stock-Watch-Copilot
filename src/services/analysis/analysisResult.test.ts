import { describe, expect, it } from "vitest";
import type { StockAnalysisReport } from "../../types/domain";
import { parseAiAnalysisResult } from "./analysisResult";

describe("parseAiAnalysisResult news snapshot authority", () => {
  it("uses the request-side persisted snapshot for new reports", () => {
    const report = sampleReport();
    report.newsSnapshotJson = JSON.stringify(snapshot("request snapshot"));
    report.resultJson = JSON.stringify({ ...resultShape(), newsSnapshot: snapshot("model snapshot") });
    expect(parseAiAnalysisResult(report)?.newsSnapshot.items[0].title).toBe("request snapshot");
  });

  it("falls back to the legacy model snapshot when persisted data is invalid", () => {
    const report = sampleReport();
    report.newsSnapshotJson = JSON.stringify(legacySnapshot("legacy persisted model snapshot"));
    report.resultJson = JSON.stringify({ ...resultShape(), newsSnapshot: legacySnapshot("legacy snapshot") });
    const parsed = parseAiAnalysisResult(report)?.newsSnapshot.items[0];
    expect(parsed?.title).toBe("legacy snapshot");
    expect(parsed?.category).toBeNull();
    expect(parsed?.cacheState).toBeNull();
  });
});

function snapshot(title: string) {
  return {
    hasNewsData: true, newsDataUpdatedAt: "2026-08-20T10:00:00.000Z", unavailableReason: null,
    items: [{ category: "companyNews", cacheState: "fresh", sourceName: "source", title, url: null, publishedAt: null, summary: "", relevance: null }],
    sources: [{ category: "companyNews", state: "fresh", fetchedAt: "2026-08-20T10:00:00.000Z", errorMessage: null }]
  };
}

function legacySnapshot(title: string) {
  return {
    hasNewsData: true, newsDataUpdatedAt: null, unavailableReason: null,
    items: [{ sourceName: "source", title, url: null, publishedAt: null, summary: "", relevance: null }]
  };
}

function resultShape() {
  return {
    quoteJudgments: [], newsJudgments: [], aiReasoning: [], referenceBuyRange: { low: null, high: null },
    referenceSellRange: { low: null, high: null }, riskLevel: "unknown", summary: "summary", keyReasons: [],
    mainRisks: [], watchPoints: [], disclaimer: "", limitations: []
  };
}

function sampleReport(): StockAnalysisReport {
  return {
    id: "report", stockCardId: "card", market: "SH", symbol: "688276", stockName: "测试",
    analysisProvider: "openai-compatible", analysisType: "quick", analysisHorizon: "short", analysisDepth: "quick",
    inputSnapshotJson: "{}", newsSnapshotJson: "{}", resultJson: "{}", summary: "summary", riskLevel: "unknown",
    referenceBuyLow: null, referenceBuyHigh: null, referenceSellLow: null, referenceSellHigh: null,
    hasNewsData: false, newsDataUpdatedAt: null, quoteUpdatedAt: null, analysisStartedAt: "1", analysisCompletedAt: "2",
    status: "success", errorMessage: null, createdAt: "1", updatedAt: "2"
  };
}
