import { useEffect, useState } from "react";
import type {
  ChartInterval,
  ChartLoadResult,
  CompanyInformationKind,
  CompanyInformationSnapshot,
  KLinePoint,
  MetricResult,
  NormalizedQuote,
  StockCard,
  TechnicalAlertCondition,
  TechnicalAlertSubscription,
  TechnicalAlertSubscriptionRevision,
  TechnicalAiReport,
  TechnicalAiRequest,
  TechnicalAnalysisResult,
  TechnicalInterpretationResult,
  TechnicalStrength
} from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { DETAIL_CHART_VISIBLE_POINTS } from "../services/technical/TechnicalAnalysisConfig";
import { presentPlanAssessment, presentStrength, presentTechnicalMessage } from "../services/technical/TechnicalAnalysisPresenter";
import { evaluateTechnicalReportStaleness, parseTechnicalAiResult } from "../services/technical/TechnicalAiCopilotService";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";
import { TechnicalKLineChart } from "./TechnicalKLineChart";
import { TechnicalAlertPanel } from "./TechnicalAlertPanel";
import { StockReviewTimeline } from "./StockReviewTimeline";
import { movingAverageLabel } from "../services/technical/TechnicalIndicatorPresenter";

const detailIntervals: ChartInterval[] = ["5m", "1d"];

type QuoteDetailsDialogProps = {
  open: boolean;
  card?: StockCard;
  quote?: NormalizedQuote;
  interval: ChartInterval;
  chartResult: ChartLoadResult | null;
  chartLoading: boolean;
  informationSnapshot: CompanyInformationSnapshot | null;
  informationLoading: boolean;
  technicalAnalysis: TechnicalAnalysisResult | null;
  technicalInterpretation: TechnicalInterpretationResult | null;
  technicalAiRequest: TechnicalAiRequest | null;
  technicalAiReport: TechnicalAiReport | null;
  technicalAiHistory: TechnicalAiReport[];
  technicalAiRunning: boolean;
  technicalAiError: string | null;
  technicalAiHistoryOpen: boolean;
  aiProviderAvailable: boolean;
  technicalAlertSubscriptions?: TechnicalAlertSubscription[];
  onCreateTechnicalAlert?: (condition: TechnicalAlertCondition) => void;
  onToggleTechnicalAlert?: (subscription: TechnicalAlertSubscription) => void;
  onUpdateTechnicalAlert?: (subscription: TechnicalAlertSubscription) => void;
  onRetryTechnicalAlert?: (subscription: TechnicalAlertSubscription) => void;
  onRestoreTechnicalAlert?: (subscription: TechnicalAlertSubscription, revision: TechnicalAlertSubscriptionRevision) => void;
  onDeleteTechnicalAlert?: (subscription: TechnicalAlertSubscription) => void;
  onRunTechnicalAi: () => void;
  onToggleTechnicalAiHistory: () => void;
  onIntervalChange: (interval: ChartInterval) => void;
  onRefreshInformation: () => void;
  onOpenInformationUrl: (url: string) => void;
  onClose: () => void;
};

