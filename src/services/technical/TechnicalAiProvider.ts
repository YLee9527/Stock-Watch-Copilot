import type { ChartInterval, TechnicalAiReport, TechnicalAiRequest } from "../../types/domain";

export interface TechnicalAiProvider {
  readonly id: TechnicalAiRequest["analysisProviderId"];
  run(request: TechnicalAiRequest): Promise<TechnicalAiReport>;
  loadLatest(stockCardId: string, interval: ChartInterval): Promise<TechnicalAiReport | null>;
  loadHistory(stockCardId: string, interval: ChartInterval): Promise<TechnicalAiReport[]>;
}
