import { describe, expect, it } from "vitest";
import { defaultMarketProviderSettings } from "../../data/defaultState";
import type { ChartInterval, TechnicalAiReport, TechnicalAiRequest } from "../../types/domain";
import { TechnicalAnalysisEngine } from "./TechnicalAnalysisEngine";
import { makeSeries } from "./technicalTestFixtures";
import { TechnicalAiCopilotService, evaluateTechnicalReportStaleness } from "./TechnicalAiCopilotService";
import type { TechnicalAiProvider } from "./TechnicalAiProvider";
import { TechnicalInterpretationEngine } from "./TechnicalInterpretationEngine";

describe("TechnicalAiCopilotService", () => {
  it("builds compact grounded input without raw K-line points", () => {
    const provider = new MockTechnicalProvider();
    const service = new TechnicalAiCopilotService(provider);
    const series = makeSeries(100);
    const analysis = new TechnicalAnalysisEngine().analyze(series);
    const card = { id: "card", laneId: "lane", market: "SH" as const, symbol: "600000", name: "测试", plannedBuyPrice: 98, plannedSellPrice: 115, sortOrder: 0, createdAt: "", updatedAt: "" };
    const interpretation = new TechnicalInterpretationEngine().interpret({ analysis, card });
    const request = service.createRequest({ card, analysis, interpretation, settings: defaultMarketProviderSettings, language: "zh-CN" });
    expect(request.evidenceIds.length).toBeGreaterThan(0);
    expect(JSON.stringify(request)).not.toContain('"points"');
    expect(request.sourceFingerprint).toBe(analysis.sourceFingerprint);
    expect(request.outputLanguage).toBe("zh-CN");
  });

  it("attaches a generated chart image without adding it to numeric analysis data", () => {
    const provider = new MockTechnicalProvider();
    const service = new TechnicalAiCopilotService(provider);
    const series = makeSeries(100);
    const analysis = new TechnicalAnalysisEngine().analyze(series);
    const card = { id: "card", laneId: "lane", market: "SH" as const, symbol: "600000", name: "测试", plannedBuyPrice: null, plannedSellPrice: null, sortOrder: 0, createdAt: "", updatedAt: "" };
    const request = service.createRequest({
      card,
      analysis,
      interpretation: new TechnicalInterpretationEngine().interpret({ analysis, card }),
      settings: defaultMarketProviderSettings,
      language: "zh-CN",
      chartImage: { mimeType: "image/png", dataUrl: "data:image/png;base64,test", width: 1200, height: 720, sourceFingerprint: analysis.sourceFingerprint }
    });

    expect(request.chartImage?.sourceFingerprint).toBe(analysis.sourceFingerprint);
    expect(JSON.stringify(request.analysis)).not.toContain('"points"');
  });

  it("applies language only to the generated request without changing staleness fingerprints", () => {
    const request = makeRequest("zh-CN");
    const englishRequest = makeRequest("en-US");

    expect(request.outputLanguage).toBe("zh-CN");
    expect(englishRequest.outputLanguage).toBe("en-US");
    expect(englishRequest.aiInputFingerprint).toBe(request.aiInputFingerprint);
    expect(evaluateTechnicalReportStaleness(makeReport(request), englishRequest)).toEqual({ status: "current" });
  });

  it("classifies stale reasons independently", () => {
    const request = makeRequest();
    const currentReport = makeReport(request);
    expect(evaluateTechnicalReportStaleness(currentReport, request)).toEqual({ status: "current" });

    const changed: TechnicalAiRequest = {
      ...request,
      sourceFingerprint: "source-next",
      rulesVersion: "technical-rules-v2",
      aiContractVersion: "technical-ai-contract-v3",
      model: "next-model",
      plannedBuyPrice: 99,
      quote: { ...request.quote, price: 102 },
      aiInputFingerprint: "changed"
    };
    const stale = evaluateTechnicalReportStaleness(currentReport, changed);
    expect(stale.status).toBe("stale");
    if (stale.status !== "stale") return;
    expect(stale.reasons).toEqual(expect.arrayContaining([
      "chart_data_changed",
      "technical_rules_changed",
      "ai_contract_changed",
      "ai_provider_config_changed",
      "plan_price_changed",
      "quote_changed"
    ]));
    expect(evaluateTechnicalReportStaleness(currentReport, null)).toEqual({ status: "unknown", reason: "current_input_unavailable" });
  });
});

class MockTechnicalProvider implements TechnicalAiProvider {
  readonly id = "openai-compatible" as const;
  run(request: TechnicalAiRequest): Promise<TechnicalAiReport> { return Promise.resolve(makeReport(request)); }
  loadLatest(_stockCardId: string, _interval: ChartInterval): Promise<TechnicalAiReport | null> { return Promise.resolve(null); }
  loadHistory(_stockCardId: string, _interval: ChartInterval): Promise<TechnicalAiReport[]> { return Promise.resolve([]); }
}

function makeRequest(language: "zh-CN" | "en-US" = "zh-CN"): TechnicalAiRequest {
  const provider = new MockTechnicalProvider();
  const service = new TechnicalAiCopilotService(provider);
  const analysis = new TechnicalAnalysisEngine().analyze(makeSeries(100));
  const card = { id: "card", laneId: "lane", market: "SH" as const, symbol: "600000", name: "测试", plannedBuyPrice: 98, plannedSellPrice: 115, sortOrder: 0, createdAt: "", updatedAt: "" };
  const interpretation = new TechnicalInterpretationEngine().interpret({ analysis, card });
  return service.createRequest({ card, analysis, interpretation, settings: { ...defaultMarketProviderSettings, openaiCompatibleModel: "test-model" }, language });
}

function makeReport(request: TechnicalAiRequest): TechnicalAiReport {
  return {
    id: "report", stockCardId: request.stockCardId, market: request.market, symbol: request.symbol, stockName: request.stockName,
    interval: request.interval, chartProviderId: request.chartProviderId, analysisProviderId: request.analysisProviderId,
    model: request.model, rulesVersion: request.rulesVersion, aiContractVersion: request.aiContractVersion,
    sourceFingerprint: request.sourceFingerprint, analysisInputFingerprint: request.analysisInputFingerprint,
    aiInputFingerprint: request.aiInputFingerprint, quoteSnapshotJson: JSON.stringify(request.quote),
    inputSnapshotJson: JSON.stringify(request), resultJson: "{}", summary: "", status: "success", errorMessage: null,
    analysisStartedAt: "2026-01-01T00:00:00Z", analysisCompletedAt: "2026-01-01T00:00:01Z",
    createdAt: "2026-01-01T00:00:01Z", updatedAt: "2026-01-01T00:00:01Z"
  };
}
