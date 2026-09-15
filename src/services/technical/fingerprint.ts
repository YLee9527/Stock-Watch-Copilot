import type {
  KLinePoint,
  KLineSeries,
  NormalizedQuote,
  TechnicalAiQuoteSnapshot
} from "../../types/domain";

export function stableFingerprint(value: unknown): string {
  const canonical = stableStringify(value);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= BigInt(canonical.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * prime);
  }
  return hash.toString(16).padStart(16, "0");
}

export function createSourceFingerprint(series: KLineSeries, points: KLinePoint[]): string {
  return stableFingerprint({
    market: series.market,
    symbol: series.symbol,
    interval: series.interval,
    chartProviderId: series.chartProviderId,
    points: points.map((point) => [point.time, point.open, point.high, point.low, point.close, point.volume])
  });
}

export function createAnalysisInputFingerprint(input: {
  sourceFingerprint: string;
  rulesVersion: string;
  currentPrice: number | null;
  plannedBuyPrice: number | null;
  plannedSellPrice: number | null;
}): string {
  return stableFingerprint(input);
}

export function toTechnicalAiQuoteSnapshot(quote: NormalizedQuote | undefined, fallbackProviderId: TechnicalAiQuoteSnapshot["quoteProviderId"]): TechnicalAiQuoteSnapshot {
  return {
    price: quote?.price ?? null,
    previousClose: quote?.previousClose ?? null,
    open: quote?.open ?? null,
    high: quote?.high ?? null,
    low: quote?.low ?? null,
    changeAmount: quote?.changeAmount ?? null,
    changePercent: quote?.changePercent ?? null,
    volume: quote?.volume ?? null,
    turnoverAmount: quote?.turnoverAmount ?? null,
    quoteProviderId: quote?.quoteProviderId ?? fallbackProviderId,
    tradingDate: quote?.tradingDate ?? null,
    tradingTime: quote?.tradingTime ?? null
  };
}

export function createAiInputFingerprint(input: {
  analysisInputFingerprint: string;
  quote: TechnicalAiQuoteSnapshot;
  chartImageSourceFingerprint: string | null;
  analysisProviderId: string;
  model: string;
  aiContractVersion: string;
}): string {
  return stableFingerprint(input);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}
