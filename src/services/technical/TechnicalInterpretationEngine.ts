import type {
  MetricResult,
  NormalizedQuote,
  PlanPriceAssessment,
  PriceZone,
  StockCard,
  TechnicalAnalysisResult,
  TechnicalFactor,
  TechnicalInterpretationResult,
  TechnicalMessage,
  TechnicalStrength,
  TechnicalWatchCondition
} from "../../types/domain";
import { DEFAULT_TECHNICAL_RULE_SET, type TechnicalRuleSet } from "./TechnicalAnalysisConfig";
import { createAnalysisInputFingerprint } from "./fingerprint";
import { unavailable } from "./indicators";

type FactorScore = { factor: TechnicalFactor; score: number; weight: number };

export class TechnicalInterpretationEngine {
  constructor(private readonly rules: TechnicalRuleSet = DEFAULT_TECHNICAL_RULE_SET as TechnicalRuleSet) {}

  interpret(input: {
    analysis: TechnicalAnalysisResult;
    quote?: NormalizedQuote;
    card: Pick<StockCard, "plannedBuyPrice" | "plannedSellPrice">;
  }): TechnicalInterpretationResult {
    const { analysis, quote, card } = input;
    const currentPrice = quote?.price ?? analysis.currentClose;
    const analysisInputFingerprint = createAnalysisInputFingerprint({
      sourceFingerprint: analysis.sourceFingerprint,
      rulesVersion: this.rules.version,
      currentPrice,
      plannedBuyPrice: card.plannedBuyPrice,
      plannedSellPrice: card.plannedSellPrice
    });
    const factors = collectFactors(analysis, this.rules);
    const availableWeight = factors.reduce((sum, factor) => sum + factor.weight, 0);
    const overall = analysis.shortTrend.status === "available" && availableWeight >= this.rules.interpretation.minimumAvailableWeight
      ? availableStrength(weightedScore(factors), this.rules)
      : unavailable<TechnicalStrength>(Math.ceil(this.rules.interpretation.minimumAvailableWeight), Math.floor(availableWeight));
    const trendFactors = factors.filter((factor) => factor.factor === "shortTrend" || factor.factor === "mediumTrend");
    const momentumFactors = factors.filter((factor) => factor.factor === "macd" || factor.factor === "rsi");
    const trend = trendFactors.length ? availableStrength(weightedScore(trendFactors), this.rules) : unavailable<TechnicalStrength>(1, 0);
    const momentum = momentumFactors.length ? availableStrength(weightedScore(momentumFactors), this.rules) : unavailable<TechnicalStrength>(1, 0);
    const volume = interpretVolume(analysis);
    const volatility = analysis.atr14.status === "available"
      ? { status: "available", value: analysis.atr14.value.volatility } as const
      : unavailable<"low" | "medium" | "high">(analysis.atr14.requiredPoints, analysis.atr14.actualPoints);
    const atr = analysis.atr14.status === "available" ? analysis.atr14.value.value : null;
    const plannedBuy = card.plannedBuyPrice !== null && currentPrice !== null
      ? assessPlanPrice("buy", card.plannedBuyPrice, currentPrice, analysis.supports, analysis.resistances, atr, this.rules)
      : null;
    const plannedSell = card.plannedSellPrice !== null && currentPrice !== null
      ? assessPlanPrice("sell", card.plannedSellPrice, currentPrice, analysis.supports, analysis.resistances, atr, this.rules)
      : null;
    const signals = buildSignals(analysis);
    const risks = buildRisks(analysis, currentPrice, this.rules);
    const summary = buildSummary(overall, analysis, currentPrice, this.rules);
    const watchConditions = buildWatchConditions(analysis);
    return {
      version: 1,
      rulesVersion: this.rules.version,
      market: analysis.market,
      symbol: analysis.symbol,
      interval: analysis.interval,
      sourceFingerprint: analysis.sourceFingerprint,
      analysisInputFingerprint,
      overall,
      trend,
      momentum,
      volume,
      volatility,
      supports: analysis.supports,
      resistances: analysis.resistances,
      plannedBuy,
      plannedSell,
      summary,
      signals,
      risks,
      watchConditions,
      limitations: collectLimitations(analysis)
    };
  }
}

