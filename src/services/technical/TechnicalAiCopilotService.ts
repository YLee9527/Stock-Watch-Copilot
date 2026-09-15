import type {
  MarketProviderSettings,
  NormalizedQuote,
  StockCard,
  TechnicalAiReport,
  TechnicalAiRequest,
  TechnicalAiResult,
  TechnicalAnalysisResult,
  TechnicalInterpretationResult,
  TechnicalReportStaleReason,
  TechnicalReportStaleness
} from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";
import { TECHNICAL_AI_CONTRACT_VERSION } from "./TechnicalAnalysisConfig";
import type { TechnicalAiProvider } from "./TechnicalAiProvider";
import { createAiInputFingerprint, toTechnicalAiQuoteSnapshot } from "./fingerprint";

export class TechnicalAiCopilotService {
  constructor(private readonly provider: TechnicalAiProvider) {}

  createRequest(input: {
    card: StockCard;
    quote?: NormalizedQuote;
    chartImage?: TechnicalAiRequest["chartImage"];
    analysis: TechnicalAnalysisResult;
    interpretation: TechnicalInterpretationResult;
    settings: MarketProviderSettings;
    language: SupportedLanguage;
  }): TechnicalAiRequest {
    const quote = toTechnicalAiQuoteSnapshot(input.quote, input.settings.quoteProviderId);
    const aiInputFingerprint = createAiInputFingerprint({
      analysisInputFingerprint: input.interpretation.analysisInputFingerprint,
      quote,
      chartImageSourceFingerprint: input.chartImage?.sourceFingerprint ?? null,
      analysisProviderId: input.settings.aiAnalysisProviderId,
      model: input.settings.openaiCompatibleModel,
      aiContractVersion: TECHNICAL_AI_CONTRACT_VERSION
    });
    return {
      stockCardId: input.card.id,
      market: input.card.market,
      symbol: input.card.symbol,
      stockName: input.quote?.name ?? input.card.name,
      interval: input.analysis.interval,
      chartProviderId: input.analysis.chartProviderId,
      analysisProviderId: input.settings.aiAnalysisProviderId,
      model: input.settings.openaiCompatibleModel,
      outputLanguage: input.language,
      timeoutMs: input.settings.aiAnalysisTimeoutMs,
      rulesVersion: input.analysis.rulesVersion,
      aiContractVersion: TECHNICAL_AI_CONTRACT_VERSION,
      sourceFingerprint: input.analysis.sourceFingerprint,
      analysisInputFingerprint: input.interpretation.analysisInputFingerprint,
      aiInputFingerprint,
      quote,
      chartImage: input.chartImage,
      plannedBuyPrice: input.card.plannedBuyPrice,
      plannedSellPrice: input.card.plannedSellPrice,
      analysis: input.analysis,
      interpretation: input.interpretation,
      evidenceIds: collectEvidenceIds(input.analysis, input.interpretation)
    };
  }

  run(request: TechnicalAiRequest): Promise<TechnicalAiReport> {
    return this.provider.run(request);
  }

  loadLatest(stockCardId: string, interval: TechnicalAiRequest["interval"]): Promise<TechnicalAiReport | null> {
    return this.provider.loadLatest(stockCardId, interval);
  }

  loadHistory(stockCardId: string, interval: TechnicalAiRequest["interval"]): Promise<TechnicalAiReport[]> {
    return this.provider.loadHistory(stockCardId, interval);
  }
}

export function parseTechnicalAiResult(report: TechnicalAiReport | null): TechnicalAiResult | null {
  if (!report || report.status !== "success") return null;
  try {
    return JSON.parse(report.resultJson) as TechnicalAiResult;
  } catch {
    return null;
  }
}

export function evaluateTechnicalReportStaleness(report: TechnicalAiReport, current: TechnicalAiRequest | null): TechnicalReportStaleness {
  if (!current) return { status: "unknown", reason: "current_input_unavailable" };
  if (report.aiInputFingerprint === current.aiInputFingerprint) return { status: "current" };
  const reasons = new Set<TechnicalReportStaleReason>();
  const previous = parseRequest(report.inputSnapshotJson);
  if (report.sourceFingerprint !== current.sourceFingerprint) reasons.add("chart_data_changed");
  if (report.rulesVersion !== current.rulesVersion) reasons.add("technical_rules_changed");
  if (report.aiContractVersion !== current.aiContractVersion) reasons.add("ai_contract_changed");
  if (report.analysisProviderId !== current.analysisProviderId || report.model !== current.model) reasons.add("ai_provider_config_changed");
  if (previous) {
    if (previous.plannedBuyPrice !== current.plannedBuyPrice || previous.plannedSellPrice !== current.plannedSellPrice) reasons.add("plan_price_changed");
    if (JSON.stringify(previous.quote) !== JSON.stringify(current.quote)) reasons.add("quote_changed");
  } else if (report.analysisInputFingerprint !== current.analysisInputFingerprint) {
    reasons.add("quote_changed");
  }
  if (reasons.size === 0) reasons.add("quote_changed");
  return { status: "stale", reasons: [...reasons] };
}

function collectEvidenceIds(analysis: TechnicalAnalysisResult, interpretation: TechnicalInterpretationResult): string[] {
  const ids = new Set<string>(["data:technical-analysis", `source:${analysis.sourceFingerprint}`]);
  interpretation.summary.forEach((item) => item.evidenceIds.forEach((id) => ids.add(id)));
  interpretation.signals.forEach((item) => item.evidenceIds.forEach((id) => ids.add(id)));
  interpretation.risks.forEach((item) => item.evidenceIds.forEach((id) => ids.add(id)));
  interpretation.watchConditions.forEach((item) => {
    ids.add(item.id);
    item.message.evidenceIds.forEach((id) => ids.add(id));
  });
  interpretation.supports.forEach((zone) => ids.add(zone.id));
  interpretation.resistances.forEach((zone) => ids.add(zone.id));
  if (interpretation.plannedBuy) ids.add("plan:buy");
  if (interpretation.plannedSell) ids.add("plan:sell");
  return [...ids];
}

function parseRequest(value: string): TechnicalAiRequest | null {
  try {
    return JSON.parse(value) as TechnicalAiRequest;
  } catch {
    return null;
  }
}
