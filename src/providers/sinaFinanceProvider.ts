import { invoke } from "@tauri-apps/api/core";
import type { BasicVariables, IntradayPageSummary, KLine, LargeBillSummary, PriceDistributionRow, Quote, TransactionHtmlSummary } from "../domain/types";
import type { MarketDataProvider, ProviderHealth } from "./marketDataProvider";

export class SinaFinanceProvider implements MarketDataProvider {
  id = "sina" as const;
  displayName = "SinaFinanceProvider";
  capabilities = [
    "realtimeQuotes",
    "batchQuotes",
    "kline",
    "intradayTrades",
    "largeBillSummary",
    "largeBillCount",
    "largeBillList",
    "priceDistribution",
    "basicVariables",
  ] as const;

  async healthCheck(): Promise<ProviderHealth> {
    const startedAt = performance.now();
    try {
      await invoke<number>("sina_fetch_system_time");
      return {
        providerId: this.id,
        ok: true,
        latencyMs: Math.round(performance.now() - startedAt),
        lastCheckedAt: new Date().toISOString(),
        capabilities: [...this.capabilities],
      };
    } catch (error) {
      return {
        providerId: this.id,
        ok: false,
        lastCheckedAt: new Date().toISOString(),
        lastError: error instanceof Error ? error.message : String(error),
        capabilities: [...this.capabilities],
      };
    }
  }

  async fetchQuotes(symbols: string[]): Promise<Quote[]> {
    return invoke<Quote[]>("sina_fetch_quotes", { symbols });
  }

  async fetchKLines(symbol: string, scaleMinutes: number, limit: number): Promise<KLine[]> {
    return invoke<KLine[]>("sina_fetch_klines", { symbol, scaleMinutes, limit });
  }

  async fetchIntradayPageSummary(symbol: string, tradeDate: string): Promise<IntradayPageSummary> {
    return invoke<IntradayPageSummary>("sina_fetch_intraday_page_summary", { symbol, tradeDate });
  }

  async fetchTransactionHtmlSummary(symbol: string, tradeDate: string, page: number): Promise<TransactionHtmlSummary> {
    return invoke<TransactionHtmlSummary>("sina_fetch_transaction_html_summary", { symbol, tradeDate, page });
  }

  async fetchLargeBillSummary(symbol: string, tradeDate: string): Promise<LargeBillSummary | null> {
    return invoke<LargeBillSummary | null>("sina_fetch_large_bill_summary", { symbol, tradeDate });
  }

  async fetchLargeBillCount(symbol: string, tradeDate: string): Promise<number> {
    return invoke<number>("sina_fetch_large_bill_count", { symbol, tradeDate });
  }

  async fetchPriceDistribution(symbol: string): Promise<PriceDistributionRow[]> {
    return invoke<PriceDistributionRow[]>("sina_fetch_price_distribution", { symbol });
  }

  async fetchBasicVariables(symbol: string): Promise<BasicVariables> {
    return invoke<BasicVariables>("sina_fetch_basic_variables", { symbol });
  }
}