function collectFactors(analysis: TechnicalAnalysisResult, rules: TechnicalRuleSet): FactorScore[] {
  const result: FactorScore[] = [];
  if (analysis.shortTrend.status === "available") result.push(score("shortTrend", directionScore(analysis.shortTrend.value.direction), rules));
  if (analysis.mediumTrend.status === "available") result.push(score("mediumTrend", directionScore(analysis.mediumTrend.value.direction), rules));
  if (analysis.macd.status === "available") result.push(score("macd", Math.sign(analysis.macd.value.histogram), rules));
  if (analysis.rsi14.status === "available") {
    const zone = analysis.rsi14.value.zone;
    result.push(score("rsi", zone === "strong" || zone === "overbought" ? 1 : zone === "weak" || zone === "oversold" ? -1 : 0, rules));
  }
  if (analysis.marketStructure.status === "available") {
    result.push(score("structure", analysis.marketStructure.value.state === "higher_high_higher_low" ? 1 : analysis.marketStructure.value.state === "lower_high_lower_low" ? -1 : 0, rules));
  }
  if (analysis.volume.status === "available") {
    const relation = analysis.volume.value.relation;
    result.push(score("volume", relation === "price_up_volume_up" ? 1 : relation === "price_down_volume_up" ? -1 : relation === "price_up_volume_down" ? 0.25 : relation === "price_down_volume_down" ? -0.25 : 0, rules));
  }
  return result;
}

function score(factor: TechnicalFactor, value: number, rules: TechnicalRuleSet): FactorScore {
  return { factor, score: value, weight: rules.interpretation.weights[factor] };
}

function weightedScore(factors: FactorScore[]): number {
  const weight = factors.reduce((sum, factor) => sum + factor.weight, 0);
  return weight === 0 ? 0 : factors.reduce((sum, factor) => sum + factor.score * factor.weight, 0) / weight;
}

function availableStrength(value: number, rules: TechnicalRuleSet): MetricResult<TechnicalStrength> {
  return { status: "available", value: strengthFromScore(value, rules) };
}

function strengthFromScore(value: number, rules: TechnicalRuleSet): TechnicalStrength {
  const thresholds = rules.interpretation.overallThresholds;
  return value >= thresholds.very_bullish ? "very_bullish"
    : value >= thresholds.bullish ? "bullish"
      : value >= thresholds.neutral ? "neutral"
        : value >= thresholds.bearish ? "bearish" : "very_bearish";
}

function directionScore(direction: "up" | "flat" | "down"): number {
  return direction === "up" ? 1 : direction === "down" ? -1 : 0;
}

function interpretVolume(analysis: TechnicalAnalysisResult): TechnicalInterpretationResult["volume"] {
  if (analysis.volume.status === "unavailable") return unavailable(analysis.volume.requiredPoints, analysis.volume.actualPoints);
  const { state, relation } = analysis.volume.value;
  const value = relation === "price_up_volume_up" || relation === "price_down_volume_up" ? "confirming"
    : relation === "price_up_volume_down" || relation === "price_down_volume_down" ? "diverging"
      : state === "contracting" ? "contracting" : "normal";
  return { status: "available", value };
}

function assessPlanPrice(
  side: "buy" | "sell",
  price: number,
  currentPrice: number,
  supports: PriceZone[],
  resistances: PriceZone[],
  atr: number | null,
  rules: TechnicalRuleSet
): PlanPriceAssessment {
  const allZones = [...supports, ...resistances];
  const inside = allZones.find((zone) => price >= zone.low && price <= zone.high);
  const nearDistance = Math.max((atr ?? 0) * rules.interpretation.nearLevelAtrMultiplier, currentPrice * rules.interpretation.nearLevelPricePercent);
  const nearest = [...allZones].sort((a, b) => distanceToZone(price, a) - distanceToZone(price, b))[0];
  let relation: PlanPriceAssessment["relation"] = "no_reference";
  let matchedZoneId: string | null = null;
  if (inside) {
    relation = inside.side === "support" ? "inside_support" : "inside_resistance";
    matchedZoneId = inside.id;
  } else if (nearest && distanceToZone(price, nearest) <= nearDistance) {
    relation = nearest.side === "support" ? "near_support" : "near_resistance";
    matchedZoneId = nearest.id;
  } else if (resistances.length && price > Math.max(...resistances.map((zone) => zone.high))) {
    relation = "above_resistance";
  } else if (supports.length && price < Math.min(...supports.map((zone) => zone.low))) {
    relation = "below_support";
  } else if (allZones.length) {
    relation = "between_zones";
  }
  return { side, price, distanceAmount: price - currentPrice, distancePercent: (price - currentPrice) / currentPrice * 100, relation, matchedZoneId };
}

function distanceToZone(price: number, zone: PriceZone): number {
  return price < zone.low ? zone.low - price : price > zone.high ? price - zone.high : 0;
}

