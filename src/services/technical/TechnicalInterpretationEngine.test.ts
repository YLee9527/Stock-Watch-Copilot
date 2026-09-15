import { describe, expect, it } from "vitest";
import type { NormalizedQuote, StockCard } from "../../types/domain";
import { TechnicalAnalysisEngine } from "./TechnicalAnalysisEngine";
import { makeSeries } from "./technicalTestFixtures";
import { DEFAULT_TECHNICAL_RULE_SET, TECHNICAL_AI_CONTRACT_VERSION, type TechnicalRuleSet } from "./TechnicalAnalysisConfig";
import { TechnicalInterpretationEngine } from "./TechnicalInterpretationEngine";
import { createAiInputFingerprint, toTechnicalAiQuoteSnapshot } from "./fingerprint";

describe("TechnicalInterpretationEngine", () => {
  it("creates combined dimensions, plan relations and machine-readable conditions", () => {
    const analysis = new TechnicalAnalysisEngine().analyze(makeSeries(180));
    const support = analysis.supports[0];
    const card = makeCard(support?.center ?? 100, analysis.resistances[0]?.center ?? 120);
    const result = new TechnicalInterpretationEngine().interpret({ analysis, quote: makeQuote(analysis.currentClose ?? 100), card });
    expect(result.overall.status).toBe("available");
    expect(result.plannedBuy?.relation).toBe(support ? "inside_support" : "no_reference");
    expect(result.watchConditions.every((condition) => condition.id.includes(condition.kind))).toBe(true);
    expect(result.watchConditions.some((condition) => condition.kind === "support_hold")).toBe(Boolean(support));
  });

  it("analysis input fingerprint changes with quote, plan price and rule version but not source data identity", () => {
    const analysis = new TechnicalAnalysisEngine().analyze(makeSeries(100));
    const card = makeCard(95, 115);
    const baseline = new TechnicalInterpretationEngine().interpret({ analysis, quote: makeQuote(100), card });
    const quoteChanged = new TechnicalInterpretationEngine().interpret({ analysis, quote: makeQuote(101), card });
    const planChanged = new TechnicalInterpretationEngine().interpret({ analysis, quote: makeQuote(100), card: { ...card, plannedBuyPrice: 96 } });
    const rulesChanged = new TechnicalInterpretationEngine({ ...DEFAULT_TECHNICAL_RULE_SET, version: "technical-rules-v2" } as TechnicalRuleSet).interpret({ analysis, quote: makeQuote(100), card });
    expect(quoteChanged.sourceFingerprint).toBe(baseline.sourceFingerprint);
    expect(quoteChanged.analysisInputFingerprint).not.toBe(baseline.analysisInputFingerprint);
    expect(planChanged.analysisInputFingerprint).not.toBe(baseline.analysisInputFingerprint);
    expect(rulesChanged.analysisInputFingerprint).not.toBe(baseline.analysisInputFingerprint);
  });

  it("AI fingerprint additionally tracks quote payload, provider, model and contract", () => {
    const quote = toTechnicalAiQuoteSnapshot(makeQuote(100), "sina");
    const base = { analysisInputFingerprint: "analysis", quote, chartImageSourceFingerprint: null, analysisProviderId: "openai-compatible", model: "gpt-test", aiContractVersion: TECHNICAL_AI_CONTRACT_VERSION };
    const fingerprint = createAiInputFingerprint(base);
    expect(createAiInputFingerprint({ ...base, model: "gpt-next" })).not.toBe(fingerprint);
    expect(createAiInputFingerprint({ ...base, aiContractVersion: "technical-ai-contract-v3" })).not.toBe(fingerprint);
    expect(createAiInputFingerprint({ ...base, quote: { ...quote, price: 101 } })).not.toBe(fingerprint);
    expect(createAiInputFingerprint({ ...base, chartImageSourceFingerprint: "chart-source" })).not.toBe(fingerprint);
  });

  it("keeps support, interpretation weights and thresholds in the versioned config", () => {
    expect(DEFAULT_TECHNICAL_RULE_SET).toMatchObject({
      version: "technical-rules-v1",
      movingAverage: { slopeLookbackBars: { 5: 3, 10: 5, 20: 5, 60: 10 } },
      priceLevels: { clusterAtrMultiplier: 0.5, maxZonesPerSide: 2 },
      interpretation: { weights: { shortTrend: 1, mediumTrend: 1.5, macd: 1, rsi: 0.5, structure: 1, volume: 0.5 } }
    });
  });
});

function makeCard(plannedBuyPrice: number | null, plannedSellPrice: number | null): StockCard {
  return { id: "card", laneId: "lane", market: "SH", symbol: "600000", name: "测试股票", plannedBuyPrice, plannedSellPrice, sortOrder: 0, createdAt: "", updatedAt: "" };
}

function makeQuote(price: number): NormalizedQuote {
  return {
    market: "SH", symbol: "600000", providerSymbol: "sh600000", quoteProviderId: "sina", name: "测试股票",
    price, previousClose: 99, open: 99.5, high: 101, low: 98.5, changeAmount: price - 99,
    changePercent: (price - 99) / 99 * 100, volume: 100000, turnoverAmount: 10000000,
    tradingDate: "2026-01-01", tradingTime: "10:00:00", updatedAt: "2026-01-01T10:00:00Z", status: "ok"
  };
}
