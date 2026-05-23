import type { BasicVariables, IntradayPageSummary, KLine, LargeBillSummary, PriceDistributionRow, ProviderId, Quote, TransactionHtmlSummary } from "../domain/types";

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
  fetchIntradayPageSummary?(symbol: string, tradeDate: string): Promise<IntradayPageSummary>;
  fetchTransactionHtmlSummary?(symbol: string, tradeDate: string, page: number): Promise<TransactionHtmlSummary>;
  fetchLargeBillSummary?(symbol: string, tradeDate: string): Promise<LargeBillSummary | null>;
  fetchLargeBillCount?(symbol: string, tradeDate: string): Promise<number>;
  fetchPriceDistribution?(symbol: string): Promise<PriceDistributionRow[]>;
  fetchBasicVariables?(symbol: string): Promise<BasicVariables>;
}

export function hasCapability(provider: MarketDataProvider, capability: MarketDataCapability) {
  return provider.capabilities.includes(capability);
}
