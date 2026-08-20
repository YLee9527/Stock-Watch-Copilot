import { describe, expect, it } from "vitest";
import type {
  AiProviderStatus,
  MarketProviderSettings,
  StockAnalysisReport,
  StockAnalysisRequest
} from "../../types/domain";
import type { AiAnalysisProvider } from "./AiAnalysisProvider";
import { AiAnalysisProviderRegistry } from "./AiAnalysisProviderRegistry";
import { AiAnalysisService } from "./AiAnalysisService";
import { StorageService } from "../storage/StorageService";
import { defaultMarketProviderSettings } from "../../data/defaultState";

describe("AiAnalysisService", () => {
  it("runs analysis through the provider interface", async () => {
    const capturedRequests: StockAnalysisRequest[] = [];
    const provider = new MockAiProvider((request) => {
      capturedRequests.push(request);
      return sampleReport(request.stockCardId);
    });
    const service = new AiAnalysisService(new AiAnalysisProviderRegistry(new StorageService(), [provider]));
    const settings: MarketProviderSettings = {
      ...defaultMarketProviderSettings,
      defaultAnalysisType: "deep",
      defaultAnalysisHorizon: "long"
    };

    const report = await service.runAnalysis({
      card: {
        id: "card-a",
        laneId: "lane-a",
        market: "SZ",
        symbol: "002594",
        name: "比亚迪",
        plannedBuyPrice: 180,
        plannedSellPrice: null,
        sortOrder: 0,
        createdAt: "1",
        updatedAt: "1"
      },
      quotes: new Map(),
      settings,
      language: "en-US",
      newsSnapshot: {
        hasNewsData: false,
        newsDataUpdatedAt: null,
        unavailableReason: "unavailable",
        items: [],
        sources: []
      }
    });

    expect(report.id).toBe("report-card-a");
    const request = capturedRequests[0];
    expect(request).toBeDefined();
    expect(request.analysisProviderId).toBe("openai-compatible");
    expect(request.outputLanguage).toBe("en-US");
    expect(request.analysisType).toBe("deep");
    expect(request.analysisHorizon).toBe("long");
    expect(request.plannedBuyPrice).toBe(180);
  });
});

class MockAiProvider implements AiAnalysisProvider {
  readonly id = "openai-compatible" as const;
  readonly displayName = "Mock OpenAI Compatible";
  readonly providerType = "openai-compatible" as const;
  readonly enabled = true;

  constructor(private readonly runHandler: (request: StockAnalysisRequest) => StockAnalysisReport) {}

  checkStatus(): Promise<AiProviderStatus> {
    return Promise.resolve({
      providerId: this.id,
      displayName: this.displayName,
      status: "available",
      version: "test",
      executablePath: null,
      lastCheckedAt: "1",
      errorMessage: null
    });
  }

  runAnalysis(request: StockAnalysisRequest): Promise<StockAnalysisReport> {
    return Promise.resolve(this.runHandler(request));
  }

  loadLatest(): Promise<StockAnalysisReport | null> {
    return Promise.resolve(null);
  }

  loadHistory(): Promise<StockAnalysisReport[]> {
    return Promise.resolve([]);
  }
}

function sampleReport(stockCardId: string): StockAnalysisReport {
  return {
    id: `report-${stockCardId}`,
    stockCardId,
    market: "SZ",
    symbol: "002594",
    stockName: "比亚迪",
    analysisProvider: "openai-compatible",
    analysisType: "quick",
    analysisHorizon: "short",
    analysisDepth: "quick",
    inputSnapshotJson: "{}",
    newsSnapshotJson: "{}",
    resultJson: "{}",
    summary: "summary",
    riskLevel: "unknown",
    referenceBuyLow: null,
    referenceBuyHigh: null,
    referenceSellLow: null,
    referenceSellHigh: null,
    hasNewsData: false,
    newsDataUpdatedAt: null,
    quoteUpdatedAt: null,
    analysisStartedAt: "1",
    analysisCompletedAt: "2",
    status: "success",
    errorMessage: null,
    createdAt: "2",
    updatedAt: "2"
  };
}
