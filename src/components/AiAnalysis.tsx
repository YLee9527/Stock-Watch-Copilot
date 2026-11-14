import { Select } from "./Select";
import { useEffect, useState } from "react";
import type {
  AiAnalysisHorizon,
  AiAnalysisResult,
  AiAnalysisType,
  AiProviderStatus,
  StockAnalysisReport
} from "../types/domain";
import { parseAiAnalysisResult } from "../services/analysis/analysisResult";
import { useI18n } from "../services/i18n/useI18n";
import { formatPrice, formatTime } from "../utils/format";

export type AiAnalysisCardState = {
  providerStatus: AiProviderStatus | null;
  latestReport: StockAnalysisReport | null;
  running: boolean;
  errorMessage: string | null;
  defaultAnalysisType: AiAnalysisType;
  defaultAnalysisHorizon: AiAnalysisHorizon;
};

type AiObservationPanelProps = {
  state: AiAnalysisCardState;
  onRun: (analysisType: AiAnalysisType, analysisHorizon: AiAnalysisHorizon) => void;
  onOpenFull: (report: StockAnalysisReport) => void;
  onOpenHistory: () => void;
};

type AiAnalysisReportDialogProps = {
  report: StockAnalysisReport | null;
  onClose: () => void;
  onSetPlannedPrice?: (field: "plannedBuyPrice" | "plannedSellPrice", price: number) => void;
};

type AiAnalysisHistoryDialogProps = {
  open: boolean;
  reports: StockAnalysisReport[];
  latestReport: StockAnalysisReport | null;
  onClose: () => void;
  onOpenReport: (report: StockAnalysisReport) => void;
  onCompareReport: (report: StockAnalysisReport) => void;
};

type AiAnalysisCompareDialogProps = {
  latestReport: StockAnalysisReport | null;
  comparisonReport: StockAnalysisReport | null;
  onClose: () => void;
};

export function AiObservationPanel({ state, onRun, onOpenFull, onOpenHistory }: AiObservationPanelProps) {
  const { t } = useI18n();
  const [analysisType, setAnalysisType] = useState<AiAnalysisType>(state.defaultAnalysisType);
  const [analysisHorizon, setAnalysisHorizon] = useState<AiAnalysisHorizon>(state.defaultAnalysisHorizon);
  const providerUnavailable = state.providerStatus?.status !== "available";
  const latest = state.latestReport;

  useEffect(() => setAnalysisType(state.defaultAnalysisType), [state.defaultAnalysisType]);
  useEffect(() => setAnalysisHorizon(state.defaultAnalysisHorizon), [state.defaultAnalysisHorizon]);

  return (
    <section className="ai-observe" onClick={(event) => event.stopPropagation()}>
      <div className="ai-observe-head">
        <b>{t("analysis.title")}</b>
        <span className={providerUnavailable ? "ai-provider-state unavailable" : "ai-provider-state available"}>
          {state.providerStatus?.status === "available"
            ? t("analysis.providerAvailable")
            : state.providerStatus?.status === "checking"
              ? t("analysis.providerChecking")
              : t("analysis.providerUnavailable")}
        </span>
      </div>
      <div className="ai-controls">
        <Select value={analysisType} onChange={(event) => setAnalysisType(event.target.value as AiAnalysisType)}>
          <option value="quick">{t("analysis.typeQuick")}</option>
          <option value="deep">{t("analysis.typeDeep")}</option>
        </Select>
        <Select value={analysisHorizon} onChange={(event) => setAnalysisHorizon(event.target.value as AiAnalysisHorizon)}>
          <option value="short">{t("analysis.horizonShort")}</option>
          <option value="medium">{t("analysis.horizonMedium")}</option>
          <option value="long">{t("analysis.horizonLong")}</option>
        </Select>
      </div>
      {state.running ? <p className="ai-note">{t("analysis.analyzing")}</p> : null}
      {!state.running && state.errorMessage ? <p className="ai-note error">{state.errorMessage}</p> : null}
      {!state.running && providerUnavailable ? (
        <p className="ai-note">{state.providerStatus?.errorMessage ?? t("analysis.providerUnavailableDescription")}</p>
      ) : null}
      {latest ? (
        <AiSummary report={latest} onOpenFull={() => onOpenFull(latest)} onOpenHistory={onOpenHistory} />
      ) : !state.running && !state.errorMessage ? (
        <p className="ai-note">{t("analysis.empty")}</p>
      ) : null}
      <div className="ai-actions">
        <button
          className="solid-btn"
          type="button"
          disabled={state.running || providerUnavailable}
          onClick={() => onRun(analysisType, analysisHorizon)}
        >
          {latest ? t("analysis.update") : t("analysis.generate")}
        </button>
        <button className="ghost-btn" type="button" disabled={!latest} onClick={onOpenHistory}>
          {t("analysis.viewHistory")}
        </button>
      </div>
    </section>
  );
}

