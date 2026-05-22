import { invoke } from "@tauri-apps/api/core";
import type { KLine, Quote } from "../domain/types";
import type { MarketDataProvider, ProviderHealth } from "./marketDataProvider";

export class SinaFinanceProvider implements MarketDataProvider {
  id = "sina" as const;
  displayName = "SinaFinanceProvider";
  capabilities = ["realtimeQuotes", "batchQuotes", "kline"] as const;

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
}
