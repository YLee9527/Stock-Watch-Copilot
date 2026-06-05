import type {
  AiProviderStatus,
  MarketProviderSettings,
  StockAnalysisReport,
  StockAnalysisRequest
} from "../../../types/domain";
import type { StorageService } from "../../storage/StorageService";
import type { AiAnalysisProvider } from "../AiAnalysisProvider";

export class OpenAiCompatibleAnalysisProvider implements AiAnalysisProvider {
  readonly id = "openai-compatible" as const;
  readonly displayName = "OpenAI Compatible";
  readonly providerType = "openai-compatible" as const;
  readonly enabled = true;

  constructor(private readonly storage: StorageService) {}

  checkStatus(settings: MarketProviderSettings): Promise<AiProviderStatus> {
    return this.storage.checkAiProviderStatus({
      providerId: this.id,
      baseUrl: settings.openaiCompatibleBaseUrl,
      model: settings.openaiCompatibleModel
    });
  }

  runAnalysis(request: StockAnalysisRequest): Promise<StockAnalysisReport> {
    return this.storage.runStockAnalysis(request);
  }

  loadLatest(stockCardId: string): Promise<StockAnalysisReport | null> {
    return this.storage.loadLatestStockAnalysisReport(stockCardId);
  }

  loadHistory(stockCardId: string): Promise<StockAnalysisReport[]> {
    return this.storage.loadStockAnalysisReports(stockCardId);
  }
}
