import type {
  ChartInterval,
  ChartLoadResult,
  KLinePoint,
  MetricResult,
  StockCard,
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
import { formatPrice } from "../utils/format";
import { TechnicalKLineChart } from "./TechnicalKLineChart";
import { movingAverageLabel } from "../services/technical/TechnicalIndicatorPresenter";

const detailIntervals = [
  { value: "5m", zh: "5分钟", en: "5m" },
  { value: "1d", zh: "日K", en: "1d" },
  { value: "1w", zh: "周K", en: "1w" },
  { value: "1mo", zh: "月K", en: "1mo" }
] as const;

type StockAnalysisPanelProps = {
  card: StockCard;
  interval: ChartInterval;
  chartResult: ChartLoadResult | null;
  chartLoading: boolean;
  technicalAnalysis: TechnicalAnalysisResult | null;
  technicalInterpretation: TechnicalInterpretationResult | null;
  technicalAiRequest: TechnicalAiRequest | null;
  technicalAiReport: TechnicalAiReport | null;
  technicalAiHistory: TechnicalAiReport[];
  technicalAiRunning: boolean;
  technicalAiError: string | null;
  technicalAiHistoryOpen: boolean;
  aiProviderAvailable: boolean;
  onSetAlerts?: () => void;
  onRunTechnicalAi: () => void;
  onToggleTechnicalAiHistory: () => void;
  onIntervalChange: (interval: ChartInterval) => void;
};

export function StockAnalysisPanel({
  card,
  interval,
  chartResult,
  chartLoading,
  technicalAnalysis,
  technicalInterpretation,
  technicalAiRequest,
  technicalAiReport,
  technicalAiHistory,
  technicalAiRunning,
  technicalAiError,
  technicalAiHistoryOpen,
  aiProviderAvailable,
  onSetAlerts,
  onRunTechnicalAi,
  onToggleTechnicalAiHistory,
  onIntervalChange
}: StockAnalysisPanelProps) {
  const { language, t } = useI18n();
  const series = chartResult?.series?.kind === "kline" ? chartResult.series : null;
  return <div className="stock-analysis-layout">
    <section className="detail-chart-section" aria-label={t("detail.klineChart")}>
      <div className="detail-chart-toolbar">
        <div className="chart-intervals" role="group" aria-label={t("detail.chartInterval")}>
          {detailIntervals.map(({ value, zh, en }) => (
            <button
              className={value === interval ? "active" : ""}
              aria-pressed={value === interval}
              type="button"
              key={value}
              onClick={() => onIntervalChange(value)}
            >
              {language === "zh-CN" ? zh : en}
            </button>
          ))}
        </div>
        <span>{t("detail.chartProvider")}: {formatMarketProviderName(chartResult?.effectiveChartProviderId)}
          {chartLoading && series?.points.length ? ` · ${t("detail.informationRefreshing")}` : ""}
        </span>
      </div>
      {series?.points.length && chartResult?.error ? (
        <p className="detail-chart-warning" role="status">{t("detail.chartCachedAfterFailure")} {chartResult.error.message}</p>
      ) : null}
      <div className="kline-frame" aria-busy={chartLoading}>
        {series?.points.length ? <TechnicalKLineChart points={series.points} analysis={technicalAnalysis} card={card} language={language} />
          : <div className={chartResult?.error && !chartLoading ? "chart-state error" : "chart-state"}>
            {chartLoading ? t("detail.chartLoading") : chartResult?.error?.message ?? t("detail.chartEmpty")}
          </div>}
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
        onSetAlerts={onSetAlerts}
      />
    ) : null}

  </div>;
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
  onSetAlerts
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
  onSetAlerts?: () => void;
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
  const movingAverages = [5, 10, 20, 60] as const;
  const macd = analysis.macd.status === "available" ? analysis.macd.value : null;
  return (
    <section className="technical-analysis-section" aria-label={t("detail.technicalAnalysis", { interval: analysis.interval })} tabIndex={0}>
      <header className="technical-analysis-header">
        <h4>{t("detail.technicalAnalysis", { interval: analysis.interval })}</h4>
        <span className={`technical-strength ${interpretation.overall.status === "available" ? interpretation.overall.value : "unavailable"}`}>{overall}</span>
      </header>
      <div className="technical-summary">
        {interpretation.summary.map((item) => <p key={`${item.code}:${item.evidenceIds.join(",")}`}>{presentTechnicalMessage(item, language)}</p>)}
      </div>
      <dl className="technical-dimensions" aria-label={t("detail.combinedState")}>
        {dimensionRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <div className="technical-levels">
        <h5>{t("detail.keyPriceLevels")}</h5>
        <dl className="technical-level-grid">
          {([
            [t("detail.supports"), interpretation.supports],
            [t("detail.resistances"), interpretation.resistances]
          ] as const).map(([label, zones]) => <div key={label}>
            <dt>{label}</dt>
            <dd className="technical-zone-values">
              {zones.length ? zones.map((zone, index) => <span key={index}>{formatPrice(zone.center)}</span>) : "—"}
            </dd>
          </div>)}
          {([
            [t("detail.plannedBuy"), interpretation.plannedBuy],
            [t("detail.plannedSell"), interpretation.plannedSell]
          ] as const).map(([label, plan]) => <div key={label}>
            <dt>{label}</dt>
            <dd>{plan ? formatPrice(plan.price) : "—"}</dd>
            {plan && <dd className="technical-metric-note">{presentPlanAssessment(plan, language)}</dd>}
          </div>)}
        </dl>
      </div>
      <TechnicalMessageList title={t("detail.technicalSignals")} items={interpretation.signals} language={language} />
      <TechnicalMessageList title={t("detail.technicalRisks")} items={interpretation.risks} language={language} />
      <TechnicalMessageList title={t("detail.watchConditions")} items={interpretation.watchConditions.map((condition) => condition.message)} language={language} />
      {onSetAlerts && <button type="button" className="ghost-btn technical-set-alerts" onClick={onSetAlerts}>{language === "zh-CN" ? "设置提醒" : "Set alerts"}</button>}
      <details className="technical-indicators">
        <summary>{t("detail.indicatorDetails")}</summary>
        <dl className="technical-indicator-grid">
          {movingAverages.map((period) => {
            const metric = analysis.movingAverages[`ma${period}`];
            const value = metric.status === "available" ? metric.value : null;
            return <div key={period}>
              <dt>{movingAverageLabel(period, analysis.interval, language)}</dt>
              <dd>{value ? formatPrice(value.value) : "—"}</dd>
              {value && <dd className="technical-metric-note">{t("detail.slopePerBar", {
                value: `${value.percentPerBar >= 0 ? "+" : ""}${value.percentPerBar.toFixed(3)}%`
              })}</dd>}
            </div>;
          })}
          <div><dt>RSI14</dt><dd>{analysis.rsi14.status === "available" ? analysis.rsi14.value.value.toFixed(2) : "—"}</dd></div>
          <div><dt>{t("detail.volumeRatio")}</dt><dd>{analysis.volume.status === "available" ? analysis.volume.value.ratio.toFixed(2) : "—"}</dd></div>
          <div><dt>ATR14</dt><dd>{analysis.atr14.status === "available" ? formatPrice(analysis.atr14.value.value) : "—"}</dd>
            {analysis.atr14.status === "available" && <dd className="technical-metric-note">{analysis.atr14.value.percent.toFixed(2)}%</dd>}
          </div>
        </dl>
        <div className="technical-macd">
          <h5>MACD</h5>
          {macd ? <dl className="technical-macd-values">
            <div><dt>DIF</dt><dd>{macd.dif.toFixed(3)}</dd></div>
            <div><dt>DEA</dt><dd>{macd.dea.toFixed(3)}</dd></div>
            <div><dt>{t("detail.macdHistogram")}</dt><dd>{macd.histogram.toFixed(3)}</dd></div>
          </dl> : <p>—</p>}
        </div>
      </details>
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

function formatAxisPrice(value: number): string {
  return value < 10 ? value.toFixed(3) : value.toFixed(2);
}

function formatPointTime(value: string): string {
  const normalized = value.replace("T", " ");
  return normalized.length >= 16 ? normalized.slice(5, 16) : normalized;
}
