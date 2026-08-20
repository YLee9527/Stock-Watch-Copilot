import type {
  AiAnalysisHorizon,
  AiAnalysisType,
  AiProviderStatus,
  AiNewsSnapshot,
  MarketProviderSettings,
  NormalizedQuote,
  StockAnalysisReport,
  StockAnalysisRequest,
  StockCard
} from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";
import { identityKey } from "../market/MarketDataService";
import { AiAnalysisProviderRegistry } from "./AiAnalysisProviderRegistry";

export type RunStockAnalysisInput = {
  card: StockCard;
  quote?: NormalizedQuote;
  quotes: Map<string, NormalizedQuote>;
  settings: MarketProviderSettings;
  language: SupportedLanguage;
  latestReport?: StockAnalysisReport | null;
  analysisType?: AiAnalysisType;
  analysisHorizon?: AiAnalysisHorizon;
  newsSnapshot: AiNewsSnapshot;
};

export class AiAnalysisService {
  constructor(private readonly registry: AiAnalysisProviderRegistry) {}

  checkProviderStatus(settings: MarketProviderSettings): Promise<AiProviderStatus> {
    return this.registry.get(settings.aiAnalysisProviderId).checkStatus(settings);
  }

  runAnalysis(input: RunStockAnalysisInput): Promise<StockAnalysisReport> {
    const analysisType = input.analysisType ?? input.settings.defaultAnalysisType;
    const analysisHorizon = input.analysisHorizon ?? input.settings.defaultAnalysisHorizon;
    const request: StockAnalysisRequest = {
      stockCardId: input.card.id,
      market: input.card.market,
      symbol: input.card.symbol,
      stockName: input.quote?.name ?? input.card.name,
      currentQuote: input.quote ?? null,
      quoteUpdatedAt: input.quote?.updatedAt ?? null,
      plannedBuyPrice: input.card.plannedBuyPrice,
      plannedSellPrice: input.card.plannedSellPrice,
      nearPriceThreshold: input.settings.nearPriceThreshold,
      quoteProviderId: input.settings.quoteProviderId,
      recentQuoteCache: collectRecentQuoteCache(input.card, input.quotes),
      analysisProviderId: input.settings.aiAnalysisProviderId,
      outputLanguage: input.language,
      analysisType,
      analysisHorizon,
      analysisDepth: analysisType,
      timeoutMs: input.settings.aiAnalysisTimeoutMs,
      newsSnapshot: input.newsSnapshot,
      latestAnalysisResult: input.latestReport ?? null
    };

    return this.registry.get(input.settings.aiAnalysisProviderId).runAnalysis(request);
  }

  loadLatest(stockCardId: string, settings: MarketProviderSettings): Promise<StockAnalysisReport | null> {
    return this.registry.get(settings.aiAnalysisProviderId).loadLatest(stockCardId);
  }

  loadHistory(stockCardId: string, settings: MarketProviderSettings): Promise<StockAnalysisReport[]> {
    return this.registry.get(settings.aiAnalysisProviderId).loadHistory(stockCardId);
  }
}

function collectRecentQuoteCache(card: StockCard, quotes: Map<string, NormalizedQuote>): NormalizedQuote[] {
  const current = quotes.get(identityKey(card));
  return current ? [current] : [];
}
