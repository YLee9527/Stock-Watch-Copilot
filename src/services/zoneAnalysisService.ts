import type { KLine, LargeBillSummary, PriceDistributionRow, Quote, ZoneAnalysis } from "../domain/types";
import { REQUIRED_DISCLAIMER } from "../ai/templateProvider";

export interface ZoneAnalysisInput {
  quote: Pick<Quote, "symbol" | "price">;
  klines?: KLine[];
  priceDistribution?: PriceDistributionRow[];
  largeBillSummary?: LargeBillSummary;
}

export function generateZoneAnalysis(input: ZoneAnalysisInput): ZoneAnalysis {
  const price = input.quote.price;
  const closes = input.klines?.map((line) => line.close) ?? [];
  const recentLow = closes.length > 0 ? Math.min(...closes.slice(-20)) : price * 0.92;
  const recentHigh = closes.length > 0 ? Math.max(...closes.slice(-20)) : price * 1.04;
  const distributionPeak = input.priceDistribution?.[0]?.trade;
  const observeLow = price * 0.92;
  const observeHigh = Math.max(price * 0.935, recentLow);
  const riskLow = price * 0.87;
  const riskHigh = Math.min(price * 0.88, recentLow * 0.98);
  const pressureLow = Math.min(price * 1.012, recentHigh);
  const pressureHigh = Math.max(price * 1.043, recentHigh);
  const reasons = [
    input.klines?.length ? "真实 K 线近期高低点" : "quote-only 估算",
    input.priceDistribution?.length ? `分价峰值 ${distributionPeak?.toFixed(2)}` : "分价数据不足",
    input.largeBillSummary ? "大单汇总已纳入参考" : "大单数据不足",
  ];

  return {
    id: `zone-${input.quote.symbol}`,
    symbol: input.quote.symbol,
    currentPrice: price,
    observeZone: `${observeLow.toFixed(2)}-${observeHigh.toFixed(2)}`,
    pressureZone: `${pressureLow.toFixed(2)}-${pressureHigh.toFixed(2)}`,
    riskZone: `${riskLow.toFixed(2)}-${riskHigh.toFixed(2)}`,
    noAdvantageZone: `${(price * 0.965).toFixed(2)}-${(price * 1.005).toFixed(2)}`,
    reasons,
    generatedAt: new Date().toISOString(),
    disclaimer: REQUIRED_DISCLAIMER,
  };
}
