import type {
  ChartInterval,
  ChartLoadResult,
  KLinePoint,
  NormalizedQuote,
  StockCard
} from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";

const intervals: ChartInterval[] = ["5m", "15m", "30m", "60m", "1d"];

type QuoteDetailsDialogProps = {
  open: boolean;
  card?: StockCard;
  quote?: NormalizedQuote;
  interval: ChartInterval;
  chartResult: ChartLoadResult | null;
  chartLoading: boolean;
  onIntervalChange: (interval: ChartInterval) => void;
  onClose: () => void;
};

export function QuoteDetailsDialog({
  open,
  card,
  quote,
  interval,
  chartResult,
  chartLoading,
  onIntervalChange,
  onClose
}: QuoteDetailsDialogProps) {
  const { t } = useI18n();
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

        <section className="detail-chart-section" aria-label={t("detail.klineChart")}>
          <div className="detail-chart-toolbar">
            <div className="chart-intervals" role="group" aria-label={t("detail.chartInterval")}>
              {intervals.map((item) => (
                <button
                  className={item === interval ? "active" : ""}
                  type="button"
                  key={item}
                  onClick={() => onIntervalChange(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <span>{t("detail.chartProvider")}: {formatMarketProviderName(chartResult?.effectiveChartProviderId)}</span>
          </div>
          <div className="kline-frame">
            {chartLoading ? <div className="chart-state">{t("detail.chartLoading")}</div> : null}
            {!chartLoading && chartResult?.error ? <div className="chart-state error">{chartResult.error.message}</div> : null}
            {!chartLoading && !chartResult?.error && !series?.points.length ? <div className="chart-state">{t("detail.chartEmpty")}</div> : null}
            {!chartLoading && series?.points.length ? <KLineChart points={series.points} /> : null}
          </div>
        </section>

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
      </div>
    </div>
  );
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
