import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { disable as disableAutostart, enable as enableAutostart, isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";
import { createDefaultAppState } from "../../data/defaultState";
import type { SupportedLanguage } from "../i18n/I18nService";
import { getAutoRefreshMode } from "../market/tradingHours";
import {
  normalizeUiPreferences,
  readUiPreferencesFromLocalStorage,
  UI_PREFERENCES_CHANGED_EVENT,
  type UiPreferences as UiPreferencesModel,
  writeUiPreferencesToLocalStorage
} from "../preferences/UiPreferences";
import type {
  AiAnalysisHorizon,
  AiAnalysisProviderId,
  AiAnalysisType,
  AiProviderStatus,
  AnalyzedStock,
  AlertEvent,
  AlertState,
  AppState,
  FloatingWindowInitialPosition,
  FloatingStockSnapshot,
  FloatingStockWindow,
  SharedFloatingWindowState,
  MarketProviderId,
  MarketProviderSettings,
  MarketPageResponse,
  MarketSnapshotPage,
  MarketSnapshotQuery,
  MarketSyncStatus,
  MarketUniverseNode,
  MarketUniverseSummary,
  NormalizedQuote,
  StockCard,
  StockAnalysisReport,
  StockAnalysisRequest,
  StockPositionSummary,
  StockTradeMutation,
  StockTradingContext,
  StockLane,
  ChartDisplayPreferences,
  StockReviewNote,
  StockTimelineCursor,
  StockTimelinePage,
  TechnicalAlertEvent,
  TechnicalAlertMatchState,
  TechnicalAlertSubscription,
  TechnicalAlertSubscriptionRevision,
  TechnicalAiReport,
  TechnicalAiRequest,
  TraySummary,
  WidgetSnapshot
} from "../../types/domain";

const LEGACY_BUSINESS_STORAGE_KEY = "stock-watch-copilot-pro-state-v1";
const REFRESH_REQUESTED_EVENT = "tray-refresh-requested";
export const FLOATING_STOCK_SNAPSHOTS_EVENT = "floating-stock-snapshots-updated";
export const FLOATING_STOCK_WINDOW_READY_EVENT = "floating-stock-window-ready";
export const FLOATING_STOCK_WINDOWS_CHANGED_EVENT = "floating-stock-windows-changed";
export const AI_PROVIDER_CREDENTIALS_CHANGED_EVENT = "ai-provider-credentials-changed";
export const STOCK_TRADES_UPDATED_EVENT = "stock-trades-updated";
export const STOCK_TRADING_WINDOW_READY_EVENT = "stock-trading-window-ready";
export const STOCK_TRADING_QUOTE_UPDATED_EVENT = "stock-trading-quote-updated";
export const STOCK_TRADING_CLOSE_REQUESTED_EVENT = "stock-trading-close-requested";
export const APP_DATA_IMPORTED_EVENT = "app-data-imported";
export const MARKET_SYNC_PROGRESS_EVENT = "market-sync-progress";
export const MARKET_SNAPSHOT_UPDATED_EVENT = "market-snapshot-updated";
export const STOCK_CARD_CREATED_EVENT = "stock-card-created";

export type { UiPreferences } from "../preferences/UiPreferences";

type PersistedBusinessState = {
  schemaVersion?: number;
  lanes: StockLane[];
  cards: Array<StockCard | (Omit<StockCard, "name"> & { name?: string; pinned?: boolean })>;
  settings: Partial<MarketProviderSettings>;
};

type LoadBusinessStateResponse = {
  state: PersistedBusinessState | null;
  legacyImported: boolean;
};

type QuoteCacheRow = {
  market: NormalizedQuote["market"];
  symbol: string;
  providerId: NormalizedQuote["quoteProviderId"];
  name: string;
  price: number | null;
  changeAmount: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  turnoverAmount: number | null;
  volume: number | null;
  quoteUpdatedAt: string;
  cachedAt: string;
  stale: boolean;
  error: string | null;
};

type PersistedStockTradingContext = Omit<StockTradingContext, "quote"> & {
  quote: QuoteCacheRow | null;
};

type CheckAiProviderStatusRequest = {
  providerId: AiAnalysisProviderId;
  baseUrl?: string;
  model?: string;
};

type SaveOpenAiCompatibleApiKeyRequest = {
  apiKey: string;
};

export type SwitchTechnicalAlertRevisionRequest = {
  subscriptionId: string;
  stockCardId: string;
  market: StockCard["market"];
  symbol: string;
  enabled: boolean;
  expectedCurrentRevisionId: string | null;
  revision: TechnicalAlertSubscriptionRevision;
  baselineMatchState: TechnicalAlertMatchState;
  baselineBarTime: string;
  signatureVersion: string;
  conditionSignature: string;
  marketCalendarVersion: string | null;
  updatedAt: string;
};

export type ApplyTechnicalAlertEvaluationRequest = {
  subscriptionId: string;
  expectedRevisionId: string;
  matchState: TechnicalAlertMatchState;
  lastEvaluatedBarTime: string | null;
  lastTriggeredAt: string | null;
  recoveryGapFrom: string | null;
  recoveryGapTo: string | null;
  recoveryGapReason: string | null;
  recoveryGapProviderId: MarketProviderId | null;
  recoveryGapFirstDetectedAt: string | null;
  recoveryGapLastAttemptedAt: string | null;
  marketCalendarVersion: string | null;
  events: TechnicalAlertEvent[];
  updatedAt: string;
};

export type RecordTechnicalAlertEvaluationFailureRequest = {
  subscriptionId: string;
  expectedRevisionId: string;
  status: "calendar_unavailable" | "provider_error" | "paused";
  errorCode: string;
  errorMessage: string;
  attemptedAt: string;
  consecutiveFailures: number;
  nextEvaluationAt: string | null;
};

export type StorageOverview = {
  laneCount: number;
  cardCount: number;
  alertStateCount: number;
  alertEventCount: number;
  floatingWindowCount: number;
  databaseBytes: number | null;
  quoteCacheCount: number;
  counts: BackupCounts;
  latestRecovery: { path: string; createdAt: number } | null;
};

export type BackupCounts = {
  lanes: number;
  cards: number;
  alerts: number;
  alertEvents: number;
  trades: number;
  reviews: number;
  analysisReports: number;
  technicalAnalysisReports: number;
  technicalAlerts: number;
  floatingWindows: number;
  selectionRuns: number;
  researchTasks: number;
  researchRuns: number;
  conditionDrafts: number;
  reviewBatches?: number;
  studies?: number;
  studyInputs?: number;
};

export type BackupPreview = {
  formatVersion: number;
  exportedAt: string;
  sourceAppVersion: string;
  counts: BackupCounts;
};

export type BackupInspection = {
  preview: BackupPreview;
  currentCounts: BackupCounts;
  fingerprint: string;
};

export type BackupExportResult = {
  path: string;
  preview: BackupPreview;
};

export type BackupImportResult = {
  recoveryBackupPath: string;
  preview: BackupPreview;
  uiPreferences: UiPreferencesModel;
};

export type AutostartSyncStatus = "synced" | "failed" | "unsupported";

export type AiPromptDefaults = {
  aiAnalysisPrompt: string;
  technicalAiPrompt: string;
};

export class StorageService {
  async loadBusinessState(): Promise<AppState> {
    const fallback = createDefaultAppState();

    if (!canUseTauriCommands()) {
      return fallback;
    }

    const legacyState = this.readLegacyBusinessState(fallback);
    const response = await invoke<LoadBusinessStateResponse>("load_business_state", { legacyState, initialSettings: fallback.settings });
    if (response.legacyImported) {
      window.localStorage.removeItem(LEGACY_BUSINESS_STORAGE_KEY);
    }

    return response.state ? normalizeBusinessState(response.state, fallback) : { ...fallback, lanes: [], cards: [] };
  }

  async saveStockLanes(lanes: AppState["lanes"]): Promise<AppState["lanes"]> {
    if (!canUseTauriCommands()) return lanes.map((lane) => ({ ...lane, rowVersion: (lane.rowVersion ?? 0) + 1 }));
    return invoke<AppState["lanes"]>("save_stock_lanes", { lanes });
  }

  async saveStockCards(cards: StockCard[]): Promise<StockCard[]> {
    if (!canUseTauriCommands()) return cards.map((card) => ({ ...card, rowVersion: (card.rowVersion ?? 0) + 1 }));
    return invoke<StockCard[]>("save_stock_cards", { cards: cards.map((card) => ({ ...card, name: normalizeCardName(card) })) });
  }

  async loadAppSettings(): Promise<MarketProviderSettings> {
    const fallback = createDefaultAppState().settings;
    if (!canUseTauriCommands()) {
      return fallback;
    }

    try {
      const settings = await invoke<Partial<MarketProviderSettings>>("load_app_settings");
      return normalizeSettings(settings, fallback);
    } catch {
      return fallback;
    }
  }

  async loadAiPromptDefaults(): Promise<AiPromptDefaults> {
    if (!canUseTauriCommands()) {
      return { aiAnalysisPrompt: "", technicalAiPrompt: "" };
    }
    return invoke<AiPromptDefaults>("load_ai_prompt_defaults");
  }

  async saveAppSettings(settings: MarketProviderSettings): Promise<MarketProviderSettings> {
    if (!canUseTauriCommands()) {
      return settings;
    }

    const saved = await invoke<Partial<MarketProviderSettings>>("save_app_settings", {
      settings: toPersistedSettings(settings)
    });
    return normalizeSettings(saved, createDefaultAppState().settings);
  }

  async loadQuoteCache(): Promise<NormalizedQuote[]> {
    if (!canUseTauriCommands()) {
      return [];
    }

    const rows = await invoke<QuoteCacheRow[]>("load_quote_cache");
    return rows.map(quoteFromCacheRow);
  }

  async saveQuoteCache(quotes: NormalizedQuote[]): Promise<void> {
    if (!canUseTauriCommands() || quotes.length === 0) {
      return;
    }

    await invoke("save_quote_cache", { quotes: quotes.map(quoteToCacheRow) });
  }

  async loadAlertStates(): Promise<AlertState[]> {
    if (!canUseTauriCommands()) {
      return [];
    }

    return invoke<AlertState[]>("load_alert_states");
  }

  async saveAlertStates(states: AlertState[]): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }

    await invoke("save_alert_states", { states });
  }

  async appendAlertEvents(events: AlertEvent[]): Promise<void> {
    if (!canUseTauriCommands() || events.length === 0) {
      return;
    }

    await invoke("append_alert_events", { events });
  }

  async loadFloatingStockWindows(): Promise<FloatingStockWindow[]> {
    if (!canUseTauriCommands()) {
      return [];
    }

    return invoke<FloatingStockWindow[]>("load_floating_stock_windows");
  }

  async openFloatingStockWindow(stockCardId: string): Promise<FloatingStockWindow> {
    if (!canUseTauriCommands()) {
      return createFallbackFloatingWindow(stockCardId, true);
    }

    const window = await invoke<FloatingStockWindow>("open_floating_stock_window", { stockCardId });
    void emit(FLOATING_STOCK_WINDOWS_CHANGED_EVENT, [window]).catch(() => {});
    return window;
  }

  async closeFloatingStockWindow(stockCardId: string): Promise<FloatingStockWindow> {
    if (!canUseTauriCommands()) {
      return createFallbackFloatingWindow(stockCardId, false);
    }

    const window = await invoke<FloatingStockWindow>("close_floating_stock_window", { stockCardId });
    void emit(FLOATING_STOCK_WINDOWS_CHANGED_EVENT, [window]).catch(() => {});
    return window;
  }

  async restoreFloatingStockWindows(): Promise<FloatingStockWindow[]> {
    if (!canUseTauriCommands()) {
      return [];
    }

    return invoke<FloatingStockWindow[]>("restore_floating_stock_windows");
  }

  async showFloatingStockWindow(): Promise<FloatingStockWindow[]> {
    if (!canUseTauriCommands()) {
      return [];
    }

    const windows = await invoke<FloatingStockWindow[]>("show_floating_stock_window");
    void emit(FLOATING_STOCK_WINDOWS_CHANGED_EVENT, windows).catch(() => {});
    return windows;
  }

  async hideFloatingStockWindow(): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }

    await invoke("hide_floating_stock_window");
  }

  async saveFloatingStockWindowGeometry(
    geometry: Pick<FloatingStockWindow, "stockCardId" | "x" | "y" | "width" | "height">
  ): Promise<SharedFloatingWindowState> {
    if (!canUseTauriCommands()) {
      return {
        isVisible: true,
        x: geometry.x,
        y: geometry.y,
        width: geometry.width,
        height: geometry.height,
        updatedAt: new Date().toISOString()
      };
    }

    return invoke<SharedFloatingWindowState>("save_floating_stock_window_geometry", { geometry });
  }

  async emitFloatingStockSnapshots(snapshots: FloatingStockSnapshot[]): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }

    await emit(FLOATING_STOCK_SNAPSHOTS_EVENT, snapshots);
  }

  async syncWidgetSnapshot(snapshots: FloatingStockSnapshot[], staleAfterMs: number): Promise<WidgetSnapshot | null> {
    if (!canUseTauriCommands()) {
      return null;
    }

    const generatedAt = Date.now();
    return invoke<WidgetSnapshot>("sync_widget_snapshot", {
      request: {
        generatedAt,
        staleAfterMs,
        stocks: snapshots.map((snapshot) => {
          const quoteUpdatedAt = snapshot.quote?.updatedAt ? Date.parse(snapshot.quote.updatedAt) : Number.NaN;
          return {
            stockCardId: snapshot.stockCardId,
            name: snapshot.quote?.name || snapshot.card.name,
            market: snapshot.card.market,
            symbol: snapshot.card.symbol,
            price: snapshot.quote?.price ?? null,
            changePercent: snapshot.quote?.changePercent ?? null,
            quoteUpdatedAt: Number.isFinite(quoteUpdatedAt) ? quoteUpdatedAt : null,
            stale: snapshot.quote?.status !== "ok"
          };
        })
      }
    });
  }

  async notifyFloatingStockWindowReady(stockCardId: string): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }

    await emit(FLOATING_STOCK_WINDOW_READY_EVENT, { stockCardId });
  }

  async openStockTradingWindow(stockCardId: string): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }
    await invoke("open_stock_trading_window", { stockCardId });
  }

  async loadStockTradingContext(stockCardId: string): Promise<StockTradingContext> {
    if (!canUseTauriCommands()) {
      throw new Error("交易与收益仅在桌面应用中可用");
    }
    const context = await invoke<PersistedStockTradingContext>("load_stock_trading_context", { stockCardId });
    return {
      ...context,
      quote: context.quote ? quoteFromCacheRow(context.quote) : undefined
    };
  }

  async loadStockPositionSummaries(stockCardIds: string[]): Promise<StockPositionSummary[]> {
    if (!canUseTauriCommands() || stockCardIds.length === 0) {
      return [];
    }
    return invoke<StockPositionSummary[]>("load_stock_position_summaries", { stockCardIds });
  }

  async createStockTrade(trade: StockTradeMutation): Promise<StockTradingContext> {
    const context = await invoke<PersistedStockTradingContext>("create_stock_trade", { trade });
    return { ...context, quote: context.quote ? quoteFromCacheRow(context.quote) : undefined };
  }

  async updateStockTrade(trade: StockTradeMutation): Promise<StockTradingContext> {
    const context = await invoke<PersistedStockTradingContext>("update_stock_trade", { trade });
    return { ...context, quote: context.quote ? quoteFromCacheRow(context.quote) : undefined };
  }

  async deleteStockTrade(stockCardId: string, tradeId: string): Promise<StockTradingContext> {
    const context = await invoke<PersistedStockTradingContext>("delete_stock_trade", { stockCardId, tradeId });
    return { ...context, quote: context.quote ? quoteFromCacheRow(context.quote) : undefined };
  }

  async deleteStockTradingData(stockCardIds: string[]): Promise<void> {
    if (!canUseTauriCommands() || stockCardIds.length === 0) {
      return;
    }
    await invoke("delete_stock_trading_data", { stockCardIds });
  }

  async notifyStockTradingWindowReady(stockCardId: string): Promise<void> {
    if (canUseTauriCommands()) {
      await emit(STOCK_TRADING_WINDOW_READY_EVENT, { stockCardId });
    }
  }

  async emitStockTradingQuote(stockCardId: string, quote?: NormalizedQuote): Promise<void> {
    if (canUseTauriCommands()) {
      await emit(STOCK_TRADING_QUOTE_UPDATED_EVENT, { stockCardId, quote });
    }
  }

  async setStockTradingWindowDirty(stockCardId: string, dirty: boolean): Promise<void> {
    if (canUseTauriCommands()) {
      await invoke("set_stock_trading_window_dirty", { stockCardId, dirty });
    }
  }

  async forceCloseStockTradingWindow(stockCardId: string): Promise<void> {
    if (canUseTauriCommands()) {
      await invoke("force_close_stock_trading_window", { stockCardId });
    }
  }

  async syncLaunchAtLogin(enabled: boolean): Promise<AutostartSyncStatus> {
    if (!canUseTauriCommands()) {
      return "unsupported";
    }

    try {
      if (enabled) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }
      return (await isAutostartEnabled()) === enabled ? "synced" : "failed";
    } catch {
      return "failed";
    }
  }

  async readLaunchAtLoginRuntimeState(): Promise<boolean | null> {
    if (!canUseTauriCommands()) {
      return null;
    }

    try {
      return await isAutostartEnabled();
    } catch {
      return null;
    }
  }

  async updateTraySummary(summary: TraySummary, language?: SupportedLanguage): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }

    await invoke("update_tray_summary", { summary: { ...summary, language } });
  }

  async requestRefresh(): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }

    await emit(REFRESH_REQUESTED_EVENT, {});
  }

  async openMarketCenterWindow(): Promise<void> {
    if (!canUseTauriCommands()) return;
    await invoke("open_market_center_window");
  }

  async loadMarketNodes(forceRefresh = false): Promise<MarketUniverseNode[]> {
    if (!canUseTauriCommands()) return [];
    return invoke<MarketUniverseNode[]>("load_market_nodes", { request: { forceRefresh } });
  }

  async loadMarketPage(request: {
    nodeId: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortDirection?: "asc" | "desc";
    forceRefresh?: boolean;
  }): Promise<MarketPageResponse> {
    return invoke<MarketPageResponse>("load_market_page", {
      request: { providerId: "sina", ...request }
    });
  }

  async refreshMarketSnapshot(nodeId: string): Promise<MarketSyncStatus> {
    return invoke<MarketSyncStatus>("refresh_market_snapshot", {
      request: { providerId: "sina", nodeId }
    });
  }

  async cancelMarketSnapshotRefresh(nodeId: string): Promise<MarketSyncStatus | null> {
    return invoke<MarketSyncStatus | null>("cancel_market_snapshot_refresh", {
      request: { providerId: "sina", nodeId }
    });
  }

  async getMarketSyncStatus(nodeId: string): Promise<MarketSyncStatus | null> {
    if (!canUseTauriCommands()) return null;
    return invoke<MarketSyncStatus | null>("get_market_sync_status", {
      request: { providerId: "sina", nodeId }
    });
  }

  async loadMarketUniverse(nodeId: string): Promise<MarketUniverseSummary | null> {
    if (!canUseTauriCommands()) return null;
    return invoke<MarketUniverseSummary | null>("load_market_universe", {
      request: { providerId: "sina", nodeId }
    });
  }

  async queryMarketSnapshot(query: MarketSnapshotQuery): Promise<MarketSnapshotPage> {
    return invoke<MarketSnapshotPage>("query_market_snapshot", { query });
  }

  async addMarketStockToLane(laneId: string, instrumentId: string): Promise<StockCard> {
    return invoke<StockCard>("add_market_stock_to_lane", { request: { laneId, instrumentId } });
  }

  async loadStorageOverview(): Promise<StorageOverview> {
    return invoke<StorageOverview>("load_storage_overview");
  }

  async exportBackup(path: string, uiPreferences: UiPreferencesModel): Promise<BackupExportResult> {
    if (!canUseTauriCommands()) {
      throw new Error("数据备份仅在桌面应用中可用");
    }
    return invoke<BackupExportResult>("export_backup", {
      path,
      uiPreferences: portableUiPreferences(uiPreferences)
    });
  }

  async inspectBackup(path: string): Promise<BackupInspection> {
    if (!canUseTauriCommands()) {
      throw new Error("数据恢复仅在桌面应用中可用");
    }
    return invoke<BackupInspection>("inspect_backup", { path });
  }

  async importBackup(path: string, currentUiPreferences: UiPreferencesModel, fingerprint: string): Promise<BackupImportResult> {
    if (!canUseTauriCommands()) {
      throw new Error("数据恢复仅在桌面应用中可用");
    }
    return invoke<BackupImportResult>("import_backup", {
      path,
      fingerprint,
      currentUiPreferences: portableUiPreferences(currentUiPreferences)
    });
  }

  async checkAiProviderStatus(request: CheckAiProviderStatusRequest): Promise<AiProviderStatus> {
    if (!canUseTauriCommands()) {
      return createUnavailableAiProviderStatus(request.providerId, "Tauri commands are unavailable");
    }

    return invoke<AiProviderStatus>("check_ai_provider_status", { request });
  }

  async saveOpenAiCompatibleApiKey(apiKey: string): Promise<boolean> {
    if (!canUseTauriCommands()) {
      return false;
    }

    const configured = await invoke<boolean>("save_openai_compatible_api_key", {
      request: { apiKey } satisfies SaveOpenAiCompatibleApiKeyRequest
    });
    void emit(AI_PROVIDER_CREDENTIALS_CHANGED_EVENT, { providerId: "openai-compatible", configured }).catch(() => {});
    return configured;
  }

  async clearOpenAiCompatibleApiKey(): Promise<boolean> {
    if (!canUseTauriCommands()) {
      return false;
    }

    const configured = await invoke<boolean>("clear_openai_compatible_api_key");
    void emit(AI_PROVIDER_CREDENTIALS_CHANGED_EVENT, { providerId: "openai-compatible", configured }).catch(() => {});
    return configured;
  }

  async isOpenAiCompatibleApiKeyConfigured(): Promise<boolean> {
    if (!canUseTauriCommands()) {
      return false;
    }

    return invoke<boolean>("is_openai_compatible_api_key_configured");
  }

  async runStockAnalysis(request: StockAnalysisRequest): Promise<StockAnalysisReport> {
    if (!canUseTauriCommands()) {
      throw new Error("AI analysis is unavailable outside Tauri");
    }

    return invoke<StockAnalysisReport>("run_stock_analysis", { request });
  }

  async loadLatestStockAnalysisReport(stockCardId: string): Promise<StockAnalysisReport | null> {
    if (!canUseTauriCommands()) {
      return null;
    }

    return invoke<StockAnalysisReport | null>("load_latest_stock_analysis_report", { stockCardId });
  }

  async loadStockAnalysisReports(stockCardId: string): Promise<StockAnalysisReport[]> {
    if (!canUseTauriCommands()) {
      return [];
    }

    return invoke<StockAnalysisReport[]>("load_stock_analysis_reports", { stockCardId });
  }

  async loadAnalyzedStocks(): Promise<AnalyzedStock[]> {
    if (!canUseTauriCommands()) {
      return [];
    }

    return invoke<AnalyzedStock[]>("load_analyzed_stocks");
  }

  async runTechnicalAiAnalysis(request: TechnicalAiRequest): Promise<TechnicalAiReport> {
    if (!canUseTauriCommands()) throw new Error("Technical AI analysis is unavailable outside Tauri");
    return invoke<TechnicalAiReport>("run_technical_ai_analysis", { request });
  }

  async loadLatestTechnicalAiReport(stockCardId: string, interval: TechnicalAiRequest["interval"]): Promise<TechnicalAiReport | null> {
    if (!canUseTauriCommands()) return null;
    return invoke<TechnicalAiReport | null>("load_latest_technical_ai_report", { stockCardId, interval });
  }

  async loadTechnicalAiReports(stockCardId: string, interval: TechnicalAiRequest["interval"]): Promise<TechnicalAiReport[]> {
    if (!canUseTauriCommands()) return [];
    return invoke<TechnicalAiReport[]>("load_technical_ai_reports", { stockCardId, interval });
  }

  async loadTechnicalAlertSubscriptions(stockCardId?: string, enabledOnly = false): Promise<TechnicalAlertSubscription[]> {
    if (!canUseTauriCommands()) return [];
    return invoke<TechnicalAlertSubscription[]>("load_technical_alert_subscriptions", { stockCardId, enabledOnly });
  }

  async loadTechnicalAlertRevisions(subscriptionId: string): Promise<TechnicalAlertSubscriptionRevision[]> {
    if (!canUseTauriCommands()) return [];
    return invoke<TechnicalAlertSubscriptionRevision[]>("load_technical_alert_revisions", { subscriptionId });
  }

  async switchTechnicalAlertRevision(request: SwitchTechnicalAlertRevisionRequest): Promise<TechnicalAlertSubscription> {
    if (!canUseTauriCommands()) throw new Error("Technical alerts are unavailable outside Tauri");
    return invoke<TechnicalAlertSubscription>("switch_technical_alert_revision", { request });
  }

  async applyTechnicalAlertEvaluation(request: ApplyTechnicalAlertEvaluationRequest): Promise<TechnicalAlertEvent[]> {
    if (!canUseTauriCommands()) return request.events;
    return invoke<TechnicalAlertEvent[]>("apply_technical_alert_evaluation", { request });
  }

  async recordTechnicalAlertEvaluationFailure(request: RecordTechnicalAlertEvaluationFailureRequest): Promise<void> {
    if (!canUseTauriCommands()) return;
    await invoke("record_technical_alert_evaluation_failure", { request });
  }

  async setTechnicalAlertEnabled(subscriptionId: string, enabled: boolean): Promise<void> {
    if (!canUseTauriCommands()) return;
    await invoke("set_technical_alert_enabled", { subscriptionId, enabled, updatedAt: new Date().toISOString() });
  }

  async deleteTechnicalAlertSubscription(subscriptionId: string): Promise<void> {
    if (!canUseTauriCommands()) return;
    await invoke("delete_technical_alert_subscription", { subscriptionId });
  }

  async deleteStockEntities(stockCardIds: string[], laneId: string | null = null): Promise<void> {
    if (!canUseTauriCommands()) return;
    await invoke("delete_stock_entities", { stockCardIds, laneId });
  }

  async updateTechnicalAlertNotification(
    eventId: string,
    subscriptionId: string,
    status: TechnicalAlertEvent["notificationStatus"],
    error: string | null,
    notifiedAt: string | null
  ): Promise<void> {
    if (!canUseTauriCommands()) return;
    await invoke("update_technical_alert_notification", { eventId, subscriptionId, status, error, notifiedAt });
  }

  async claimDueTechnicalNotifications(now: Date, limit = 50): Promise<TechnicalAlertEvent[]> {
    if (!canUseTauriCommands()) return [];
    return invoke<TechnicalAlertEvent[]>("claim_due_technical_notifications", {
      now: now.toISOString(),
      leaseUntil: new Date(now.getTime() + 2 * 60_000).toISOString(),
      limit
    });
  }

  async updateStockPlanPrices(card: StockCard, plannedBuyPrice: number | null, plannedSellPrice: number | null, plannedBuyQuantity: string | null = card.plannedBuyQuantity ?? null, plannedSellQuantity: string | null = card.plannedSellQuantity ?? null): Promise<{ changed: boolean; rowVersion: number }> {
    if (!canUseTauriCommands()) return { changed: card.plannedBuyPrice !== plannedBuyPrice || card.plannedSellPrice !== plannedSellPrice || (card.plannedBuyQuantity ?? null) !== plannedBuyQuantity || (card.plannedSellQuantity ?? null) !== plannedSellQuantity, rowVersion: (card.rowVersion ?? 0) + 1 };
    const updatedAt = new Date().toISOString();
    const result = await invoke<{ changed: boolean; rowVersion: number }>("update_stock_plan_prices", {
      request: {
        stockCardId: card.id,
        plannedBuyPrice,
        plannedSellPrice,
        plannedBuyQuantity,
        plannedSellQuantity,
        expectedRowVersion: card.rowVersion,
        updatedAt,
        auditEventId: createStorageId("plan-price")
      }
    });
    return result;
  }

  async loadStockTimeline(
    stockCardId: string,
    sourceTypes: string[] = [],
    cursor: StockTimelineCursor | null = null,
    limit = 50
  ): Promise<StockTimelinePage> {
    if (!canUseTauriCommands()) return { items: [], nextCursor: null };
    return invoke<StockTimelinePage>("load_stock_timeline", { stockCardId, sourceTypes, cursor, limit });
  }

  async saveStockReviewNote(note: StockReviewNote): Promise<StockReviewNote> {
    if (!canUseTauriCommands()) return note;
    return invoke<StockReviewNote>("save_stock_review_note", { note });
  }

  async deleteStockReviewNote(noteId: string): Promise<void> {
    if (!canUseTauriCommands()) return;
    await invoke("delete_stock_review_note", { noteId });
  }

  async loadChartDisplayPreferences(stockCardId: string, interval: ChartDisplayPreferences["interval"]): Promise<ChartDisplayPreferences | null> {
    if (!canUseTauriCommands()) return null;
    return invoke<ChartDisplayPreferences | null>("load_chart_display_preferences", { stockCardId, interval });
  }

  async saveChartDisplayPreferences(preferences: ChartDisplayPreferences): Promise<ChartDisplayPreferences> {
    if (!canUseTauriCommands()) return preferences;
    return invoke<ChartDisplayPreferences>("save_chart_display_preferences", { preferences });
  }

  loadUiPreferences(): UiPreferencesModel {
    return readUiPreferencesFromLocalStorage();
  }

  saveUiPreferences(preferences: UiPreferencesModel): void {
    const normalized = writeUiPreferencesToLocalStorage(normalizeUiPreferences(preferences));
    if (canUseTauriCommands()) {
      void emit(UI_PREFERENCES_CHANGED_EVENT, normalized).catch(() => {});
    }
  }

  private readLegacyBusinessState(fallback: AppState): PersistedBusinessState | null {
    if (!canUseLocalStorage()) {
      return null;
    }

    try {
      const raw = window.localStorage.getItem(LEGACY_BUSINESS_STORAGE_KEY);
      if (!raw) {
        return null;
      }

      const parsed = JSON.parse(raw) as Partial<PersistedBusinessState>;
      if (!Array.isArray(parsed.lanes) || !Array.isArray(parsed.cards)) {
        return null;
      }

      return toPersistedBusinessState(normalizeBusinessState(parsed as PersistedBusinessState, fallback));
    } catch {
      return null;
    }
  }
}

