import type {
  MarketProviderDescriptor,
  MarketProviderId,
  MarketProviderSettings,
  ChartRequest,
  NormalizedChartSeries,
  NormalizedQuote,
  ProviderResult,
  ProviderCapability,
  ProviderHealth,
  StockIdentity
} from "../../types/domain";

export interface MarketDataProvider {
  id: MarketProviderId;
  name: string;
  description: string;
  capability: ProviderCapability;
  getQuote(input: StockIdentity): Promise<ProviderResult<NormalizedQuote>>;
  getQuotes(inputs: StockIdentity[]): Promise<ProviderResult<NormalizedQuote>[]>;
  getChartSeries(input: StockIdentity, request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>>;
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
