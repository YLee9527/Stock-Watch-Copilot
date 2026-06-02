import type {
  MarketProviderDescriptor,
  MarketProviderId,
  MarketProviderSettings,
  NormalizedQuote,
  ProviderCapability,
  ProviderHealth,
  StockIdentity
} from "../../types/domain";

export interface MarketDataProvider {
  id: MarketProviderId;
  name: string;
  description: string;
  capability: ProviderCapability;
  getQuote(input: StockIdentity): Promise<NormalizedQuote>;
  getQuotes(inputs: StockIdentity[]): Promise<NormalizedQuote[]>;
  healthCheck(): Promise<ProviderHealth>;
  configure?(settings: MarketProviderSettings): void;
}

export function toProviderDescriptor(provider: MarketDataProvider): MarketProviderDescriptor {
  return {
    id: provider.id,
    name: provider.name,
    description: provider.description,
    capability: provider.capability,
    enabled: true
  };
}
