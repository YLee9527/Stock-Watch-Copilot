import { useEffect, useMemo, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import { AiAnalysisDetailContent, AiAnalysisReportDialog } from "./components/AiAnalysis";
import { useI18n } from "./services/i18n/useI18n";
import { applyThemePreference } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import { verticalOverlayScrollbarOptions } from "./services/scrollbars/overlayScrollbars";
import { APP_DATA_IMPORTED_EVENT, StorageService, type BackupImportResult } from "./services/storage/StorageService";
import type { AiAnalysisHorizon, AiAnalysisType, AiRiskLevel, AnalyzedStock, StockAnalysisReport } from "./types/domain";
import { formatPrice, formatTime } from "./utils/format";

const storage = new StorageService();

export function AnalysisCenterWindow() {
  const uiPreferences = useUiPreferences(storage);
  const { t } = useI18n(uiPreferences);
  const [stocks, setStocks] = useState<AnalyzedStock[]>([]);
  const [selectedStockId, setSelectedStockId] = useState<string | null>(null);
  const [reports, setReports] = useState<StockAnalysisReport[]>([]);
  const [reportDialog, setReportDialog] = useState<StockAnalysisReport | null>(null);
  const [query, setQuery] = useState("");
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [reportsLoading, setReportsLoading] = useState(false);

  useEffect(() => applyThemePreference(uiPreferences.theme), [uiPreferences.theme]);

  useEffect(() => {
    const title = t("analysisCenter.windowTitle");
    document.title = title;
    if (canUseTauriWindow()) {
      void getCurrentWindow().setTitle(title).catch(() => {});
    }
  }, [t]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<BackupImportResult>(APP_DATA_IMPORTED_EVENT, (event) => {
      storage.saveUiPreferences(event.payload.uiPreferences);
      window.location.reload();
    }).then((handler) => {
      unlisten = handler;
    }).catch(() => {});
    return () => unlisten?.();
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadStocks() {
      try {
        const loaded = await storage.loadAnalyzedStocks();
        if (cancelled) {
          return;
        }

        setStocks(loaded);
        setSelectedStockId((current) => current ?? loaded[0]?.stockCardId ?? null);
        setLoadStatus("ready");
      } catch {
        if (!cancelled) {
          setLoadStatus("error");
        }
      }
    }

    void loadStocks();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedStockId) {
      setReports([]);
      return;
    }

    let cancelled = false;
    setReportsLoading(true);
    void storage.loadStockAnalysisReports(selectedStockId)
      .then((loaded) => {
        if (!cancelled) {
          setReports(loaded);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReports([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setReportsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedStockId]);

  const filteredStocks = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return stocks;
    }

    return stocks.filter((stock) =>
      `${stock.stockName} ${stock.market} ${stock.symbol}`.toLowerCase().includes(normalizedQuery)
    );
  }, [query, stocks]);

  const selectedStock = stocks.find((stock) => stock.stockCardId === selectedStockId) ?? null;
  const latestReport = reports[0] ?? null;

  return (
    <main className="settings-window analysis-center-window">
      <aside className="settings-sidebar analysis-center-sidebar">
        <div className="settings-title">
          <span className="app-logo settings-logo" aria-hidden="true"></span>
          <span>{t("analysisCenter.title")}</span>
        </div>
        <input
          className="analysis-center-search"
          value={query}
          placeholder={t("analysisCenter.searchPlaceholder")}
          onChange={(event) => setQuery(event.target.value)}
        />
        <OverlayScrollbarsComponent className="analysis-center-stock-list" options={verticalOverlayScrollbarOptions} defer>
          {loadStatus === "loading" ? <p className="settings-loading">{t("analysisCenter.loading")}</p> : null}
          {loadStatus === "error" ? <p className="settings-loading error">{t("analysisCenter.loadFailed")}</p> : null}
          {loadStatus === "ready" && filteredStocks.length === 0 ? (
            <p className="analysis-center-empty">{t("analysisCenter.empty")}</p>
          ) : null}
          {filteredStocks.map((stock) => (
            <button
              key={stock.stockCardId}
              className={stock.stockCardId === selectedStockId ? "analysis-stock-item active" : "analysis-stock-item"}
              type="button"
              onClick={() => setSelectedStockId(stock.stockCardId)}
            >
              <span className="analysis-stock-name">{stock.stockName}</span>
              <span>
                {stock.market} {stock.symbol}
              </span>
              <span>{formatOptionalTime(stock.latestAnalysisCompletedAt)}</span>
              <span>{riskLabel(stock.riskLevel, t)} · {stock.hasNewsData ? t("analysis.newsIncluded") : t("analysis.newsNotIncluded")}</span>
            </button>
          ))}
        </OverlayScrollbarsComponent>
      </aside>
      <OverlayScrollbarsComponent element="section" className="settings-content analysis-center-content" options={verticalOverlayScrollbarOptions} defer>
        {selectedStock && latestReport ? (
          <>
            <header className="analysis-center-header">
              <div>
                <h1>{selectedStock.stockName}</h1>
                <p>
                  {selectedStock.market} {selectedStock.symbol} · {t("analysisCenter.reportCount", { count: String(selectedStock.reportCount) })}
                </p>
              </div>
            </header>
            <section className="settings-panel analysis-center-panel">
              <div className="settings-panel-header">
                <h1>{t("analysisCenter.latestAnalysis")}</h1>
                <p>{t("analysisCenter.latestAt", { time: formatOptionalTime(latestReport.analysisCompletedAt) })}</p>
              </div>
              <AiAnalysisDetailContent report={latestReport} />
            </section>
            <section className="settings-panel analysis-center-panel">
              <div className="settings-panel-header">
                <h1>{t("analysisCenter.history")}</h1>
                <p>{reportsLoading ? t("analysisCenter.loadingReports") : t("analysisCenter.historyDescription")}</p>
              </div>
              <div className="analysis-center-history-list">
                {reports.map((report) => (
                  <button className="analysis-center-history-item" key={report.id} type="button" onClick={() => setReportDialog(report)}>
                    <span>{formatOptionalTime(report.analysisCompletedAt)}</span>
                    <b>{analysisTypeLabel(report.analysisType, t)} / {analysisHorizonLabel(report.analysisHorizon, t)}</b>
                    <span>{riskLabel(report.riskLevel, t)}</span>
                    <span>{t("analysis.referenceBuyRange")}: {formatRange(report.referenceBuyLow, report.referenceBuyHigh)}</span>
                    <span>{t("analysis.referenceSellRange")}: {formatRange(report.referenceSellLow, report.referenceSellHigh)}</span>
                    <span>{report.hasNewsData ? t("analysis.newsIncluded") : t("analysis.newsNotIncluded")}</span>
                    <p>{report.summary}</p>
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : (
          <div className="settings-loading">{loadStatus === "ready" ? t("analysisCenter.noSelection") : t("analysisCenter.loading")}</div>
        )}
      </OverlayScrollbarsComponent>
      <AiAnalysisReportDialog report={reportDialog} onClose={() => setReportDialog(null)} />
    </main>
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

function formatOptionalTime(iso: string | null): string {
  return iso ? formatTime(iso) : "--:--:--";
}

function riskLabel(riskLevel: AiRiskLevel, t: (key: any) => string): string {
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

function canUseTauriWindow(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}