function buildSummary(overall: MetricResult<TechnicalStrength>, analysis: TechnicalAnalysisResult, currentPrice: number | null, rules: TechnicalRuleSet): TechnicalMessage[] {
  if (overall.status === "unavailable") return [message("summary.insufficient", {}, ["data:insufficient"] )];
  const result = [message("summary.overall", { state: overall.value }, [`overall:${overall.value}`])];
  const resistance = analysis.resistances[0];
  const atr = analysis.atr14.status === "available" ? analysis.atr14.value.value : 0;
  if (currentPrice !== null && resistance && distanceToZone(currentPrice, resistance) <= Math.max(atr * rules.interpretation.nearLevelAtrMultiplier, currentPrice * rules.interpretation.nearLevelPricePercent)) {
    result.push(message("summary.near_resistance", { price: resistance.center }, [resistance.id]));
  } else if (analysis.shortTrend.status === "available") {
    result.push(message("summary.trend", { direction: analysis.shortTrend.value.direction }, ["trend:short"]));
  }
  return result;
}

function buildSignals(analysis: TechnicalAnalysisResult): TechnicalMessage[] {
  const result: TechnicalMessage[] = [];
  if (analysis.macd.status === "available" && analysis.macd.value.cross !== "none") result.push(message(`signal.macd_${analysis.macd.value.cross}`, {}, [`macd:${analysis.macd.value.cross}`]));
  if (analysis.marketStructure.status === "available") result.push(message(`signal.structure_${analysis.marketStructure.value.state}`, {}, [`structure:${analysis.marketStructure.value.state}`]));
  if (analysis.volume.status === "available") result.push(message(`signal.volume_${analysis.volume.value.relation}`, { ratio: analysis.volume.value.ratio }, [`volume:${analysis.volume.value.relation}`]));
  analysis.patterns.forEach((pattern) => result.push(message(`signal.pattern_${pattern.type}`, {}, [pattern.id])));
  return result.slice(0, 8);
}

function buildRisks(analysis: TechnicalAnalysisResult, currentPrice: number | null, rules: TechnicalRuleSet): TechnicalMessage[] {
  const result: TechnicalMessage[] = [];
  if (analysis.rsi14.status === "available" && (analysis.rsi14.value.zone === "overbought" || analysis.rsi14.value.zone === "oversold")) {
    result.push(message(`risk.rsi_${analysis.rsi14.value.zone}`, { value: analysis.rsi14.value.value }, [`rsi:${analysis.rsi14.value.zone}`]));
  }
  if (analysis.atr14.status === "available" && analysis.atr14.value.volatility === "high") result.push(message("risk.high_volatility", { percent: analysis.atr14.value.percent }, ["atr:high"]));
  const resistance = analysis.resistances[0];
  if (currentPrice !== null && resistance) {
    const threshold = Math.max(analysis.atr14.status === "available" ? analysis.atr14.value.value * rules.interpretation.nearLevelAtrMultiplier : 0, currentPrice * rules.interpretation.nearLevelPricePercent);
    if (distanceToZone(currentPrice, resistance) <= threshold) result.push(message("risk.near_resistance", { price: resistance.center }, [resistance.id]));
  }
  return result;
}

function buildWatchConditions(analysis: TechnicalAnalysisResult): TechnicalWatchCondition[] {
  const result: TechnicalWatchCondition[] = [];
  const resistance = analysis.resistances[0];
  if (resistance) result.push(condition("resistance_breakout", analysis.interval, resistance, "close", "crosses_above", resistance.high, 1, 1.5));
  const support = analysis.supports[0];
  if (support) {
    result.push(condition("support_hold", analysis.interval, support, "low", "enters_zone_then_closes_above", support.center, 3, null));
    result.push(condition("support_breakdown", analysis.interval, support, "close", "crosses_below", support.low, 1, 1.5));
  }
  return result;
}

function condition(kind: TechnicalWatchCondition["kind"], interval: TechnicalWatchCondition["interval"], zone: PriceZone, field: "close" | "low", operator: TechnicalWatchCondition["trigger"]["operator"], value: number, confirmationBars: number, minimumVolumeRatio: number | null): TechnicalWatchCondition {
  return {
    id: `condition:${kind}:${zone.id}`,
    kind,
    interval,
    zone,
    trigger: { field, operator, value, confirmationBars, minimumVolumeRatio },
    message: message(`condition.${kind}`, { price: value }, [zone.id])
  };
}

function collectLimitations(analysis: TechnicalAnalysisResult): string[] {
  const result = [...analysis.warnings];
  for (const [name, metric] of Object.entries({ ...analysis.movingAverages, macd: analysis.macd, rsi14: analysis.rsi14, atr14: analysis.atr14, volume: analysis.volume, shortTrend: analysis.shortTrend, mediumTrend: analysis.mediumTrend, marketStructure: analysis.marketStructure })) {
    if (metric.status === "unavailable") result.push(`${name}:${metric.reason}:${metric.actualPoints}/${metric.requiredPoints}`);
  }
  return result;
}

function message(code: string, params: Record<string, string | number>, evidenceIds: string[]): TechnicalMessage {
  return { code, params, evidenceIds };
}