export function QuoteDetailsDialog({
  open,
  card,
  quote,
  interval,
  chartResult,
  chartLoading,
  informationSnapshot,
  informationLoading,
  technicalAnalysis,
  technicalInterpretation,
  technicalAiRequest,
  technicalAiReport,
  technicalAiHistory,
  technicalAiRunning,
  technicalAiError,
  technicalAiHistoryOpen,
  aiProviderAvailable,
  technicalAlertSubscriptions = [],
  onCreateTechnicalAlert = () => {},
  onToggleTechnicalAlert = () => {},
  onUpdateTechnicalAlert = () => {},
  onRetryTechnicalAlert = () => {},
  onRestoreTechnicalAlert = () => {},
  onDeleteTechnicalAlert = () => {},
  onRunTechnicalAi,
  onToggleTechnicalAiHistory,
  onIntervalChange,
  onRefreshInformation,
  onOpenInformationUrl,
  onClose
}: QuoteDetailsDialogProps) {
  const { language, t } = useI18n();
  const [activeTab, setActiveTab] = useState<"analysis" | "information" | "review">("analysis");
  useEffect(() => { if (open) setActiveTab("analysis"); }, [open, card?.id]);
  if (!open || !card) return null;

  const rows = [
    [t("detail.name"), quote?.name ?? card.name],
    [t("detail.market"), card.market],
    [t("detail.symbol"), card.symbol],
    [t("detail.price"), formatPrice(quote?.price ?? null)],
    [t("detail.changeAmount"), formatSignedPrice(quote?.changeAmount ?? null)],
    [t("detail.changePercent"), formatChangePercent(quote?.changePercent ?? null)],
    [t("detail.open"), formatPrice(quote?.open ?? null)],
    [t("detail.previousClose"), formatPrice(quote?.previousClose ?? null)],
    [t("detail.high"), formatPrice(quote?.high ?? null)],
    [t("detail.low"), formatPrice(quote?.low ?? null)],
    [t("detail.volume"), formatNumber(quote?.volume ?? null)],
    [t("detail.turnoverAmount"), formatNumber(quote?.turnoverAmount ?? null)],
    [t("detail.currency"), quote?.currency ?? "--"],
    [t("detail.tradingTime"), formatTradingTime(quote)],
    [t("detail.quoteProvider"), formatMarketProviderName(quote?.quoteProviderId)],
    [t("detail.status"), quote?.status ?? "--"],
    [t("detail.updatedAt"), formatTime(quote?.updatedAt)],
    [t("detail.plannedBuy"), formatPrice(card.plannedBuyPrice)],
    [t("detail.plannedSell"), formatPrice(card.plannedSellPrice)]
  ];
  const series = chartResult?.series?.kind === "kline" ? chartResult.series : null;

  return (
    <div className="dialog-backdrop detail-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog detail-dialog" role="dialog" aria-modal="true" aria-label={t("dialog.detailsTitle")} onClick={(event) => event.stopPropagation()}>
        <header className="detail-dialog-header">
          <div>
            <h3>{quote?.name ?? card.name}</h3>
            <p>{card.market} {card.symbol}</p>
          </div>
          <button className="ghost-btn detail-close" type="button" onClick={onClose} aria-label={t("dialog.close")}>×</button>
        </header>

        <div className="detail-tabs" role="tablist">
          <button className={activeTab === "analysis" ? "active" : ""} type="button" onClick={() => setActiveTab("analysis")}>{language === "zh-CN" ? "图表与分析" : "Chart & analysis"}</button>
          <button className={activeTab === "information" ? "active" : ""} type="button" onClick={() => setActiveTab("information")}>{t("detail.information")}</button>
          <button className={activeTab === "review" ? "active" : ""} type="button" onClick={() => setActiveTab("review")}>{language === "zh-CN" ? "复盘" : "Review"}</button>
        </div>

        {activeTab === "analysis" ? <>

        <section className="detail-chart-section" aria-label={t("detail.klineChart")}>
          <div className="detail-chart-toolbar">
            <div className="chart-intervals" role="group" aria-label={t("detail.chartInterval")}>
              {detailIntervals.map((item) => (
                <button
                  className={item === interval ? "active" : ""}
                  type="button"
                  key={item}
                  onClick={() => onIntervalChange(item)}
                >
                  {item === "5m" ? (language === "zh-CN" ? "5分钟" : "5m") : (language === "zh-CN" ? "日K" : "1d")}
                </button>
              ))}
            </div>
            <span>{t("detail.chartProvider")}: {formatMarketProviderName(chartResult?.effectiveChartProviderId)}</span>
          </div>
          <div className="kline-frame">
            {chartLoading ? <div className="chart-state">{t("detail.chartLoading")}</div> : null}
            {!chartLoading && chartResult?.error ? <div className="chart-state error">{chartResult.error.message}</div> : null}
            {!chartLoading && !chartResult?.error && !series?.points.length ? <div className="chart-state">{t("detail.chartEmpty")}</div> : null}
            {!chartLoading && series?.points.length ? <TechnicalKLineChart points={series.points} analysis={technicalAnalysis} card={card} language={language} /> : null}
          </div>
        </section>

        {technicalAnalysis && technicalInterpretation ? (
          <TechnicalAnalysisPanel
            analysis={technicalAnalysis}
            interpretation={technicalInterpretation}
            language={language}
            technicalAiRequest={technicalAiRequest}
            technicalAiReport={technicalAiReport}
            technicalAiHistory={technicalAiHistory}
            technicalAiRunning={technicalAiRunning}
            technicalAiError={technicalAiError}
            technicalAiHistoryOpen={technicalAiHistoryOpen}
            aiProviderAvailable={aiProviderAvailable}
            onRunTechnicalAi={onRunTechnicalAi}
            onToggleTechnicalAiHistory={onToggleTechnicalAiHistory}
            subscriptions={technicalAlertSubscriptions}
            onCreateTechnicalAlert={onCreateTechnicalAlert}
            onToggleTechnicalAlert={onToggleTechnicalAlert}
            onUpdateTechnicalAlert={onUpdateTechnicalAlert}
            onRetryTechnicalAlert={onRetryTechnicalAlert}
            onRestoreTechnicalAlert={onRestoreTechnicalAlert}
            onDeleteTechnicalAlert={onDeleteTechnicalAlert}
          />
        ) : null}

        <section className="detail-info-section">
          <h4>{t("detail.quoteInformation")}</h4>
          <div className="detail-grid">
            {rows.map(([label, value]) => (
              <div className="detail-row" key={label}>
                <span>{label}</span>
                <b>{value}</b>
              </div>
            ))}
          </div>
        </section>
        </> : activeTab === "information" ? (
          <CompanyInformationPanel
            snapshot={informationSnapshot}
            loading={informationLoading}
            onRefresh={onRefreshInformation}
            onOpenUrl={onOpenInformationUrl}
          />
        ) : <StockReviewTimeline stockCardId={card.id} language={language} />}
      </div>
    </div>
  );
}

