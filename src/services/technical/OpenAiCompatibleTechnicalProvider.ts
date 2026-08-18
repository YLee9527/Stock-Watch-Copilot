import type { ChartInterval, TechnicalAiReport, TechnicalAiRequest } from "../../types/domain";
import type { StorageService } from "../storage/StorageService";
import type { TechnicalAiProvider } from "./TechnicalAiProvider";

export class OpenAiCompatibleTechnicalProvider implements TechnicalAiProvider {
  readonly id = "openai-compatible" as const;

  constructor(private readonly storage: StorageService) {}

  run(request: TechnicalAiRequest): Promise<TechnicalAiReport> {
    return this.storage.runTechnicalAiAnalysis(request);
  }

  loadLatest(stockCardId: string, interval: ChartInterval): Promise<TechnicalAiReport | null> {
    return this.storage.loadLatestTechnicalAiReport(stockCardId, interval);
  }

  loadHistory(stockCardId: string, interval: ChartInterval): Promise<TechnicalAiReport[]> {
    return this.storage.loadTechnicalAiReports(stockCardId, interval);
  }
}
