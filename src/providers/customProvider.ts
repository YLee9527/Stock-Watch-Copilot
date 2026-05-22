import type { KLine, Quote } from "../domain/types";
import type { MarketDataProvider, ProviderHealth } from "./marketDataProvider";

export class CustomProvider implements MarketDataProvider {
  id = "custom" as const;
  displayName = "CustomProvider";
  capabilities = [] as const;

  async healthCheck(): Promise<ProviderHealth> {
    return {
      providerId: this.id,
      ok: false,
      lastCheckedAt: new Date().toISOString(),
      lastError: "CustomProvider is a configuration placeholder in MVP.",
      capabilities: [],
    };
  }

  async fetchQuotes(): Promise<Quote[]> {
    return [];
  }

  async fetchKLines(): Promise<KLine[]> {
    return [];
  }
}
