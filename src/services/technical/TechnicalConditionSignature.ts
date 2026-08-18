import type { ChartInterval, MarketType, TechnicalAlertCondition } from "../../types/domain";

export const TECHNICAL_CONDITION_SIGNATURE_VERSION = "technical-condition-signature-v1";

export type TechnicalConditionSignature = {
  signatureVersion: typeof TECHNICAL_CONDITION_SIGNATURE_VERSION;
  conditionSignature: string;
};

export function createTechnicalConditionSignature(input: {
  stockCardId: string;
  market: MarketType;
  symbol: string;
  interval: ChartInterval;
  condition: TechnicalAlertCondition;
  technicalRulesVersion: string;
  alertEvaluatorContractVersion: string;
}): TechnicalConditionSignature {
  assertFiniteNumbers(input.condition);
  return {
    signatureVersion: TECHNICAL_CONDITION_SIGNATURE_VERSION,
    conditionSignature: stableJson({
      stockCardId: input.stockCardId,
      market: input.market,
      symbol: input.symbol,
      interval: input.interval,
      condition: input.condition,
      technicalRulesVersion: input.technicalRulesVersion,
      alertEvaluatorContractVersion: input.alertEvaluatorContractVersion
    })
  };
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(Object.is(value, -0) ? 0 : value);
}

function assertFiniteNumbers(value: unknown): void {
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("technical condition contains a non-finite number");
  if (Array.isArray(value)) value.forEach(assertFiniteNumbers);
  else if (value && typeof value === "object") Object.values(value as Record<string, unknown>).forEach(assertFiniteNumbers);
}
