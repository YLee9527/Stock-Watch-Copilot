import type { KLine, ProviderId, Quote } from "../domain/types";

export type MarketDataCapability =
  | "realtimeQuotes"
  | "batchQuotes"
  | "kline"
  | "intradayTrades"
  | "largeBillSummary"
  | "largeBillCount"
  | "largeBillList"
  | "priceDistribution"
  | "basicVariables";

export interface ProviderHealth {
  providerId: ProviderId;
  ok: boolean;
  latencyMs?: number;
  lastCheckedAt: string;
  lastError?: string;
  capabilities: readonly MarketDataCapability[];
}

export interface MarketDataProvider {
  id: ProviderId;
  displayName: string;
  capabilities: readonly MarketDataCapability[];
  healthCheck(): Promise<ProviderHealth>;
  fetchQuotes(symbols: string[]): Promise<Quote[]>;
  fetchKLines(symbol: string, scaleMinutes: number, limit: number): Promise<KLine[]>;
}

export function hasCapability(provider: MarketDataProvider, capability: MarketDataCapability) {
  return provider.capabilities.includes(capability);
}