function AiSummary({
  report,
  onOpenFull,
  onOpenHistory
}: {
  report: StockAnalysisReport;
  onOpenFull: () => void;
  onOpenHistory: () => void;
}) {
  const { t } = useI18n();

  return (
    <div className="ai-summary">
      <div className="ai-summary-grid">
        <span>{t("analysis.referenceBuyRange")}</span>
        <b className="detail-buy">{formatRange(report.referenceBuyLow, report.referenceBuyHigh)}</b>
        <span>{t("analysis.referenceSellRange")}</span>
        <b className="detail-sell">{formatRange(report.referenceSellLow, report.referenceSellHigh)}</b>
        <span>{t("analysis.riskLevel")}</span>
        <b>{riskLabel(report.riskLevel, t)}</b>
        <span>{t("analysis.lastAnalyzedAt")}</span>
        <b>{formatOptionalTime(report.analysisCompletedAt)}</b>
        <span>{t("analysis.includesNews")}</span>
        <b>{report.hasNewsData ? t("analysis.newsIncluded") : t("analysis.newsNotIncluded")}</b>
        <span>{t("analysis.newsUpdatedAt")}</span>
        <b>{formatOptionalTime(report.newsDataUpdatedAt)}</b>
      </div>
      <p>{report.summary}</p>
      <div className="ai-inline-actions">
        <button className="ghost-btn" type="button" onClick={onOpenFull}>
          {t("analysis.viewFull")}
        </button>
        <button className="ghost-btn" type="button" onClick={onOpenHistory}>
          {t("analysis.viewHistory")}
        </button>
      </div>
    </div>
  );
}

