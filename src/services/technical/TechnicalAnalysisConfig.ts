import type { TechnicalFactor, TechnicalStrength } from "../../types/domain";

export type TechnicalRuleSet = {
  version: string;
  movingAverage: {
    slopeLookbackBars: Record<5 | 10 | 20 | 60, number>;
    flatAtrPerBar: number;
    fallbackFlatPercentPerBar: number;
  };
  marketStructure: {
    pivotWing: number;
    lookbackBars: number;
  };
  priceLevels: {
    clusterAtrMultiplier: number;
    clusterPricePercent: number;
    zoneAtrMultiplier: number;
    zonePricePercent: number;
    maxZonesPerSide: number;
  };
  interpretation: {
    weights: Record<TechnicalFactor, number>;
    overallThresholds: Record<TechnicalStrength, number>;
    minimumAvailableWeight: number;
    nearLevelAtrMultiplier: number;
    nearLevelPricePercent: number;
  };
};

export const DEFAULT_TECHNICAL_RULE_SET: Readonly<TechnicalRuleSet> = Object.freeze({
  version: "technical-rules-v1",
  movingAverage: {
    slopeLookbackBars: { 5: 3, 10: 5, 20: 5, 60: 10 },
    flatAtrPerBar: 0.05,
    fallbackFlatPercentPerBar: 0.02
  },
  marketStructure: {
    pivotWing: 2,
    lookbackBars: 120
  },
  priceLevels: {
    clusterAtrMultiplier: 0.5,
    clusterPricePercent: 0.005,
    zoneAtrMultiplier: 0.25,
    zonePricePercent: 0.003,
    maxZonesPerSide: 2
  },
  interpretation: {
    weights: {
      shortTrend: 1,
      mediumTrend: 1.5,
      macd: 1,
      rsi: 0.5,
      structure: 1,
      volume: 0.5
    },
    overallThresholds: {
      very_bullish: 0.55,
      bullish: 0.2,
      neutral: -0.2,
      bearish: -0.55,
      very_bearish: -1
    },
    minimumAvailableWeight: 3,
    nearLevelAtrMultiplier: 0.5,
    nearLevelPricePercent: 0.01
  }
});

const TECHNICAL_RULE_SETS = new Map<string, Readonly<TechnicalRuleSet>>([
  [DEFAULT_TECHNICAL_RULE_SET.version, DEFAULT_TECHNICAL_RULE_SET]
]);

export class TechnicalRuleSetRegistry {
  static resolve(version: string): Readonly<TechnicalRuleSet> | null {
    return TECHNICAL_RULE_SETS.get(version) ?? null;
  }

  static versions(): string[] {
    return [...TECHNICAL_RULE_SETS.keys()];
  }
}

export const DETAIL_ANALYSIS_HISTORY_LIMIT = 240;
export const DETAIL_CHART_VISIBLE_POINTS = 60;
export const TECHNICAL_AI_CONTRACT_VERSION = "technical-ai-contract-v2";
export const DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION = "technical-alert-contract-v1";