function createStorageId(prefix: string): string {
  return `${prefix}-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}

export function normalizeBusinessState(state: PersistedBusinessState, fallback: AppState): AppState {
  return {
    schemaVersion: 2,
    lanes: state.lanes.map((lane) => ({ ...lane })),
    cards: state.cards.map((card) => normalizeCard(card)),
    settings: normalizeSettings(state.settings, fallback.settings)
  };
}

function toPersistedBusinessState(state: AppState): PersistedBusinessState {
  return {
    schemaVersion: state.schemaVersion,
    lanes: state.lanes.map((lane) => ({ ...lane })),
    cards: state.cards.map((card) => ({
      ...card,
      name: normalizeCardName(card)
    })),
    settings: toPersistedSettings(state.settings)
  };
}

export function normalizeSettings(
  settings: (Partial<MarketProviderSettings> & {
    activeProviderId?: MarketProviderId;
    fallbackProviderIds?: MarketProviderId[];
    enableFallback?: boolean;
  }) | undefined,
  fallback: MarketProviderSettings
): MarketProviderSettings {
  const legacyQuoteProviderId = settings?.activeProviderId;
  const quoteProviderCandidate = settings?.quoteProviderId ?? legacyQuoteProviderId;
  const quoteProviderId = quoteProviderCandidate === "mock" ? fallback.quoteProviderId : quoteProviderCandidate ?? fallback.quoteProviderId;
  const legacyFallbacks = settings?.fallbackProviderIds;
  const quoteFallbackProviderIds = Array.isArray(settings?.quoteFallbackProviderIds)
    ? settings.quoteFallbackProviderIds.filter((providerId) => providerId !== "mock" && providerId !== quoteProviderId)
    : Array.isArray(legacyFallbacks)
      ? legacyFallbacks.filter((providerId) => providerId !== "mock" && providerId !== quoteProviderId)
      : fallback.quoteFallbackProviderIds;
  const chartProviderId = settings?.chartProviderId === "mock"
    ? fallback.chartProviderId
    : settings?.chartProviderId ?? fallback.chartProviderId;
  const chartFallbackProviderIds = Array.isArray(settings?.chartFallbackProviderIds)
    ? settings.chartFallbackProviderIds.filter((providerId) => providerId !== "mock" && providerId !== chartProviderId)
    : fallback.chartFallbackProviderIds;
  const floatingWindowInitialPosition = normalizeFloatingWindowInitialPosition(
    settings?.floatingWindowInitialPosition,
    fallback.floatingWindowInitialPosition
  );
  const aiAnalysisProviderId = normalizeAiAnalysisProviderId(
    settings?.aiAnalysisProviderId,
    fallback.aiAnalysisProviderId
  );
  const defaultAnalysisType = normalizeAiAnalysisType(settings?.defaultAnalysisType, fallback.defaultAnalysisType);
  const defaultAnalysisHorizon = normalizeAiAnalysisHorizon(
    settings?.defaultAnalysisHorizon,
    fallback.defaultAnalysisHorizon
  );

  return {
    ...fallback,
    ...settings,
    quoteProviderId,
    quoteFallbackProviderIds,
    chartProviderId,
    chartFallbackProviderIds,
    autoRefreshMode: getAutoRefreshMode(settings?.autoRefreshMode != null || typeof settings?.autoRefreshEnabled === "boolean"
      ? { autoRefreshMode: settings.autoRefreshMode, autoRefreshEnabled: settings.autoRefreshEnabled ?? fallback.autoRefreshEnabled }
      : fallback),
    enableQuoteFallback: settings?.enableQuoteFallback ?? settings?.enableFallback ?? fallback.enableQuoteFallback,
    enableChartFallback: settings?.enableChartFallback ?? fallback.enableChartFallback,
    floatingWindowInitialPosition,
    aiAnalysisProviderId,
    openaiCompatibleBaseUrl: typeof settings?.openaiCompatibleBaseUrl === "string" ? settings.openaiCompatibleBaseUrl : fallback.openaiCompatibleBaseUrl,
    openaiCompatibleModel: typeof settings?.openaiCompatibleModel === "string" ? settings.openaiCompatibleModel : fallback.openaiCompatibleModel,
    aiAnalysisPrompt: typeof settings?.aiAnalysisPrompt === "string" ? settings.aiAnalysisPrompt : fallback.aiAnalysisPrompt,
    technicalAiPrompt: typeof settings?.technicalAiPrompt === "string" ? settings.technicalAiPrompt : fallback.technicalAiPrompt,
    technicalAiIncludeChartImage: typeof settings?.technicalAiIncludeChartImage === "boolean"
      ? settings.technicalAiIncludeChartImage
      : fallback.technicalAiIncludeChartImage,
    aiAnalysisTimeoutMs: normalizePositiveInt(settings?.aiAnalysisTimeoutMs, fallback.aiAnalysisTimeoutMs),
    defaultAnalysisType,
    defaultAnalysisHorizon
  };
}

function toPersistedSettings(settings: MarketProviderSettings): MarketProviderSettings {
  return {
    quoteProviderId: settings.quoteProviderId === "mock" ? "sina" : settings.quoteProviderId,
    quoteFallbackProviderIds: settings.quoteFallbackProviderIds.filter((providerId) => providerId !== "mock"),
    chartProviderId: settings.chartProviderId === "mock" ? "sina" : settings.chartProviderId,
    chartFallbackProviderIds: settings.chartFallbackProviderIds.filter((providerId) => providerId !== "mock"),
    refreshIntervalMs: settings.refreshIntervalMs,
    autoRefreshEnabled: settings.autoRefreshEnabled,
    autoRefreshMode: getAutoRefreshMode(settings),
    requestTimeoutMs: settings.requestTimeoutMs,
    nearPriceThreshold: settings.nearPriceThreshold,
    notificationsEnabled: settings.notificationsEnabled,
    notificationCooldownMs: settings.notificationCooldownMs,
    notifyNearBuyEnabled: settings.notifyNearBuyEnabled,
    notifyNearSellEnabled: settings.notifyNearSellEnabled,
    notifyTaskCompletedEnabled: settings.notifyTaskCompletedEnabled,
    maxBatchSize: settings.maxBatchSize,
    enableQuoteFallback: settings.enableQuoteFallback,
    enableChartFallback: settings.enableChartFallback,
    enableCacheFallback: settings.enableCacheFallback,
    staleAfterMs: settings.staleAfterMs,
    launchAtLoginEnabled: settings.launchAtLoginEnabled,
    floatingWindowInitialPosition: settings.floatingWindowInitialPosition,
    aiAnalysisProviderId: settings.aiAnalysisProviderId,
    openaiCompatibleBaseUrl: settings.openaiCompatibleBaseUrl,
    openaiCompatibleModel: settings.openaiCompatibleModel,
    aiAnalysisPrompt: settings.aiAnalysisPrompt,
    technicalAiPrompt: settings.technicalAiPrompt,
    technicalAiIncludeChartImage: settings.technicalAiIncludeChartImage,
    aiAnalysisTimeoutMs: settings.aiAnalysisTimeoutMs,
    defaultAnalysisType: settings.defaultAnalysisType,
    defaultAnalysisHorizon: settings.defaultAnalysisHorizon
  };
}

function normalizeFloatingWindowInitialPosition(
  value: unknown,
  fallback: FloatingWindowInitialPosition
): FloatingWindowInitialPosition {
  return value === "topLeft" || value === "topRight" || value === "bottomLeft" || value === "bottomRight"
    ? value
    : fallback;
}

function normalizeAiAnalysisProviderId(value: unknown, fallback: AiAnalysisProviderId): AiAnalysisProviderId {
  return value === "openai-compatible" || value === "codex-cli" || value === "claude-cli" || value === "anthropic-compatible"
    ? "openai-compatible"
    : fallback;
}

function normalizeAiAnalysisType(value: unknown, fallback: AiAnalysisType): AiAnalysisType {
  return value === "quick" || value === "deep" ? value : fallback;
}

function normalizeAiAnalysisHorizon(value: unknown, fallback: AiAnalysisHorizon): AiAnalysisHorizon {
  return value === "short" || value === "medium" || value === "long" ? value : fallback;
}

function normalizePositiveInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : fallback;
}

function normalizeCardName(card: StockCard | (Omit<StockCard, "name"> & { name?: string })): string {
  const name = card.name?.trim();
  return name || `${card.market} ${card.symbol}`;
}

function normalizeCard(card: StockCard | (Omit<StockCard, "name"> & { name?: string; pinned?: boolean })): StockCard {
  return {
    id: card.id,
    instrumentId: card.instrumentId,
    laneId: card.laneId,
    market: card.market,
    symbol: card.symbol,
    name: normalizeCardName(card),
    plannedBuyPrice: card.plannedBuyPrice,
    plannedSellPrice: card.plannedSellPrice,
    plannedBuyQuantity: card.plannedBuyQuantity ?? null,
    plannedSellQuantity: card.plannedSellQuantity ?? null,
    sortOrder: card.sortOrder,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
    rowVersion: card.rowVersion
  };
}

function createFallbackFloatingWindow(stockCardId: string, isPinned: boolean): FloatingStockWindow {
  const now = new Date().toISOString();
  return {
    stockCardId,
    isPinned,
    x: 80,
    y: 80,
    width: 220,
    height: 108,
    createdAt: now,
    updatedAt: now
  };
}

function createUnavailableAiProviderStatus(
  providerId: AiAnalysisProviderId,
  errorMessage: string
): AiProviderStatus {
  return {
    providerId,
    displayName: "OpenAI Compatible",
    status: "unavailable",
    version: null,
    executablePath: null,
    lastCheckedAt: new Date().toISOString(),
    errorMessage
  };
}

function quoteFromCacheRow(row: QuoteCacheRow): NormalizedQuote {
  return {
    market: row.market,
    symbol: row.symbol,
    providerSymbol: `${row.providerId}:${row.market}:${row.symbol}`,
    quoteProviderId: row.providerId,
    name: row.name,
    price: row.price,
    previousClose: row.previousClose,
    open: row.open,
    high: row.high,
    low: row.low,
    changeAmount: row.changeAmount,
    changePercent: row.changePercent,
    volume: row.volume,
    turnoverAmount: row.turnoverAmount,
    updatedAt: row.quoteUpdatedAt,
    status: row.error ? "error" : row.stale ? "stale" : "ok",
    errorMessage: row.error ?? undefined
  };
}

function quoteToCacheRow(quote: NormalizedQuote): QuoteCacheRow {
  return {
    market: quote.market,
    symbol: quote.symbol,
    providerId: quote.quoteProviderId,
    name: quote.name,
    price: quote.price,
    changeAmount: quote.changeAmount,
    changePercent: quote.changePercent,
    open: quote.open,
    high: quote.high,
    low: quote.low,
    previousClose: quote.previousClose,
    turnoverAmount: quote.turnoverAmount,
    volume: quote.volume,
    quoteUpdatedAt: quote.updatedAt,
    cachedAt: new Date().toISOString(),
    stale: quote.status === "stale",
    error: quote.status === "error" || quote.status === "not_found" ? quote.errorMessage ?? quote.status : null
  };
}

export function portableUiPreferences(preferences: UiPreferencesModel): UiPreferencesModel {
  const {
    theme,
    language,
    compactCardMode,
    collapsedLaneIds,
    lastSearchKeyword,
    lastActiveFilter
  } = preferences;
  return {
    theme,
    language,
    compactCardMode,
    collapsedLaneIds: collapsedLaneIds ? [...collapsedLaneIds] : undefined,
    lastSearchKeyword,
    lastActiveFilter
  };
}

function canUseTauriCommands(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}

function canUseLocalStorage(): boolean {
  return typeof window !== "undefined" && Boolean(window.localStorage);
}
