import type { MarketProviderId } from "../../types/domain";
import type { MarketDataProvider } from "./MarketDataProvider";
import { MockProvider } from "./providers/MockProvider";
import { SinaProvider } from "./providers/SinaProvider";
import { TencentProvider } from "./providers/TencentProvider";

export class ProviderRegistry {
  private readonly providers: Record<MarketProviderId, MarketDataProvider>;

  constructor() {
    this.providers = {
      tencent: new TencentProvider(),
      sina: new SinaProvider(),
      mock: new MockProvider()
    };
  }

  get(providerId: MarketProviderId): MarketDataProvider {
    return this.providers[providerId] ?? this.providers.mock;
  }

  list(): MarketDataProvider[] {
    return Object.values(this.providers);
  }
}
