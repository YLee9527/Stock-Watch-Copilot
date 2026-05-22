import { CustomProvider } from "./customProvider";
import { LocalCacheProvider } from "./localCacheProvider";
import type { MarketDataCapability, MarketDataProvider } from "./marketDataProvider";
import { hasCapability } from "./marketDataProvider";
import { MockProvider } from "./mockProvider";
import { SinaFinanceProvider } from "./sinaFinanceProvider";

export class ProviderRegistry {
  private readonly providers: MarketDataProvider[];

  constructor(providers: MarketDataProvider[]) {
    this.providers = providers;
  }

  all() {
    return [...this.providers];
  }

  capableOf(capability: MarketDataCapability) {
    return this.providers.filter((provider) => hasCapability(provider, capability));
  }
}

export const providerRegistry = new ProviderRegistry([
  new SinaFinanceProvider(),
  new LocalCacheProvider(),
  new MockProvider(),
  new CustomProvider(),
]);
