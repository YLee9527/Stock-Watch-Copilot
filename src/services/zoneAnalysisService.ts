import type { ZoneAnalysis } from "../domain/types";
import type { MockQuote } from "../mocks/marketMock";
import { REQUIRED_DISCLAIMER } from "../ai/templateProvider";

export function generateZoneAnalysis(quote: MockQuote): ZoneAnalysis {
  const price = quote.price;
  const observeLow = price * 0.92;
  const observeHigh = price * 0.935;
  const riskLow = price * 0.87;
  const riskHigh = price * 0.88;
  const pressureLow = price * 1.012;
  const pressureHigh = price * 1.043;

  return {
    id: `zone-${quote.symbol}`,
    symbol: quote.symbol,
    currentPrice: price,
    observeZone: `${observeLow.toFixed(2)}-${observeHigh.toFixed(2)}`,
    pressureZone: `${pressureLow.toFixed(2)}-${pressureHigh.toFixed(2)}`,
    riskZone: `${riskLow.toFixed(2)}-${riskHigh.toFixed(2)}`,
    noAdvantageZone: `${(price * 0.965).toFixed(2)}-${(price * 1.005).toFixed(2)}`,
    reasons: ["近期高低点估算", "成交活跃度提升", "持仓计划需要风险优先"],
    generatedAt: new Date().toISOString(),
    disclaimer: REQUIRED_DISCLAIMER,
  };
}