export function CompanyInformationPanel({
  snapshot,
  loading,
  onRefresh,
  onOpenUrl
}: {
  snapshot: CompanyInformationSnapshot | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenUrl: (url: string) => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState<CompanyInformationKind>("companyNews");
  const source = snapshot?.sources[kind] ?? null;
  return (
    <section className="company-information-section">
      <div className="company-information-toolbar">
        <div className="information-subtabs" role="tablist" aria-label={t("detail.information")}>
          {(["companyNews", "companyAnnouncement", "researchReport"] as CompanyInformationKind[]).map((item) => (
            <button className={kind === item ? "active" : ""} type="button" key={item} onClick={() => setKind(item)}>
              {informationKindLabel(item, t)}
            </button>
          ))}
        </div>
        <button className="ghost-btn" type="button" disabled={loading} onClick={onRefresh}>{loading ? t("detail.informationRefreshing") : t("detail.informationRefresh")}</button>
      </div>

      {loading && !source ? <div className="information-state">{t("detail.informationLoading")}</div> : null}
      {source ? <>
        <div className="information-source-meta">
          <span>{source.fetchedAt ? `${t("detail.updatedAt")}: ${formatTime(source.fetchedAt)}` : t("detail.informationNeverFetched")}</span>
          {source.state === "cached" ? <span className="information-cached">{t("detail.informationCached")}</span> : null}
        </div>
        {source.state === "unsupported" ? <div className="information-state">{t("detail.informationUnsupported")}</div> : null}
        {source.state === "error" ? <div className="information-state error">{source.errorMessage ?? t("detail.informationFailed")}</div> : null}
        {source.state === "empty" ? <div className="information-state">{t("detail.informationEmpty")}</div> : null}
        {source.state === "cached" && source.errorMessage ? <div className="information-state warning">{t("detail.informationCachedAfterFailure")}</div> : null}
        {source.items.length ? <ul className="information-list">
          {source.items.map((item, index) => (
            <li key={`${item.publishedAt ?? "unknown"}:${item.title}:${index}`}>
              {item.url ? <button className="information-link" type="button" onClick={() => onOpenUrl(item.url!)}>{item.title}</button> : <span className="information-title">{item.title}</span>}
              <div className="information-item-meta">
                {item.publishedAt ? <span>{item.publishedAt}</span> : null}
                {item.reportType ? <span>{item.reportType}</span> : null}
                {item.organization ? <span>{item.organization}</span> : null}
                {item.analyst ? <span>{item.analyst}</span> : null}
              </div>
            </li>
          ))}
        </ul> : null}
        {source.overviewUrl ? <button className="ghost-btn information-overview-link" type="button" onClick={() => onOpenUrl(source.overviewUrl!)}>{t("detail.informationViewAll")}</button> : null}
      </> : null}
    </section>
  );
}

function informationKindLabel(kind: CompanyInformationKind, t: (key: any) => string): string {
  if (kind === "companyNews") return t("detail.companyNews");
  if (kind === "companyAnnouncement") return t("detail.companyAnnouncement");
  return t("detail.researchReport");
}

function TechnicalAnalysisPanel({
  analysis,
  interpretation,
  language,
  technicalAiRequest,
  technicalAiReport,
  technicalAiHistory,
  technicalAiRunning,
  technicalAiError,
  technicalAiHistoryOpen,
  aiProviderAvailable,
  onRunTechnicalAi,
  onToggleTechnicalAiHistory,
  subscriptions,
  onCreateTechnicalAlert,
  onToggleTechnicalAlert,
  onUpdateTechnicalAlert,
  onRetryTechnicalAlert,
  onRestoreTechnicalAlert,
  onDeleteTechnicalAlert
}: {
  analysis: TechnicalAnalysisResult;
  interpretation: TechnicalInterpretationResult;
  language: "zh-CN" | "en-US";
  technicalAiRequest: TechnicalAiRequest | null;
  technicalAiReport: TechnicalAiReport | null;
  technicalAiHistory: TechnicalAiReport[];
  technicalAiRunning: boolean;
  technicalAiError: string | null;
  technicalAiHistoryOpen: boolean;
  aiProviderAvailable: boolean;
  onRunTechnicalAi: () => void;
  onToggleTechnicalAiHistory: () => void;
  subscriptions: TechnicalAlertSubscription[];
  onCreateTechnicalAlert: (condition: TechnicalAlertCondition) => void;
  onToggleTechnicalAlert: (subscription: TechnicalAlertSubscription) => void;
  onUpdateTechnicalAlert: (subscription: TechnicalAlertSubscription) => void;
  onRetryTechnicalAlert: (subscription: TechnicalAlertSubscription) => void;
  onRestoreTechnicalAlert: (subscription: TechnicalAlertSubscription, revision: TechnicalAlertSubscriptionRevision) => void;
  onDeleteTechnicalAlert: (subscription: TechnicalAlertSubscription) => void;
}) {
  const { t } = useI18n();
  const overall = interpretation.overall.status === "available"
    ? presentStrength(interpretation.overall.value, language)
    : t("detail.dataInsufficient");
  const dimensionRows = [
    [t("detail.trendState"), strengthMetric(interpretation.trend, language, t("detail.metricUnavailable"))],
    [t("detail.momentumState"), strengthMetric(interpretation.momentum, language, t("detail.metricUnavailable"))],
    [t("detail.volumeState"), simpleMetric(interpretation.volume, language, t("detail.metricUnavailable"))],
    [t("detail.volatilityState"), simpleMetric(interpretation.volatility, language, t("detail.metricUnavailable"))]
  ];
  const mas = Object.values(analysis.movingAverages);
  return (
    <section className="technical-analysis-section" aria-label={t("detail.technicalAnalysis", { interval: analysis.interval })}>
      <div className="technical-analysis-header">
        <h4>{t("detail.technicalAnalysis", { interval: analysis.interval })}</h4>
        <span className={`technical-strength ${interpretation.overall.status === "available" ? interpretation.overall.value : "unavailable"}`}>{overall}</span>
      </div>
      <div className="technical-summary">
        {interpretation.summary.map((item) => <p key={`${item.code}:${item.evidenceIds.join(",")}`}>{presentTechnicalMessage(item, language)}</p>)}
      </div>
      <div className="technical-dimensions">
        {dimensionRows.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
      </div>
      <div className="technical-level-grid">
        <div><span>{t("detail.supports")}</span><b>{formatZones(interpretation.supports)}</b></div>
        <div><span>{t("detail.resistances")}</span><b>{formatZones(interpretation.resistances)}</b></div>
        <div><span>{t("detail.plannedBuy")}</span><b>{interpretation.plannedBuy ? `${formatPrice(interpretation.plannedBuy.price)} · ${presentPlanAssessment(interpretation.plannedBuy, language)}` : "--"}</b></div>
        <div><span>{t("detail.plannedSell")}</span><b>{interpretation.plannedSell ? `${formatPrice(interpretation.plannedSell.price)} · ${presentPlanAssessment(interpretation.plannedSell, language)}` : "--"}</b></div>
      </div>
      <details className="technical-indicators">
        <summary>{t("detail.indicatorDetails")}</summary>
        <div className="technical-indicator-grid">
          {mas.map((metric, index) => (
            <div key={index}><span>{movingAverageLabel([5, 10, 20, 60][index] as 5 | 10 | 20 | 60, analysis.interval, language)}</span><b>{formatMa(metric)}</b></div>
          ))}
          <div><span>MACD</span><b>{analysis.macd.status === "available" ? `${analysis.macd.value.dif.toFixed(3)} / ${analysis.macd.value.dea.toFixed(3)} / ${analysis.macd.value.histogram.toFixed(3)}` : "--"}</b></div>
          <div><span>RSI14</span><b>{analysis.rsi14.status === "available" ? analysis.rsi14.value.value.toFixed(2) : "--"}</b></div>
          <div><span>ATR14</span><b>{analysis.atr14.status === "available" ? `${formatPrice(analysis.atr14.value.value)} (${analysis.atr14.value.percent.toFixed(2)}%)` : "--"}</b></div>
          <div><span>{language === "zh-CN" ? "量比" : "Volume ratio"}</span><b>{analysis.volume.status === "available" ? analysis.volume.value.ratio.toFixed(2) : "--"}</b></div>
        </div>
      </details>
      <TechnicalMessageList title={t("detail.technicalSignals")} items={interpretation.signals} language={language} />
      <TechnicalMessageList title={t("detail.technicalRisks")} items={interpretation.risks} language={language} />
      <TechnicalMessageList title={t("detail.watchConditions")} items={interpretation.watchConditions.map((condition) => condition.message)} language={language} />
      <TechnicalAlertPanel
        analysis={analysis}
        subscriptions={subscriptions}
        language={language}
        onCreate={onCreateTechnicalAlert}
        onToggle={onToggleTechnicalAlert}
        onUpdate={onUpdateTechnicalAlert}
        onRetry={onRetryTechnicalAlert}
        onRestore={onRestoreTechnicalAlert}
        onDelete={onDeleteTechnicalAlert}
      />
      {interpretation.limitations.length ? <p className="technical-limitations">{language === "zh-CN" ? "部分指标因历史数据不足暂不可用。" : "Some indicators are unavailable because history is limited."}</p> : null}
      <TechnicalAiSection
        request={technicalAiRequest}
        report={technicalAiReport}
        history={technicalAiHistory}
        running={technicalAiRunning}
        error={technicalAiError}
        historyOpen={technicalAiHistoryOpen}
        providerAvailable={aiProviderAvailable}
        language={language}
        onRun={onRunTechnicalAi}
        onToggleHistory={onToggleTechnicalAiHistory}
      />
    </section>
  );
}

function TechnicalAiSection({
  request,
  report,
  history,
  running,
  error,
  historyOpen,
  providerAvailable,
  language,
  onRun,
  onToggleHistory
}: {
  request: TechnicalAiRequest | null;
  report: TechnicalAiReport | null;
  history: TechnicalAiReport[];
  running: boolean;
  error: string | null;
  historyOpen: boolean;
  providerAvailable: boolean;
  language: "zh-CN" | "en-US";
  onRun: () => void;
  onToggleHistory: () => void;
}) {
  const { t } = useI18n();
  const result = parseTechnicalAiResult(report);
  const staleness = report ? evaluateTechnicalReportStaleness(report, request) : null;
  return (
    <div className="technical-ai-section">
      <div className="technical-ai-header">
        <h5>{t("detail.technicalAi")}</h5>
        <div>
          <button className="ghost-btn" type="button" disabled={!request || !providerAvailable || running} onClick={onRun}>
            {running ? t("detail.generatingTechnicalAi") : report ? t("detail.regenerateTechnicalAi") : t("detail.generateTechnicalAi")}
          </button>
          <button className="ghost-btn" type="button" onClick={onToggleHistory}>{t("detail.technicalAiHistory")}</button>
        </div>
      </div>
      {request?.chartImage ? <p className="technical-ai-note">{t("detail.technicalAiChartAttached")}</p> : null}
      {!providerAvailable ? <p className="technical-ai-note">{t("analysis.providerUnavailableDescription")}</p> : null}
      {error ? <p className="technical-ai-error">{error}</p> : null}
      {report && staleness ? <span className={`technical-ai-stale ${staleness.status}`}>
        {staleness.status === "current" ? t("detail.technicalAiCurrent") : staleness.status === "stale" ? t("detail.technicalAiStale") : t("detail.technicalAiUnknown")}
      </span> : null}
      {result ? <TechnicalAiResultContent result={result} language={language} /> : null}
      {historyOpen ? (
        <div className="technical-ai-history">
          {history.length ? history.map((item) => {
            const itemResult = parseTechnicalAiResult(item);
            const itemStaleness = evaluateTechnicalReportStaleness(item, request);
            return (
              <details key={item.id}>
                <summary>
                  <span>{formatReportTime(item.analysisCompletedAt ?? item.analysisStartedAt)}</span>
                  <b>{itemStaleness.status === "current" ? t("detail.technicalAiCurrent") : itemStaleness.status === "stale" ? t("detail.technicalAiStale") : t("detail.technicalAiUnknown")}</b>
                </summary>
                {itemResult ? <TechnicalAiResultContent result={itemResult} language={language} /> : <p>{item.summary}</p>}
              </details>
            );
          }) : <p>{t("detail.technicalAiNoHistory")}</p>}
        </div>
      ) : null}
    </div>
  );
}

function TechnicalAiResultContent({ result, language }: { result: NonNullable<ReturnType<typeof parseTechnicalAiResult>>; language: "zh-CN" | "en-US" }) {
  const statements = [
    ...result.reasons,
    ...(result.plannedBuyCommentary ? [result.plannedBuyCommentary] : []),
    ...(result.plannedSellCommentary ? [result.plannedSellCommentary] : [])
  ];
  return (
    <div className="technical-ai-result">
      <p>{result.summary.text}</p>
      {statements.length ? <ul>{statements.map((item, index) => <li key={`${index}:${item.evidenceIds.join(",")}`}>{item.text}</li>)}</ul> : null}
      {result.watchPoints.length ? <><h6>{language === "zh-CN" ? "关注条件" : "Watch points"}</h6><ul>{result.watchPoints.map((item, index) => <li key={`${index}:${item.evidenceIds.join(",")}`}>{item.text}</li>)}</ul></> : null}
      {result.risks.length ? <><h6>{language === "zh-CN" ? "主要风险" : "Main risks"}</h6><ul>{result.risks.map((item, index) => <li key={`${index}:${item.evidenceIds.join(",")}`}>{item.text}</li>)}</ul></> : null}
      <small>{result.disclaimer}</small>
    </div>
  );
}

function formatReportTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function TechnicalMessageList({ title, items, language }: { title: string; items: TechnicalInterpretationResult["signals"]; language: "zh-CN" | "en-US" }) {
  if (!items.length) return null;
  return (
    <div className="technical-message-list">
      <h5>{title}</h5>
      <ul>{items.map((item) => <li key={`${item.code}:${item.evidenceIds.join(",")}`}>{presentTechnicalMessage(item, language)}</li>)}</ul>
    </div>
  );
}

function strengthMetric(metric: MetricResult<TechnicalStrength>, language: "zh-CN" | "en-US", fallback: string): string {
  return metric.status === "available" ? presentStrength(metric.value, language) : fallback;
}

function simpleMetric<T extends string>(metric: MetricResult<T>, language: "zh-CN" | "en-US", fallback: string): string {
  if (metric.status === "unavailable") return fallback;
  const labels: Record<string, [string, string]> = {
    confirming: ["量价确认", "Confirming"], diverging: ["量价背离", "Diverging"], normal: ["正常", "Normal"], contracting: ["缩量", "Contracting"],
    low: ["低", "Low"], medium: ["中等", "Medium"], high: ["高", "High"]
  };
  return labels[metric.value]?.[language === "zh-CN" ? 0 : 1] ?? metric.value;
}

function formatZones(zones: TechnicalInterpretationResult["supports"]): string {
  return zones.length ? zones.map((zone) => formatPrice(zone.center)).join(" / ") : "--";
}

function formatMa(metric: TechnicalAnalysisResult["movingAverages"]["ma5"]): string {
  return metric.status === "available" ? `${formatPrice(metric.value.value)} · ${metric.value.percentPerBar >= 0 ? "+" : ""}${metric.value.percentPerBar.toFixed(3)}%/bar` : "--";
}

export function KLineChart({ points }: { points: KLinePoint[] }) {
  const width = 760;
  const height = 330;
  const left = 12;
  const right = 62;
  const top = 14;
  const priceBottom = 238;
  const volumeTop = 258;
  const volumeBottom = 310;
  const chartWidth = width - left - right;
  const lows = points.map((point) => point.low);
  const highs = points.map((point) => point.high);
  const rawMin = Math.min(...lows);
  const rawMax = Math.max(...highs);
  const padding = Math.max((rawMax - rawMin) * 0.06, rawMax * 0.001, 0.001);
  const min = rawMin - padding;
  const max = rawMax + padding;
  const range = max - min;
  const step = chartWidth / points.length;
  const bodyWidth = Math.max(1.5, Math.min(8, step * 0.58));
  const maxVolume = Math.max(...points.map((point) => point.volume ?? 0), 1);
  const priceY = (value: number) => top + (max - value) / range * (priceBottom - top);

  return (
    <svg className="kline-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="K line chart">
      {[0, 1, 2, 3, 4].map((index) => {
        const value = max - range * index / 4;
        const y = priceY(value);
        return (
          <g key={index}>
            <line className="chart-grid-line" x1={left} x2={width - right} y1={y} y2={y} />
            <text className="chart-axis-label" x={width - right + 7} y={y + 4}>{formatAxisPrice(value)}</text>
          </g>
        );
      })}
      {points.map((point, index) => {
        const x = left + step * (index + 0.5);
        const openY = priceY(point.open);
        const closeY = priceY(point.close);
        const up = point.close >= point.open;
        const className = up ? "up" : "down";
        const bodyY = Math.min(openY, closeY);
        const bodyHeight = Math.max(1, Math.abs(closeY - openY));
        const volumeHeight = (point.volume ?? 0) / maxVolume * (volumeBottom - volumeTop);
        return (
          <g className={`candle ${className}`} key={`${point.time}-${index}`}>
            <line className="candle-wick" x1={x} x2={x} y1={priceY(point.high)} y2={priceY(point.low)} />
            <rect className="candle-body" x={x - bodyWidth / 2} y={bodyY} width={bodyWidth} height={bodyHeight} />
            <rect className="volume-bar" x={x - bodyWidth / 2} y={volumeBottom - volumeHeight} width={bodyWidth} height={volumeHeight} />
          </g>
        );
      })}
      {[0, Math.floor((points.length - 1) / 2), points.length - 1].map((index) => (
        <text className="chart-axis-label chart-time-label" key={index} x={left + step * (index + 0.5)} y={height - 5} textAnchor="middle">
          {formatPointTime(points[index]?.time)}
        </text>
      ))}
    </svg>
  );
}

function formatSignedPrice(value: number | null): string {
  if (value === null) return "--";
  return `${value > 0 ? "+" : ""}${formatPrice(value)}`;
}

function formatNumber(value: number | null): string {
  return value === null ? "--" : new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);
}

function formatTradingTime(quote?: NormalizedQuote): string {
  if (!quote?.tradingDate && !quote?.tradingTime) return "--";
  return [quote.tradingDate, quote.tradingTime].filter(Boolean).join(" ");
}

function formatAxisPrice(value: number): string {
  return value < 10 ? value.toFixed(3) : value.toFixed(2);
}

function formatPointTime(value: string): string {
  const normalized = value.replace("T", " ");
  return normalized.length >= 16 ? normalized.slice(5, 16) : normalized;
}
