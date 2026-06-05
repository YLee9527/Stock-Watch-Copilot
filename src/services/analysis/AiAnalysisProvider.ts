import type {
  AiAnalysisProviderId,
  AiAnalysisProviderType,
  AiProviderStatus,
  MarketProviderSettings,
  StockAnalysisReport,
  StockAnalysisRequest
} from "../../types/domain";

export type AiAnalysisProviderDescriptor = {
  id: AiAnalysisProviderId;
  displayName: string;
  providerType: AiAnalysisProviderType;
  enabled: boolean;
};

export interface AiAnalysisProvider {
  readonly id: AiAnalysisProviderId;
  readonly displayName: string;
  readonly providerType: AiAnalysisProviderType;
  readonly enabled: boolean;

  checkStatus(settings: MarketProviderSettings): Promise<AiProviderStatus>;
  runAnalysis(request: StockAnalysisRequest): Promise<StockAnalysisReport>;
  loadLatest(stockCardId: string): Promise<StockAnalysisReport | null>;
  loadHistory(stockCardId: string): Promise<StockAnalysisReport[]>;
}

export function toAiProviderDescriptor(provider: AiAnalysisProvider): AiAnalysisProviderDescriptor {
  return {
    id: provider.id,
    displayName: provider.displayName,
    providerType: provider.providerType,
    enabled: provider.enabled
  };
}