export function AiAnalysisReportDialog({ report, onClose, onSetPlannedPrice }: AiAnalysisReportDialogProps) {
  const { t } = useI18n();
  if (!report) {
    return null;
  }

  const input = parseInputSnapshot(report.inputSnapshotJson);
  const buyPrice = report.referenceBuyHigh ?? report.referenceBuyLow;
  const sellPrice = report.referenceSellLow ?? report.referenceSellHigh;

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog analysis-dialog" role="dialog" aria-label={t("analysis.fullTitle")} onClick={(event) => event.stopPropagation()}>
        <header className="analysis-dialog-header">
          <div>
            <h3>{report.stockName}</h3>
            <p className="popover-note">
              {report.market} {report.symbol}
            </p>
          </div>
          <button className="ghost-btn icon-only" type="button" onClick={onClose} aria-label={t("dialog.close")}>
            x
          </button>
        </header>
        <AiAnalysisDetailContent report={report} currentPrice={input.currentPrice} />
        <div className="popover-actions">
          {onSetPlannedPrice ? (
            <>
              <button className="ghost-btn" type="button" disabled={buyPrice === null} onClick={() => buyPrice !== null && onSetPlannedPrice("plannedBuyPrice", buyPrice)}>
                {t("analysis.setPlannedBuy")}
              </button>
              <button className="ghost-btn" type="button" disabled={sellPrice === null} onClick={() => sellPrice !== null && onSetPlannedPrice("plannedSellPrice", sellPrice)}>
                {t("analysis.setPlannedSell")}
              </button>
            </>
          ) : null}
          <button className="solid-btn" type="button" onClick={onClose}>
            {t("dialog.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AiAnalysisDetailContent({
  report,
  currentPrice
}: {
  report: StockAnalysisReport;
  currentPrice?: number | null;
}) {
  const { t } = useI18n();
  const result = parseAiAnalysisResult(report);

  return (
    <>
      <div className="analysis-meta-grid">
        {currentPrice !== undefined ? <Meta label={t("detail.price")} value={formatPrice(currentPrice)} /> : null}
        <Meta label={t("analysis.analysisTime")} value={formatOptionalTime(report.analysisCompletedAt)} />
        <Meta label={t("analysis.quoteTime")} value={formatOptionalTime(report.quoteUpdatedAt)} />
        <Meta label={t("analysis.includesNews")} value={report.hasNewsData ? t("analysis.newsIncluded") : t("analysis.newsNotIncluded")} />
        <Meta label={t("analysis.newsUpdatedAt")} value={formatOptionalTime(report.newsDataUpdatedAt)} />
        <Meta label={t("analysis.riskLevel")} value={riskLabel(report.riskLevel, t)} />
      </div>
      <div className="analysis-section compact">
        <div>
          <span>{t("analysis.referenceBuyRange")}</span>
          <b className="detail-buy">{formatRange(report.referenceBuyLow, report.referenceBuyHigh)}</b>
        </div>
        <div>
          <span>{t("analysis.referenceSellRange")}</span>
          <b className="detail-sell">{formatRange(report.referenceSellLow, report.referenceSellHigh)}</b>
        </div>
      </div>
      <AnalysisBlock title={t("analysis.summary")} items={[report.summary]} />
      <AnalysisBlock title={t("analysis.newsSnapshot")} items={formatNews(result, t("analysis.newsUnavailable"))} />
      <AnalysisBlock title={t("analysis.quoteJudgments")} items={result?.quoteJudgments ?? []} />
      <AnalysisBlock title={t("analysis.newsJudgments")} items={result?.newsJudgments ?? []} />
      <AnalysisBlock title={t("analysis.aiReasoning")} items={result?.aiReasoning ?? []} />
      <AnalysisBlock title={t("analysis.keyReasons")} items={result?.keyReasons ?? []} />
      <AnalysisBlock title={t("analysis.mainRisks")} items={result?.mainRisks ?? []} />
      <AnalysisBlock title={t("analysis.watchPoints")} items={result?.watchPoints ?? []} />
      <AnalysisBlock title={t("analysis.limitations")} items={result?.limitations ?? []} />
      <p className="analysis-disclaimer">{result?.disclaimer || t("analysis.defaultDisclaimer")}</p>
    </>
  );
}

export function AiAnalysisHistoryDialog({
  open,
  reports,
  latestReport,
  onClose,
  onOpenReport,
  onCompareReport
}: AiAnalysisHistoryDialogProps) {
  const { t } = useI18n();
  if (!open) {
    return null;
  }

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog analysis-history-dialog" role="dialog" aria-label={t("analysis.historyTitle")} onClick={(event) => event.stopPropagation()}>
        <h3>{t("analysis.historyTitle")}</h3>
        <div className="analysis-history-list">
          {reports.length === 0 ? <p className="ai-note">{t("analysis.noHistory")}</p> : null}
          {reports.map((report) => {
            const isLatest = latestReport?.id === report.id;
            return (
              <article className="analysis-history-item" key={report.id}>
                <div className="analysis-history-head">
                  <b>{formatOptionalTime(report.analysisCompletedAt)}</b>
                  <span>{riskLabel(report.riskLevel, t)}</span>
                </div>
                <div className="analysis-history-meta">
                  <span>{analysisTypeLabel(report.analysisType, t)} / {analysisHorizonLabel(report.analysisHorizon, t)}</span>
                  <span>{t("analysis.quoteTime")}: {formatOptionalTime(report.quoteUpdatedAt)}</span>
                  <span>{t("analysis.referenceBuyRange")}: {formatRange(report.referenceBuyLow, report.referenceBuyHigh)}</span>
                  <span>{t("analysis.referenceSellRange")}: {formatRange(report.referenceSellLow, report.referenceSellHigh)}</span>
                  <span>{t("analysis.includesNews")}: {report.hasNewsData ? t("analysis.newsIncluded") : t("analysis.newsNotIncluded")}</span>
                </div>
                <p>{report.summary}</p>
                <div className="analysis-history-actions">
                  <button className="ghost-btn" type="button" onClick={() => onOpenReport(report)}>
                    {t("analysis.viewReport")}
                  </button>
                  {!isLatest ? (
                    <button className="ghost-btn" type="button" onClick={() => onCompareReport(report)}>
                      {t("analysis.compare")}
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
        <div className="popover-actions">
          <button className="solid-btn" type="button" onClick={onClose}>
            {t("dialog.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AiAnalysisCompareDialog({ latestReport, comparisonReport, onClose }: AiAnalysisCompareDialogProps) {
  const { t } = useI18n();
  if (!latestReport || !comparisonReport) {
    return null;
  }

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog analysis-dialog analysis-compare-dialog" role="dialog" aria-label={t("analysis.compareTitle")} onClick={(event) => event.stopPropagation()}>
        <header className="analysis-dialog-header">
          <div>
            <h3>{t("analysis.compareTitle")}</h3>
            <p className="popover-note">
              {latestReport.stockName} · {latestReport.market} {latestReport.symbol}
            </p>
          </div>
          <button className="ghost-btn icon-only" type="button" onClick={onClose} aria-label={t("dialog.close")}>
            x
          </button>
        </header>
        <div className="analysis-compare-grid">
          <AnalysisCompareColumn title={t("analysis.compareLatest")} report={latestReport} />
          <AnalysisCompareColumn title={t("analysis.compareSelected")} report={comparisonReport} />
        </div>
        <div className="popover-actions">
          <button className="solid-btn" type="button" onClick={onClose}>
            {t("dialog.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

function AnalysisCompareColumn({ title, report }: { title: string; report: StockAnalysisReport }) {
  const { t } = useI18n();
  const result = parseAiAnalysisResult(report);

  return (
    <section className="analysis-compare-column">
      <h4>{title}</h4>
      <div className="analysis-meta-grid compact-compare">
        <Meta label={t("analysis.parameters")} value={`${analysisTypeLabel(report.analysisType, t)} / ${analysisHorizonLabel(report.analysisHorizon, t)}`} />
        <Meta label={t("analysis.analysisTime")} value={formatOptionalTime(report.analysisCompletedAt)} />
        <Meta label={t("analysis.quoteTime")} value={formatOptionalTime(report.quoteUpdatedAt)} />
        <Meta label={t("analysis.riskLevel")} value={riskLabel(report.riskLevel, t)} />
        <Meta label={t("analysis.includesNews")} value={report.hasNewsData ? t("analysis.newsIncluded") : t("analysis.newsNotIncluded")} />
        <Meta label={t("analysis.referenceBuyRange")} value={formatRange(report.referenceBuyLow, report.referenceBuyHigh)} />
        <Meta label={t("analysis.referenceSellRange")} value={formatRange(report.referenceSellLow, report.referenceSellHigh)} />
      </div>
      <AnalysisBlock title={t("analysis.summary")} items={[report.summary]} />
      <AnalysisBlock title={t("analysis.keyReasons")} items={result?.keyReasons ?? []} />
      <AnalysisBlock title={t("analysis.mainRisks")} items={result?.mainRisks ?? []} />
      <AnalysisBlock title={t("analysis.watchPoints")} items={result?.watchPoints ?? []} />
    </section>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function AnalysisBlock({ title, items }: { title: string; items: string[] }) {
  const { t } = useI18n();
  const displayItems = items.length > 0 ? items : [t("analysis.notAvailable")];
  return (
    <section className="analysis-section">
      <h4>{title}</h4>
      <ul>
        {displayItems.map((item, index) => (
          <li key={`${title}-${index}`}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

function formatRange(low: number | null, high: number | null): string {
  if (low === null && high === null) {
    return "--";
  }
  if (low === null) {
    return formatPrice(high);
  }
  if (high === null) {
    return formatPrice(low);
  }
  return `${formatPrice(low)} - ${formatPrice(high)}`;
}

function formatNews(result: AiAnalysisResult | null, fallback: string): string[] {
  if (!result?.newsSnapshot.hasNewsData) {
    return [result?.newsSnapshot.unavailableReason ?? fallback];
  }

  return result.newsSnapshot.items.map((item) => {
    const publishedAt = item.publishedAt ? ` · ${formatTime(item.publishedAt)}` : "";
    return `${item.sourceName}${publishedAt}: ${item.title}${item.summary ? ` - ${item.summary}` : ""}`;
  });
}

function riskLabel(riskLevel: string, t: (key: any) => string): string {
  if (riskLevel === "low") {
    return t("analysis.riskLow");
  }
  if (riskLevel === "medium") {
    return t("analysis.riskMedium");
  }
  if (riskLevel === "high") {
    return t("analysis.riskHigh");
  }
  if (riskLevel === "veryHigh") {
    return t("analysis.riskVeryHigh");
  }
  return t("analysis.riskUnknown");
}

function analysisTypeLabel(analysisType: AiAnalysisType, t: (key: any) => string): string {
  return analysisType === "deep" ? t("analysis.typeDeep") : t("analysis.typeQuick");
}

function analysisHorizonLabel(analysisHorizon: AiAnalysisHorizon, t: (key: any) => string): string {
  if (analysisHorizon === "medium") {
    return t("analysis.horizonMedium");
  }
  if (analysisHorizon === "long") {
    return t("analysis.horizonLong");
  }
  return t("analysis.horizonShort");
}

function parseInputSnapshot(raw: string): { currentPrice: number | null } {
  try {
    const parsed = JSON.parse(raw) as { currentQuote?: { price?: unknown } };
    return {
      currentPrice: typeof parsed.currentQuote?.price === "number" ? parsed.currentQuote.price : null
    };
  } catch {
    return { currentPrice: null };
  }
}

function formatOptionalTime(iso: string | null): string {
  return iso ? formatTime(iso) : "--:--:--";
}
