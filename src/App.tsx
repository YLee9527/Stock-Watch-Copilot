import { checkDesktopUpdateOnStartup } from "./services/updates/desktopUpdater";
import { MarketCenterWindow } from "./MarketCenterWindow";
import { SettingsWindow } from "./SettingsWindow";
import { modelProviders, type EffectiveModels } from "./services/analysis/ModelProviderService";
import { TaskManager } from "./components/research/TaskManager";
import type { ScheduleContext } from "./components/research/taskSchedules";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertSettingsDialog, type TechnicalAlertSave } from "./components/AlertSettingsDialog";
import { CardAlertsContext } from "./components/CardAlertIcons";
import { CardIntradayContext } from "./components/StockSparkline";
import { CardIntradayCache } from "./services/market/CardIntradayCache";
import { isLongChartInterval } from "./services/market/barTime";
import { getAutoRefreshMode, isQuoteAutoRefreshActive } from "./services/market/tradingHours";
import { FinancialVisibilityContext } from "./components/FinancialVisibilityContext";
import { nativeIntradayPersistence } from "./services/market/IntradayPersistence";
import { portfolioProfit } from "./services/board/portfolioProfit";
import { useExternalDataPublisher } from "./services/externalData/publisher";
import { ResearchCardContext, type Change } from "./components/research/ResearchCardContext";
import { invoke,isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ResearchWorkspace, type ResearchTarget, type WorkspaceMode } from "./components/research/ResearchWorkspace";
import { OnboardingGuide, ONBOARDING_VERSION } from "./components/OnboardingGuide";
import { LaunchLanding, launchWasEntered, markLaunchEntered } from "./components/LaunchLanding";
import { Board } from "./components/Board";
import { AiAnalysisCompareDialog, AiAnalysisHistoryDialog, AiAnalysisReportDialog } from "./components/AiAnalysis";
import { ContextMenu } from "./components/ContextMenu";
import { StockDetailsPage } from "./components/StockDetailsPage";
import { StockAnalysisPanel } from "./components/StockAnalysisPanel";
import { StockPage } from "./components/StockPage";
import { StockReviewTimeline } from "./components/StockReviewTimeline";
import {
  AddLanePopover,
  AddStockPopover,
  ConfirmDialog,
  TextInputDialog
} from "./components/Popover";
import { StatusBar, type ModelActivity } from "./components/StatusBar";
import { TitleBar } from "./components/TitleBar";
import { CompanyInformationPage } from "./components/CompanyInformationPage";
import { XueqiuCommunityPage } from "./components/XueqiuContent";
import { ProfitCalendar } from "./components/ProfitCalendar";
import { Toolbar } from "./components/Toolbar";
import { useI18n } from "./services/i18n/useI18n";
import { applyThemePreference } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import type {
  AiAnalysisHorizon,
  AiAnalysisType,
  AiProviderStatus,
  AppState,
  AlertState,
  ChartInterval,
  ChartLoadResult,
  ContextMenuState,
  FloatingStockSnapshot,
  FloatingStockWindow,
  MarketProviderId,
  MarketType,
  NormalizedQuote,
  QuoteRefreshResult,
  StockCard,
  StockAnalysisReport,
  StockPositionSummary,
  TechnicalAlertSubscription,
  TechnicalAiReport,
  TechnicalAiRequest,
  TechnicalAnalysisResult,
  TechnicalInterpretationResult
} from "./types/domain";
import type { DropPlacement } from "./services/board/reorder";
import { AiAnalysisProviderRegistry } from "./services/analysis/AiAnalysisProviderRegistry";
import { AiAnalysisService } from "./services/analysis/AiAnalysisService";
import { shouldConfirmRepeatAnalysis } from "./services/analysis/analysisWorkflow";
import { StockQuickView } from "./components/StockQuickView";
import { reorderCardsByDrop, reorderLanesByDrop } from "./services/board/reorder";
import { createDefaultAppState } from "./data/defaultState";
import { identityKey, MarketDataService } from "./services/market/MarketDataService";
import { toAshareInstrumentId } from "./services/market/securityIdentity";
import { ProviderRegistry } from "./services/market/ProviderRegistry";
import { runtimeMarketSettings } from "./services/market/runtimeMarketSettings";
import { AlertService, type AlertNotificationCandidate } from "./services/alerts/AlertService";
import { computeStockCardStatus } from "./services/status/stockStatus";
import { WeixinPriceNotifications } from "./services/notifications/WeixinNotifications";
import { NotificationService } from "./services/notifications/NotificationService";
import {
  APP_DATA_IMPORTED_EVENT,
  AI_PROVIDER_CREDENTIALS_CHANGED_EVENT,
  FLOATING_STOCK_WINDOW_READY_EVENT,
  FLOATING_STOCK_WINDOWS_CHANGED_EVENT,
  STOCK_TRADES_UPDATED_EVENT,
  STOCK_TRADING_WINDOW_READY_EVENT,
  STOCK_CARD_CREATED_EVENT,
  StorageService,
  type BackupImportResult
} from "./services/storage/StorageService";
import { formatPrice } from "./utils/format";
import { TechnicalAnalysisEngine } from "./services/technical/TechnicalAnalysisEngine";
import { TechnicalInterpretationEngine } from "./services/technical/TechnicalInterpretationEngine";
import { DETAIL_ANALYSIS_HISTORY_LIMIT } from "./services/technical/TechnicalAnalysisConfig";
import { TechnicalAiCopilotService } from "./services/technical/TechnicalAiCopilotService";
import { createTechnicalAiChartImage } from "./services/technical/TechnicalAiChartImage";
import { OpenAiCompatibleTechnicalProvider } from "./services/technical/OpenAiCompatibleTechnicalProvider";
import { TechnicalAlertScheduler } from "./services/technical/TechnicalAlertScheduler";
import { showToast, ToastViewport } from "./components/ToastViewport";
import { TechnicalAlertSubscriptionService } from "./services/technical/TechnicalAlertSubscriptionService";
import { companyInformationService, toAiNewsSnapshot } from "./services/information/CompanyInformationService";
import { openValidatedExternalUrl } from "./services/information/externalUrl";
import { useZenMode } from "./services/window/useZenMode";
import { installWatchlistDeepLinkHandler } from "./services/deepLink";
import { getOverlayScrollElement } from "./services/scrollbars/overlayScrollbars";

type AddStockForm = {
  laneId: string;
  market: MarketType;
  symbol: string;
  anchor?: {
    x: number;
    y: number;
  };
};

type AlertSettingsState = {
  cardId: string;
  field: "plannedBuyPrice" | "plannedSellPrice";
  proposedPrice?: number;
  interval?: ChartInterval;
};

type RenameLaneDialogState = {
  laneId: string;
};

type DeleteDialogState =
  | {
      kind: "card";
      cardId: string;
    }
  | {
      kind: "lane";
      laneId: string;
    };

type AnalysisRunState = {
  running: boolean;
  errorMessage: string | null;
};

type AnalysisHistoryDialogState = {
  cardId: string;
  reports: StockAnalysisReport[];
};

type AnalysisPriceConfirmState = {
  cardId: string;
  field: "plannedBuyPrice" | "plannedSellPrice";
  price: number;
};

type AnalysisRepeatConfirmState = {
  cardId: string;
  analysisType: AiAnalysisType;
  analysisHorizon: AiAnalysisHorizon;
  latestReport: StockAnalysisReport;
};

type AnalysisCompareDialogState = {
  latestReport: StockAnalysisReport;
  comparisonReport: StockAnalysisReport;
};

const storage = new StorageService();
const isSettingsRoute = () => /^#\/settings(?:\/storage)?$/.test(window.location.hash);
const loadCalendarTrades = async (id: string) => (await storage.loadStockTradingContext(id)).trades;
const alertService = new AlertService();
const notificationService = new NotificationService();
const weixinPriceNotifications = new WeixinPriceNotifications();
const aiAnalysisService = new AiAnalysisService(new AiAnalysisProviderRegistry(storage));
const technicalAnalysisEngine = new TechnicalAnalysisEngine();
const technicalInterpretationEngine = new TechnicalInterpretationEngine();
const technicalAiCopilotService = new TechnicalAiCopilotService(new OpenAiCompatibleTechnicalProvider(storage));

const technicalAlertSubscriptionService = new TechnicalAlertSubscriptionService(storage);
const technicalAlertScheduler = new TechnicalAlertScheduler(storage, notificationService);

export default function App() {
  const uiPreferences = useUiPreferences(storage);
  const savedInformationProvider = uiPreferences.companyInformationProvider;
  const informationProvider = savedInformationProvider === "eastmoney" || savedInformationProvider === "tencent" || savedInformationProvider === "tonghuashun"
    ? savedInformationProvider
    : "sina";
  const { language, t } = useI18n(uiPreferences);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [showGuide, setShowGuide] = useState(() => (storage.loadUiPreferences().onboardingVersion ?? 0) < ONBOARDING_VERSION);
  const [showLanding, setShowLanding] = useState(() => !launchWasEntered());
  const [loadError, setLoadError] = useState("");
  const [appState, setAppState] = useState<AppState>(() => createDefaultAppState());
  const [marketMinute, setMarketMinute] = useState(() => Math.floor(Date.now() / 60_000));
  const zen = useZenMode();
  const zenScroll = useRef<{ element: HTMLElement; left: number; top: number }[]>([]);
  const setZenEnabled = zen.setEnabled;
  const changeZenMode = useCallback((enabled: boolean) => {
    void setZenEnabled(enabled).catch(error => {
      console.error("Zen mode transition failed", error);
      showToast({ message: t(enabled ? "zen.enterError" : "zen.exitError"), tone: "error" });
    });
  }, [setZenEnabled, t]);

  const savedRefreshMode = getAutoRefreshMode(appState.settings);
  const autoRefreshMode = zen.active && savedRefreshMode === "off" ? "smart" : savedRefreshMode;
  const autoRefreshActive = useMemo(() => isQuoteAutoRefreshActive(
    autoRefreshMode, appState.cards, new Date(marketMinute * 60_000)
  ), [autoRefreshMode, appState.cards, marketMinute]);
  const [quotes, setQuotes] = useState<Map<string, NormalizedQuote>>(() => new Map());
  const liveRefresh = useRef<QuoteRefreshResult | null>(null);
  const [alertStates, setAlertStates] = useState<AlertState[]>([]);
  const [technicalAlertSubscriptions, setTechnicalAlertSubscriptions] = useState<TechnicalAlertSubscription[]>([]);
  const [floatingWindows, setFloatingWindows] = useState<FloatingStockWindow[]>([]);
  const [positionSummaries, setPositionSummaries] = useState<Map<string, StockPositionSummary>>(() => new Map());
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarRefresh, setCalendarRefresh] = useState(0);
  const tradeCardIds = useMemo(() => [...positionSummaries.values()].filter(summary => summary.hasTransactions).map(summary => summary.stockCardId), [positionSummaries]);
  const [marketOpened, setMarketOpened] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(isSettingsRoute);
  useEffect(() => {
    const syncHash = () => setSettingsOpen(isSettingsRoute());
    window.addEventListener("hashchange", syncHash);
    const subscription = canUseTauriEvents() ? listen("open-settings-page", () => setSettingsOpen(true)) : undefined;
    return () => {
      window.removeEventListener("hashchange", syncHash);
      void subscription?.then(stop => stop());
    };
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    const subscription = listen("open-market-workspace", () => { setMarketOpened(true); setWorkspace("market"); });
    return () => { void subscription.then(stop => stop()); };
  }, []);
  const [workspace,setWorkspace]=useState<WorkspaceMode | "market">("board");
  const calendarOpen = showCalendar && (workspace === "board" || workspace === "split");
  const [taskManager, setTaskManager] = useState<ScheduleContext | null>(null);
  const taskManagerOrigin = useRef<HTMLElement | null>(null);
  const [researchTarget,setResearchTarget]=useState<ResearchTarget|null>(null);
  const [researchWidth,setResearchWidth]=useState(42);
  const [researchChanges,setResearchChanges]=useState<Map<string,Change>>(new Map());
  useEffect(()=>{
    if(!isTauri())return;
    let active=true;
    const load=async()=>{try{const rows=await invoke<Change[]>("research_changes");if(active)setResearchChanges(new Map(rows.reverse().map(c=>[c.instrument,c])));}catch(e){console.error("Research updates",e);}};
    void load();const timer=setInterval(load,15000);return()=>{active=false;clearInterval(timer)};
  },[]);
  function openChange(change:Change){
    const [,market,symbol]=change.instrument.split(":");
    setResearchTarget(prev=>({market,symbol,sequence:(prev?.sequence??0)+1,task:change.task,run:change.run}));setWorkspace("split");
  }
  function openResearch(card:StockCard){
    setResearchTarget(prev=>({market:card.market,symbol:card.symbol,sequence:(prev?.sequence??0)+1}));
    setWorkspace("split");setContextMenu(null);
  }
  const [query, setQuery] = useState(() => storage.loadUiPreferences().lastSearchKeyword ?? "");
  useEffect(() => {
    if (!isTauri()) return;
    const subscription = listen<{ task: string; market: string; symbol: string; draft: string }>("selection-open-research", event => {
      setResearchTarget(previous => ({ ...event.payload, sequence: (previous?.sequence ?? 0) + 1 }));
      setWorkspace("agent");
    });
    return () => { void subscription.then(stop => stop()); };
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    const subscription = listen<string>("selection-locate-card", event => {
      setQuery(""); setWorkspace("board");
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const card = Array.from(document.querySelectorAll<HTMLElement>("[data-card-id]")).find(node => node.dataset.cardId === event.payload);
        card?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
        card?.focus({ preventScroll: true });
      }));
    });
    return () => { void subscription.then(stop => stop()); };
  }, []);
  const [laneName, setLaneName] = useState("");
  const [showLanePopover, setShowLanePopover] = useState(false);
  const [addStockForm, setAddStockForm] = useState<AddStockForm | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [alertSettings, setAlertSettings] = useState<AlertSettingsState | null>(null);
  const [renameLaneDialog, setRenameLaneDialog] = useState<RenameLaneDialogState | null>(null);
  const [renameLaneInput, setRenameLaneInput] = useState("");
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState | null>(null);
  const [detailChartInterval, setDetailChartInterval] = useState<ChartInterval>("5m");
  const [detailChartResult, setDetailChartResult] = useState<ChartLoadResult | null>(null);
  const [detailChartLoading, setDetailChartLoading] = useState(false);
  const [stockPage, setStockPage] = useState<{ cardId: string; kind: "details" | "information" | "review" | "community" } | null>(null);
  const [latestTechnicalAiReport, setLatestTechnicalAiReport] = useState<TechnicalAiReport | null>(null);
  const [technicalAiHistory, setTechnicalAiHistory] = useState<TechnicalAiReport[]>([]);
  const [technicalAiRunning, setTechnicalAiRunning] = useState(false);
  const [technicalAiError, setTechnicalAiError] = useState<string | null>(null);
  const [technicalAiHistoryOpen, setTechnicalAiHistoryOpen] = useState(false);
  const [detailTechnicalAiChartImage, setDetailTechnicalAiChartImage] = useState<TechnicalAiRequest["chartImage"]>();
  const [technicalAiChartImageError, setTechnicalAiChartImageError] = useState<string | null>(null);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [aiProviderStatus, setAiProviderStatus] = useState<AiProviderStatus | null>(null);
  const [aiProviderCredentialRevision, setAiProviderCredentialRevision] = useState(0);
  const [modelActivity, setModelActivity] = useState<ModelActivity>();
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const update = (next: ModelActivity) => {
      if (active && Array.isArray(next?.running)) {
        setModelActivity(previous => previous && previous.revision > next.revision ? previous : next);
      }
    };
    void (async () => {
      try {
        const stop = await listen<ModelActivity>("model-activity-changed", event => update(event.payload));
        if (active) unsubscribe = stop;
        else stop();
      } catch {
        // The initial snapshot is still useful if events are unavailable.
      }
      if (active) void invoke<ModelActivity>("model_activity_snapshot").then(update).catch(() => {});
    })();
    return () => { active = false; unsubscribe?.(); };
  }, []);
  const [effectiveModels, setEffectiveModels] = useState<EffectiveModels | null>(null);
  useEffect(() => {
    if (!isTauri() || settingsOpen) return;
    let active = true;
    modelProviders.effective()
      .then(models => { if (active) setEffectiveModels(models); })
      .catch(() => { if (active) setEffectiveModels(null); });
    return () => { active = false; };
  }, [settingsOpen, aiProviderCredentialRevision]);
  const [latestAnalysisReports, setLatestAnalysisReports] = useState<Map<string, StockAnalysisReport>>(() => new Map());
  const [analysisRunStates, setAnalysisRunStates] = useState<Map<string, AnalysisRunState>>(() => new Map());
  const [analysisReportDialog, setAnalysisReportDialog] = useState<StockAnalysisReport | null>(null);
  const [analysisHistoryDialog, setAnalysisHistoryDialog] = useState<AnalysisHistoryDialogState | null>(null);
  const [analysisPriceConfirm, setAnalysisPriceConfirm] = useState<AnalysisPriceConfirmState | null>(null);
  const [analysisRepeatConfirm, setAnalysisRepeatConfirm] = useState<AnalysisRepeatConfirmState | null>(null);
  const [analysisCompareDialog, setAnalysisCompareDialog] = useState<AnalysisCompareDialogState | null>(null);
  const [currentTime, setCurrentTime] = useState(() => new Date().toLocaleTimeString(language, { hour12: false }));
  const [lastRefresh, setLastRefresh] = useState<QuoteRefreshResult>(() => ({
    requestedQuoteProviderId: appState.settings.quoteProviderId,
    effectiveQuoteProviderId: appState.settings.quoteProviderId,
    requested: 0,
    succeeded: 0,
    failed: 0,
    quotes: [],
    errors: [],
    startedAt: new Date().toISOString(),
    finishedAt: ""
  }));
  const serviceRef = useRef(new MarketDataService(new ProviderRegistry(), runtimeMarketSettings(appState.settings)));
  const intradayCache = useMemo(() => new CardIntradayCache(input => serviceRef.current.loadChart(input, { kind: "intraday", limit: 500 }),
    nativeIntradayPersistence([appState.settings.quoteProviderId, ...(appState.settings.enableQuoteFallback ? appState.settings.quoteFallbackProviderIds : [])])),
    [appState.settings.quoteProviderId, appState.settings.quoteFallbackProviderIds.join(","), appState.settings.enableQuoteFallback, appState.settings.requestTimeoutMs]);
  const quotesRef = useRef(new Map<string, NormalizedQuote>());
  const alertStatesRef = useRef<AlertState[]>([]);
  const technicalAlertSubscriptionsRef = useRef<TechnicalAlertSubscription[]>([]);
  const detailChartRequestRef = useRef(0);
  const detailChartInFlightRef = useRef(false);
  const detailTechnicalAiRequestRef = useRef(0);

  useEffect(() => {
    if (!canUseTauriEvents()) {
      return;
    }
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void installWatchlistDeepLinkHandler(() => {
      window.location.hash = "#/";
      setContextMenu(null);
      closeStockPage();
    }).then((handler) => {
      if (cancelled) {
        handler();
      } else {
        unlisten = handler;
      }
    }).catch((error) => {
      console.error("failed to install watchlist deep-link handler", error);
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!canUseTauriEvents()) return;
    let unlisten: (() => void) | undefined;
    void listen<StockCard>(STOCK_CARD_CREATED_EVENT, (event) => {
      setAppState((current) => current.cards.some((card) => card.id === event.payload.id)
        ? current
        : { ...current, cards: [...current.cards, event.payload] });
    }).then((handler) => { unlisten = handler; }).catch((error) => {
      console.error("failed to listen stock-card-created event", error);
    });
    return () => unlisten?.();
  }, []);

  useEffect(() => applyThemePreference(uiPreferences.theme), [uiPreferences.theme]);

  useEffect(() => {
    const title = t("app.title");
    document.title = title;
    if (isTauri()) void getCurrentWindow().setTitle(title).catch(() => {});
  }, [t]);

  useEffect(() => {
    setCurrentTime(new Date().toLocaleTimeString(language, { hour12: false }));
  }, [language]);

  useEffect(() => {
    serviceRef.current.setSettings(runtimeMarketSettings(appState.settings));
  }, [appState.settings]);

  useEffect(() => {
    if (loadStatus !== "ready") {
      return;
    }

    let cancelled = false;
    setAiProviderStatus({
      providerId: appState.settings.aiAnalysisProviderId,
      displayName: "OpenAI Compatible",
      status: "checking",
      version: null,
      executablePath: null,
      lastCheckedAt: null,
      errorMessage: null
    });
    void aiAnalysisService.checkProviderStatus(appState.settings).then((status) => {
      if (!cancelled) {
        setAiProviderStatus(status);
      }
    }).catch((error) => {
      if (!cancelled) {
        setAiProviderStatus({
          providerId: appState.settings.aiAnalysisProviderId,
          displayName: "OpenAI Compatible",
          status: "error",
          version: null,
          executablePath: null,
          lastCheckedAt: new Date().toISOString(),
          errorMessage: error instanceof Error ? error.message : "AI provider check failed"
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    appState.settings.aiAnalysisProviderId,
    appState.settings.aiAnalysisTimeoutMs,
    appState.settings.openaiCompatibleBaseUrl,
    appState.settings.openaiCompatibleModel,
    aiProviderCredentialRevision,
    loadStatus
  ]);

  useEffect(() => {
    let cancelled = false;

    async function loadPersistedState() {
      try {
        const [loadedState, cachedQuotes, loadedAlertStates, loadedTechnicalSubscriptions] = await Promise.all([
          storage.loadBusinessState(),
          storage.loadQuoteCache(),
          storage.loadAlertStates(),
          storage.loadTechnicalAlertSubscriptions()
        ]);
        const [loadedFloatingWindows, loadedPositionSummaries] = await Promise.all([
          storage.loadFloatingStockWindows(),
          storage.loadStockPositionSummaries(loadedState.cards.map((card) => card.id))
        ]);
        if (cancelled) {
          return;
        }

        setAppState(loadedState);
        serviceRef.current.setSettings(runtimeMarketSettings(loadedState.settings));
        serviceRef.current.primeCache(cachedQuotes);
        const cachedQuoteMap = new Map(cachedQuotes.map((quote) => [identityKey(quote), quote]));
        const cachedRefresh = createRefreshStateFromQuotes(loadedState.settings.quoteProviderId, cachedQuotes);
        quotesRef.current = cachedQuoteMap;
        alertStatesRef.current = loadedAlertStates;
        technicalAlertSubscriptionsRef.current = loadedTechnicalSubscriptions;
        setQuotes(cachedQuoteMap);
        setAlertStates(loadedAlertStates);
        setTechnicalAlertSubscriptions(loadedTechnicalSubscriptions);
        setFloatingWindows(loadedFloatingWindows);
        setPositionSummaries(new Map(loadedPositionSummaries.map((summary) => [summary.stockCardId, summary])));
        setLastRefresh(cachedRefresh);
        void storage.syncLaunchAtLogin(loadedState.settings.launchAtLoginEnabled);
        void storage.restoreFloatingStockWindows().then(setFloatingWindows).catch((error) => {
          console.error("failed to restore floating windows", error);
        });
        setLoadStatus("ready");
      } catch (error) {
        if (cancelled) {
          return;
        }

        setLoadError(error instanceof Error ? error.message : "failed to load persisted data");
        setLoadStatus("error");
      }
    }

    void loadPersistedState();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    storage.saveUiPreferences({
      ...storage.loadUiPreferences(),
      lastSearchKeyword: query
    });
  }, [query]);

  useEffect(() => {
    if (loadStatus !== "ready") {
      return;
    }

    const snapshots = createFloatingSnapshots({
      cards: appState.cards,
      floatingWindows,
      quotes,
      nearPriceThreshold: appState.settings.nearPriceThreshold,
      language
    });
    let active = true;
    void publishFloatingSnapshots(snapshots, intradayCache, () => active).catch((error) => {
      console.error("failed to emit floating stock snapshots", error);
    });
    void storage.syncWidgetSnapshot(snapshots, appState.settings.staleAfterMs).catch((error) => {
      console.debug("widget snapshot sync is unavailable", error);
    });
    return () => { active = false; };
  }, [
    intradayCache,
    appState.cards,
    appState.settings.nearPriceThreshold,
    appState.settings.staleAfterMs,
    floatingWindows,
    language,
    loadStatus,
    quotes
  ]);

  useEffect(() => {
    if (loadStatus !== "ready" || !canUseTauriEvents()) {
      return;
    }

    let unlisten: (() => void) | undefined;
    let active = true;
    void listen<{ stockCardId: string }>(FLOATING_STOCK_WINDOW_READY_EVENT, () => {
      void publishFloatingSnapshots(
        createFloatingSnapshots({
          cards: appState.cards,
          floatingWindows,
          quotes: quotesRef.current,
          nearPriceThreshold: appState.settings.nearPriceThreshold,
          language
        }), intradayCache, () => active
      ).catch(error => console.error("failed to publish floating trends", error));
    })
      .then((handler) => {
        if (!active) { handler(); return; }
        unlisten = handler;
      })
      .catch((error) => {
        console.error("failed to listen floating window ready event", error);
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [appState.cards, appState.settings.nearPriceThreshold, floatingWindows, language, loadStatus, intradayCache]);

  useEffect(() => {
    if (loadStatus !== "ready" || !canUseTauriEvents()) {
      return;
    }

    let unlisten: (() => void) | undefined;
    void listen<FloatingStockWindow[]>(FLOATING_STOCK_WINDOWS_CHANGED_EVENT, (event) => {
      setFloatingWindows((current) =>
        event.payload.reduce((nextWindows, nextWindow) => upsertFloatingWindow(nextWindows, nextWindow), current)
      );
    })
      .then((handler) => {
        unlisten = handler;
      })
      .catch((error) => {
        console.error("failed to listen floating window changes", error);
      });

    return () => {
      unlisten?.();
    };
  }, [loadStatus]);

  useEffect(() => {
    if (loadStatus !== "ready" || !canUseTauriEvents()) {
      return;
    }

    let unlistenReady: (() => void) | undefined;
    let unlistenUpdated: (() => void) | undefined;
    void listen<{ stockCardId: string }>(STOCK_TRADING_WINDOW_READY_EVENT, (event) => {
      const card = appState.cards.find((item) => item.id === event.payload.stockCardId);
      if (card) {
        void storage.emitStockTradingQuote(card.id, quotesRef.current.get(identityKey(card)));
      }
    }).then((handler) => {
      unlistenReady = handler;
    }).catch((error) => console.error("failed to listen trading window ready event", error));

    void listen<{ stockCardId: string }>(STOCK_TRADES_UPDATED_EVENT, (event) => {
      void storage.loadStockPositionSummaries([event.payload.stockCardId]).then(([summary]) => {
        if (summary) {
          setPositionSummaries((current) => new Map(current).set(summary.stockCardId, summary));
        }
      }).catch((error) => console.error("failed to refresh stock position summary", error));
    }).then((handler) => {
      unlistenUpdated = handler;
    }).catch((error) => console.error("failed to listen stock trade updates", error));

    return () => {
      unlistenReady?.();
      unlistenUpdated?.();
    };
  }, [appState.cards, loadStatus]);

  const evaluateAlerts = useCallback(
    async (result: QuoteRefreshResult, quoteMap: Map<string, NormalizedQuote>) => {
      void weixinPriceNotifications.evaluate(appState.cards, quoteMap, positionSummaries).catch(error => console.error("WeChat price alert evaluation failed", error));
      const evaluation = alertService.evaluate({
        cards: appState.cards,
        quotes: quoteMap,
        settings: appState.settings,
        alertStates: alertStatesRef.current,
        refreshResult: result,
        language, positionSummaries
      });
      const successfulCandidates: AlertNotificationCandidate[] = [];

      for (const candidate of evaluation.candidates) {
        if (await notificationService.sendAlert(candidate)) {
          successfulCandidates.push(candidate);
        }
      }

      const notifiedAt = new Date().toISOString();
      const nextAlertStates = alertService.markNotificationsSent(
        evaluation.states,
        successfulCandidates,
        notifiedAt
      );
      alertStatesRef.current = nextAlertStates;
      setAlertStates(nextAlertStates);

      void storage.saveAlertStates(nextAlertStates).catch((error) => {
        console.error("failed to save alert states", error);
      });
      if (successfulCandidates.length > 0) {
        void storage.appendAlertEvents(alertService.createEvents(successfulCandidates, notifiedAt)).catch((error) => {
          console.error("failed to append alert events", error);
        });
      }
    },
    [appState.cards, appState.settings, language, positionSummaries]
  );

  const recalculateAlertStateOnly = useCallback(
    (cards: StockCard[], settings = appState.settings) => {
      const evaluation = alertService.evaluateStateOnly({
        cards,
        quotes: quotesRef.current,
        settings,
        alertStates: alertStatesRef.current,
        refreshResult: lastRefresh,
        positionSummaries,
        language
      });

      alertStatesRef.current = evaluation.states;
      setAlertStates(evaluation.states);
      void storage.saveAlertStates(evaluation.states).catch((error) => {
        console.error("failed to save alert states", error);
      });
    },
    [appState.settings, language, lastRefresh, positionSummaries]
  );

  const refreshQuotes = useCallback(async () => {
    const inputs = appState.cards.map((card) => ({
      market: card.market,
      symbol: card.symbol
    }));
    const result = await serviceRef.current.refreshQuotes(inputs);
    const nextQuotes = new Map(quotesRef.current);
    result.quotes.forEach((quote) => nextQuotes.set(identityKey(quote), quote));

    quotesRef.current = nextQuotes;
    setQuotes(nextQuotes);
    liveRefresh.current = result;
    setLastRefresh(result);
    void storage.saveQuoteCache(result.quotes).catch((error) => {
      console.error("failed to save quote cache", error);
    });
    appState.cards.forEach((card) => {
      void storage.emitStockTradingQuote(card.id, nextQuotes.get(identityKey(card))).catch((error) => {
        console.error("failed to emit stock trading quote", error);
      });
    });

    await evaluateAlerts(result, nextQuotes);
  }, [appState.cards, evaluateAlerts]);

  const refreshCurrentQuotes = useEffectEvent(refreshQuotes);
  useEffect(() => {
    if (loadStatus === "ready") void refreshCurrentQuotes();
  }, [loadStatus, appState.cards, appState.settings.quoteProviderId]);

  useEffect(() => {
    if (loadStatus !== "ready" || !canUseTauriEvents()) {
      return;
    }

    let unlisten: (() => void) | undefined;
    void listen("tray-refresh-requested", () => {
      void refreshQuotes();
    })
      .then((handler) => {
        unlisten = handler;
      })
      .catch((error) => {
        console.error("failed to listen tray refresh event", error);
      });

    return () => {
      unlisten?.();
    };
  }, [loadStatus, refreshQuotes]);

  useEffect(() => {
    if (!canUseTauriEvents()) {
      return;
    }
    let unlisten: (() => void) | undefined;
    void listen<BackupImportResult>(APP_DATA_IMPORTED_EVENT, (event) => {
      storage.saveUiPreferences(event.payload.uiPreferences);
      window.history.replaceState(null, "", "#/settings/storage");
      window.location.reload();
    })
      .then((handler) => {
        unlisten = handler;
      })
      .catch((error) => console.error("failed to listen imported-data event", error));
    return () => unlisten?.();
  }, []);

  useEffect(() => {
    if (loadStatus !== "ready" || !canUseTauriEvents()) {
      return;
    }

    let unlistenSettings: (() => void) | undefined;
    let unlistenCredentials: (() => void) | undefined;
    void listen<Partial<AppState["settings"]>>("app-settings-updated", (event) => {
      setAppState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          ...event.payload
        }
      }));
    })
      .then((handler) => {
        unlistenSettings = handler;
      })
      .catch((error) => {
        console.error("failed to listen settings event", error);
      });

    void listen(AI_PROVIDER_CREDENTIALS_CHANGED_EVENT, () => {
      setAiProviderCredentialRevision((current) => current + 1);
    })
      .then((handler) => {
        unlistenCredentials = handler;
      })
      .catch((error) => {
        console.error("failed to listen AI provider credentials event", error);
      });

    return () => {
      unlistenSettings?.();
      unlistenCredentials?.();
    };
  }, [loadStatus]);

  useEffect(() => {
    if (loadStatus !== "ready") {
      return;
    }

    const summary = alertService.evaluate({
      cards: appState.cards,
      quotes: quotesRef.current,
      settings: appState.settings,
      alertStates: alertStatesRef.current,
      refreshResult: lastRefresh,
      language
    }).summary;
    void storage.updateTraySummary({
      ...summary,
      autoRefreshMode: savedRefreshMode,
      autoRefreshEnabled: isQuoteAutoRefreshActive(savedRefreshMode, appState.cards, new Date(marketMinute * 60_000)),
      floatingPinnedCount: floatingWindows.filter((window) => window.isPinned).length
    }, language).catch((error) => {
      console.error("failed to update tray summary", error);
    });
  }, [alertStates, appState.cards, appState.settings, savedRefreshMode, marketMinute, floatingWindows, language, lastRefresh, loadStatus]);

  useEffect(() => {
    if (loadStatus !== "ready") {
      return;
    }

    const timer = window.setInterval(() => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString(language, { hour12: false }));
      setMarketMinute(Math.floor(now.getTime() / 60_000));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [language, loadStatus]);

  useEffect(() => {
    technicalAlertSubscriptionsRef.current = technicalAlertSubscriptions;
  }, [technicalAlertSubscriptions]);

  useEffect(() => {
    if (loadStatus !== "ready") return;
    let cancelled = false;
    const run = async (force = false) => {
      try {
        const loaded = await technicalAlertScheduler.run({
          subscriptions: technicalAlertSubscriptionsRef.current,
          cards: appState.cards,
          marketData: serviceRef.current,
          settings: appState.settings,
          language,
          force
        });
        if (!cancelled) {
          technicalAlertSubscriptionsRef.current = loaded;
          setTechnicalAlertSubscriptions(loaded);
        }
      } catch (error) {
        console.error("failed to evaluate technical alerts", error);
      }
    };
    void run(true);
    const timer = window.setInterval(() => void run(false), 30_000);
    const onVisible = () => { if (document.visibilityState === "visible") void run(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [appState.cards, appState.settings, language, loadStatus]);

  useEffect(() => {
    function closeFloatingUi() {
      setContextMenu(null);
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        if (zen.active) {
          event.preventDefault();
          if (!event.repeat) changeZenMode(false);
          return;
        }
        if (contextMenu) { setContextMenu(null); return; }
        if (expandedCardId && !alertSettings && !deleteDialog) { closeQuickView(); return; }
        setAddStockForm(null);
        setShowLanePopover(false);
        setAlertSettings(null);
        setRenameLaneDialog(null);
        setDeleteDialog(null);
        if (!alertSettings) closeStockPage();
        setAnalysisReportDialog(null);
        setAnalysisHistoryDialog(null);
        setAnalysisPriceConfirm(null);
        setAnalysisRepeatConfirm(null);
        setAnalysisCompareDialog(null);
      }
    }

    document.addEventListener("click", closeFloatingUi);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("click", closeFloatingUi);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [alertSettings, contextMenu, expandedCardId, deleteDialog, zen.active, changeZenMode]);

  useEffect(() => {
    setExpandedCardId(null);
  }, [workspace, stockPage, taskManager, calendarOpen, settingsOpen, query]);
  useEffect(() => {
    if (!expandedCardId) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest("#stock-quick-view, .stock-card, .context-menu")) setExpandedCardId(null);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expandedCardId]);
  const quickCard = expandedCardId ? appState.cards.find(card => card.id === expandedCardId) : undefined;
  const selectedCard = contextMenu ? appState.cards.find((card) => card.id === contextMenu.cardId) : undefined;
  const stockPageCard = stockPage ? appState.cards.find(card => card.id === stockPage.cardId) : undefined;
  const stockPageQuote = stockPageCard ? quotes.get(identityKey(stockPageCard)) : undefined;
  const stockPageOpen = Boolean(stockPageCard);
  const detailCard = stockPage?.kind === "details" ? stockPageCard : undefined;
  const detailQuote = detailCard ? stockPageQuote : undefined;

  const loadDetailChart = useCallback(async (card: StockCard, interval: ChartInterval, keepExisting = false) => {
    if (keepExisting && detailChartInFlightRef.current) return;
    const requestId = ++detailChartRequestRef.current;
    detailChartInFlightRef.current = true;
    setDetailChartLoading(true);
    if (!keepExisting) setDetailChartResult(null);
    try {
      const result = await serviceRef.current.loadChart(card, { kind: "kline", interval, limit: DETAIL_ANALYSIS_HISTORY_LIMIT });
      if (detailChartRequestRef.current !== requestId) return;
      setDetailChartResult(previous => keepExisting && previous?.series && !result.series
        ? { ...previous, error: result.error, attempts: result.attempts }
        : result);
    } finally {
      if (detailChartRequestRef.current === requestId) {
        detailChartInFlightRef.current = false;
        setDetailChartLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!zen.active) return;
    void refreshCurrentQuotes();
    return () => {
      const positions = zenScroll.current;
      zenScroll.current = [];
      requestAnimationFrame(() => {
        for (const { element, left, top } of positions) element.scrollTo(left, top);
        document.querySelector<HTMLButtonElement>(".zen-enter")?.focus({ preventScroll: true });
      });
    };
  }, [zen.active]);

  useEffect(() => {
    if (zen.active && (settingsOpen || taskManager || stockPage || workspace === "market" || workspace === "agent")) changeZenMode(false);
  }, [changeZenMode, settingsOpen, stockPage, taskManager, workspace, zen.active]);

  useEffect(() => {
    if (loadStatus !== "ready" || !autoRefreshActive) return;
    const timer = window.setInterval(() => {
      if (!isQuoteAutoRefreshActive(autoRefreshMode, appState.cards)) return;
      void refreshQuotes();
      if (detailCard && !settingsOpen && !document.hidden) {
        void loadDetailChart(detailCard, detailChartInterval, true);
      }
    }, appState.settings.refreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [appState.cards, autoRefreshActive, autoRefreshMode, appState.settings.refreshIntervalMs, detailCard, detailChartInterval, loadDetailChart, loadStatus, refreshQuotes, settingsOpen]);

  const detailTechnicalAnalysis: TechnicalAnalysisResult | null = detailChartResult?.series?.kind === "kline"
    ? technicalAnalysisEngine.analyze(detailChartResult.series)
    : null;
  useExternalDataPublisher({
    state: loadStatus, cards: appState.cards, quotes, refresh: liveRefresh.current === lastRefresh ? lastRefresh : null,
    positions: positionSummaries, technical: detailTechnicalAnalysis, marketMinute, active: autoRefreshActive
  });
  const detailTechnicalInterpretation: TechnicalInterpretationResult | null = detailTechnicalAnalysis && detailCard
    ? technicalInterpretationEngine.interpret({ analysis: detailTechnicalAnalysis, quote: detailQuote, card: detailCard })
    : null;
  const detailTechnicalAiRequest: TechnicalAiRequest | null = detailTechnicalAnalysis && detailTechnicalInterpretation && detailCard
    ? technicalAiCopilotService.createRequest({
        card: detailCard,
        quote: detailQuote,
        chartImage: appState.settings.technicalAiIncludeChartImage && detailTechnicalAiChartImage?.sourceFingerprint === detailTechnicalAnalysis.sourceFingerprint
          ? detailTechnicalAiChartImage
          : undefined,
        analysis: detailTechnicalAnalysis,
        interpretation: detailTechnicalInterpretation,
        settings: appState.settings,
        language
      })
    : null;

  useEffect(() => {
    if (!appState.settings.technicalAiIncludeChartImage || !detailCard || !detailTechnicalAnalysis || detailChartResult?.series?.kind !== "kline") {
      setDetailTechnicalAiChartImage(undefined);
      setTechnicalAiChartImageError(null);
      return;
    }
    try {
      setDetailTechnicalAiChartImage(createTechnicalAiChartImage({
        card: detailCard,
        points: detailChartResult.series.points,
        analysis: detailTechnicalAnalysis
      }));
      setTechnicalAiChartImageError(null);
    } catch (error) {
      setDetailTechnicalAiChartImage(undefined);
      setTechnicalAiChartImageError(error instanceof Error ? error.message : "图表图片生成失败。");
    }
  }, [
    appState.settings.technicalAiIncludeChartImage,
    detailCard?.id,
    detailCard?.name,
    detailCard?.plannedBuyPrice,
    detailCard?.plannedSellPrice,
    detailChartResult?.series?.kind,
    detailChartResult?.series?.updatedAt,
    detailTechnicalAnalysis?.sourceFingerprint
  ]);

  useEffect(() => {
    if (!detailCard || !detailTechnicalAiRequest) {
      setLatestTechnicalAiReport(null);
      return;
    }
    const requestId = ++detailTechnicalAiRequestRef.current;
    setLatestTechnicalAiReport(null);
    setTechnicalAiHistory([]);
    setTechnicalAiHistoryOpen(false);
    setTechnicalAiRunning(false);
    setTechnicalAiError(null);
    void technicalAiCopilotService.loadLatest(detailCard.id, detailTechnicalAiRequest.interval)
      .then((report) => {
        if (detailTechnicalAiRequestRef.current === requestId) setLatestTechnicalAiReport(report);
      })
      .catch((error) => {
        if (detailTechnicalAiRequestRef.current === requestId) setTechnicalAiError(error instanceof Error ? error.message : String(error));
      });
  }, [detailCard?.id, detailTechnicalAiRequest?.interval]);

  const alertSettingsCard = alertSettings ? appState.cards.find((card) => card.id === alertSettings.cardId) : undefined;
  const renameLaneTarget = renameLaneDialog
    ? appState.lanes.find((lane) => lane.id === renameLaneDialog.laneId)
    : undefined;
  const deleteCardTarget =
    deleteDialog?.kind === "card" ? appState.cards.find((card) => card.id === deleteDialog.cardId) : undefined;
  const deleteLaneTarget =
    deleteDialog?.kind === "lane" ? appState.lanes.find((lane) => lane.id === deleteDialog.laneId) : undefined;
  const deleteLaneCardCount =
    deleteDialog?.kind === "lane" ? appState.cards.filter((card) => card.laneId === deleteDialog.laneId).length : 0;
  const deleteContainsTrades = deleteDialog?.kind === "card"
    ? Boolean(positionSummaries.get(deleteDialog.cardId)?.hasTransactions)
    : deleteDialog?.kind === "lane"
      ? appState.cards.some((card) => card.laneId === deleteDialog.laneId && positionSummaries.get(card.id)?.hasTransactions)
      : false;
  const addStockLane = addStockForm ? appState.lanes.find((lane) => lane.id === addStockForm.laneId) : undefined;
  const analysisPriceConfirmCard = analysisPriceConfirm
    ? appState.cards.find((card) => card.id === analysisPriceConfirm.cardId)
    : undefined;
  const analysisRepeatConfirmCard = analysisRepeatConfirm
    ? appState.cards.find((card) => card.id === analysisRepeatConfirm.cardId)
    : undefined;
  function updateAppState(updater: (state: AppState) => AppState) {
    setAppState((current) => updater(current));
  }

  async function createLane() {
    const name = laneName.trim();
    if (!name) {
      return;
    }

    const now = new Date().toISOString();
    const lane = {
          id: createId("lane"),
          name,
          sortOrder: appState.lanes.length,
          createdAt: now,
          updatedAt: now,
          rowVersion: 1
        };
    try {
      const [saved] = await storage.saveStockLanes([lane]);
      updateAppState((state) => ({ ...state, lanes: [...state.lanes, saved] }));
      setLaneName(""); setShowLanePopover(false);
    } catch (error) { showToast({ message: language === "zh-CN" ? "分栏创建失败。" : "Failed to create lane.", tone: "error" }); }
  }

  function renameLane(laneId: string) {
    const lane = appState.lanes.find((item) => item.id === laneId);
    if (!lane) {
      return;
    }

    setRenameLaneDialog({ laneId });
    setRenameLaneInput(lane.name);
  }

  function requestDeleteLane(laneId: string) {
    if (!appState.lanes.some((lane) => lane.id === laneId)) {
      return;
    }

    setDeleteDialog({ kind: "lane", laneId });
  }

  async function saveLaneRename() {
    if (!renameLaneDialog) {
      return;
    }

    const nextName = renameLaneInput.trim();
    if (!nextName) {
      return;
    }

    const lane = appState.lanes.find((item) => item.id === renameLaneDialog.laneId);
    if (!lane) return;
    try {
      const [saved] = await storage.saveStockLanes([{ ...lane, name: nextName, updatedAt: new Date().toISOString() }]);
      updateAppState((state) => ({ ...state, lanes: state.lanes.map((item) => item.id === saved.id ? saved : item) }));
      setRenameLaneDialog(null); setRenameLaneInput("");
    } catch { showToast({ message: language === "zh-CN" ? "分栏名称保存失败。" : "Failed to rename lane.", tone: "error" }); }
  }

  async function createStock() {
    if (!addStockForm) {
      return;
    }

    const symbol = addStockForm.symbol.trim().toUpperCase();
    if (!symbol) {
      return;
    }

    const now = new Date().toISOString();
    const laneCards = appState.cards.filter((card) => card.laneId === addStockForm.laneId);
    const card: StockCard = {
      id: createId("card"),
      instrumentId: toAshareInstrumentId({ market: addStockForm.market, symbol }),
      laneId: addStockForm.laneId,
      market: addStockForm.market,
      symbol,
      name: `${addStockForm.market} ${symbol}`,
      plannedBuyPrice: null,
      plannedSellPrice: null,
      sortOrder: laneCards.length,
      createdAt: now,
      updatedAt: now
    };
    try {
      const [saved] = await storage.saveStockCards([card]);
      updateAppState((state) => ({ ...state, cards: [...state.cards, saved] }));
      setAddStockForm(null);
    } catch { showToast({ message: language === "zh-CN" ? "股票保存失败。" : "Failed to save stock.", tone: "error" }); }
  }

  function reorderLanes(activeLaneId: string, targetLaneId: string, placement: DropPlacement) {
    const previous = appState.lanes;
    const next = reorderLanesByDrop(previous, {
        activeLaneId,
        targetLaneId,
        placement,
        updatedAt: new Date().toISOString()
      });
    setAppState((state) => ({ ...state, lanes: next }));
    void storage.saveStockLanes(next).then((saved) => setAppState((state) => ({ ...state, lanes: saved }))).catch(() => {
      setAppState((state) => ({ ...state, lanes: previous }));
      showToast({ message: language === "zh-CN" ? "分栏排序保存失败，已恢复。" : "Lane order failed and was restored.", tone: "error" });
    });
  }

  function reorderCard(
    activeCardId: string,
    targetLaneId: string,
    targetCardId: string | undefined,
    placement: DropPlacement | undefined
  ) {
    const previous = appState.cards;
    const next = reorderCardsByDrop(previous, {
        activeCardId,
        targetLaneId,
        targetCardId,
        placement,
        updatedAt: new Date().toISOString()
      });
    const changed = next.filter((item) => { const old = previous.find((entry) => entry.id === item.id); return !old || old.laneId !== item.laneId || old.sortOrder !== item.sortOrder; });
    setAppState((state) => ({ ...state, cards: next }));
    void storage.saveStockCards(changed).then((saved) => {
      const byId = new Map(saved.map((item) => [item.id,item]));
      setAppState((state) => ({ ...state, cards: state.cards.map((item) => byId.get(item.id) ?? item) }));
    }).catch(() => { setAppState((state) => ({ ...state, cards: previous })); showToast({ message: language === "zh-CN" ? "股票排序保存失败，已恢复。" : "Stock order failed and was restored.", tone: "error" }); });
  }

  function closeQuickView() {
    if (expandedCardId) document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(expandedCardId)}"]`)?.focus({ preventScroll: true });
    setExpandedCardId(null);
  }

  async function loadLatestAiAnalysis(cardId: string): Promise<StockAnalysisReport | null> {
    try {
      const report = await aiAnalysisService.loadLatest(cardId, appState.settings);
      setLatestAnalysisReports((current) => {
        const next = new Map(current);
        if (report) {
          next.set(cardId, report);
        } else {
          next.delete(cardId);
        }
        return next;
      });
      return report;
    } catch (error) {
      console.error("failed to load latest AI analysis", error);
      return null;
    }
  }

  async function runAiAnalysis(cardId: string, analysisType: AiAnalysisType, analysisHorizon: AiAnalysisHorizon) {
    if (aiProviderStatus?.status !== "available") {
      setAnalysisRunStates((current) => upsertAnalysisRunState(current, cardId, {
        running: false,
        errorMessage: aiProviderStatus?.errorMessage ?? t("analysis.providerUnavailableDescription")
      }));
      return;
    }

    const latestReport = await loadLatestAiAnalysis(cardId);
    if (latestReport && shouldConfirmRepeatAnalysis(latestReport, analysisType, analysisHorizon)) {
      setAnalysisRepeatConfirm({
        cardId,
        analysisType,
        analysisHorizon,
        latestReport
      });
      return;
    }

    await executeAiAnalysis(cardId, analysisType, analysisHorizon, latestReport);
  }

  async function executeAiAnalysis(
    cardId: string,
    analysisType: AiAnalysisType,
    analysisHorizon: AiAnalysisHorizon,
    latestReport: StockAnalysisReport | null
  ) {
    const card = appState.cards.find((item) => item.id === cardId);
    if (!card) {
      return;
    }

    const quote = quotesRef.current.get(identityKey(card));
    setAnalysisRunStates((current) => upsertAnalysisRunState(current, cardId, { running: true, errorMessage: null }));
    try {
      const informationSnapshot = await companyInformationService.loadSnapshot(card, true);
      const report = await aiAnalysisService.runAnalysis({
        card,
        quote,
        quotes: quotesRef.current,
        settings: appState.settings,
        language,
        latestReport,
        analysisType,
        analysisHorizon,
        newsSnapshot: toAiNewsSnapshot(informationSnapshot)
      });

      if (report.status === "success") {
        setLatestAnalysisReports((current) => new Map(current).set(cardId, report));
        setAnalysisRunStates((current) => upsertAnalysisRunState(current, cardId, { running: false, errorMessage: null }));
      } else {
        setAnalysisRunStates((current) => upsertAnalysisRunState(current, cardId, {
          running: false,
          errorMessage: report.errorMessage ?? t("analysis.failed")
        }));
      }
    } catch (error) {
      setAnalysisRunStates((current) => upsertAnalysisRunState(current, cardId, {
        running: false,
        errorMessage: error instanceof Error ? error.message : t("analysis.failed")
      }));
    }
  }

  function confirmRepeatAiAnalysis() {
    if (!analysisRepeatConfirm) {
      return;
    }

    const pending = analysisRepeatConfirm;
    setAnalysisRepeatConfirm(null);
    void executeAiAnalysis(pending.cardId, pending.analysisType, pending.analysisHorizon, pending.latestReport);
  }

  async function openAiAnalysis(cardId: string) {
    const report = latestAnalysisReports.get(cardId);
    if (report) {
      setAnalysisReportDialog(report);
      return;
    }

    try {
      const loaded = await aiAnalysisService.loadLatest(cardId, appState.settings);
      if (loaded) {
        setLatestAnalysisReports((current) => new Map(current).set(cardId, loaded));
        setAnalysisReportDialog(loaded);
      }
    } catch (error) {
      console.error("failed to open AI analysis", error);
    }
  }

  async function openAiHistory(cardId: string) {
    try {
      const reports = await aiAnalysisService.loadHistory(cardId, appState.settings);
      if (reports[0]) {
        setLatestAnalysisReports((current) => new Map(current).set(cardId, reports[0]));
      }
      setAnalysisHistoryDialog({ cardId, reports });
    } catch (error) {
      console.error("failed to load AI analysis history", error);
    }
  }

  function compareAiHistoryReport(report: StockAnalysisReport) {
    const latestReport = latestAnalysisReports.get(report.stockCardId) ?? analysisHistoryDialog?.reports[0] ?? null;
    if (!latestReport || latestReport.id === report.id) {
      return;
    }

    setAnalysisHistoryDialog(null);
    setAnalysisCompareDialog({
      latestReport,
      comparisonReport: report
    });
  }

  function openCardContextMenu(event: React.MouseEvent, cardId: string) {
    event.preventDefault();
    event.stopPropagation();
    if (expandedCardId !== cardId) setExpandedCardId(null);
    const anchor = event.detail === 0 && event.clientX === 0 && event.clientY === 0
      ? event.currentTarget.getBoundingClientRect() : null;
    setContextMenu({
      cardId,
      x: Math.min(anchor?.left ?? event.clientX, window.innerWidth - 220),
      y: Math.max(8, Math.min(anchor?.bottom ?? event.clientY, window.innerHeight - 360))
    });
  }

  function openAlertSettings(field: AlertSettingsState["field"], card = selectedCard, proposedPrice?: number) {
    if (!card) return;
    setContextMenu(null);
    setAlertSettings({ cardId: card.id, field, proposedPrice });
  }

  async function openTradingWindow() {
    const card = selectedCard;
    if (!card) {
      return;
    }
    setContextMenu(null);
    try {
      await storage.openStockTradingWindow(card.id);
      await storage.emitStockTradingQuote(card.id, quotesRef.current.get(identityKey(card)));
    } catch (error) {
      console.error("failed to open stock trading window", error);
    }
  }

  function openDetails(card = selectedCard) {
    if (!card) return;
    setContextMenu(null);
    setStockPage({ kind: "details", cardId: card.id });
    setDetailChartInterval("5m");
    void loadDetailChart(card, "5m");
  }

  function openStockPage(kind: NonNullable<typeof stockPage>["kind"]) {
    if (!selectedCard) return;
    setContextMenu(null);
    setStockPage({ cardId: selectedCard.id, kind });
  }

  async function openInformationUrl(url: string) {
    try {
      const opened = await openValidatedExternalUrl(url);
      if (!opened) showToast({ message: t("detail.invalidExternalUrl"), tone: "warning" });
    } catch (error) {
      showToast({
        message: error instanceof Error ? error.message : typeof error === "string" ? error : t("detail.externalOpenFailed"),
        tone: "error"
      });
    }
  }

  function changeDetailChartInterval(interval: ChartInterval) {
    if (!detailCard) return;
    setDetailChartInterval(interval);
    void loadDetailChart(detailCard, interval);
  }

  async function saveTechnicalAlert(input: TechnicalAlertSave) {
    try {
      const saved = await technicalAlertSubscriptionService.switchRevision(input);
      setTechnicalAlertSubscriptions(current => {
        const next = [...current.filter(item => item.id !== saved.id), saved];
        technicalAlertSubscriptionsRef.current = next;
        return next;
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(reason.startsWith("duplicate_subscription:")
        ? (language === "zh-CN" ? "相同条件已经订阅。" : "This condition is already subscribed.")
        : reason.includes("calendar_unavailable") ? (language === "zh-CN" ? "当前交易日历未覆盖该周期。" : "The trading calendar does not cover this interval.")
        : reason.includes("no_completed_bars") ? (language === "zh-CN" ? "当前周期没有已完成的 K 线。" : "No completed bars for this interval.")
        : (language === "zh-CN" ? "技术提醒保存失败，请重试。" : "Could not save technical alert. Retry."));
    }
  }

  async function toggleTechnicalAlert(subscription: TechnicalAlertSubscription) {
    try {
      await storage.setTechnicalAlertEnabled(subscription.id, !subscription.enabled);
      setTechnicalAlertSubscriptions((current) => current.map((item) => item.id === subscription.id ? { ...item, enabled: !item.enabled, updatedAt: new Date().toISOString() } : item));
    } catch (error) {
      console.error("failed to toggle technical alert", error);
      showToast({ message: language === "zh-CN" ? "技术提醒状态保存失败。" : "Failed to save alert state.", tone: "error" });
    }
  }

  async function deleteTechnicalAlert(subscription: TechnicalAlertSubscription) {
    try {
      await storage.deleteTechnicalAlertSubscription(subscription.id);
      setTechnicalAlertSubscriptions((current) => current.filter((item) => item.id !== subscription.id));
    } catch (error) {
      console.error("failed to delete technical alert", error);
      showToast({ message: language === "zh-CN" ? "技术提醒删除失败。" : "Failed to delete alert.", tone: "error" });
    }
  }

  async function retryTechnicalAlert(subscription: TechnicalAlertSubscription) {
    try {
      const loaded = await technicalAlertScheduler.run({
        subscriptions: [subscription], cards: appState.cards, marketData: serviceRef.current,
        settings: appState.settings, language, force: true
      });
      technicalAlertSubscriptionsRef.current = loaded;
      setTechnicalAlertSubscriptions(loaded);
    } catch (error) {
      console.error("failed to retry technical alert", error);
      showToast({ message: language === "zh-CN" ? "补检失败，将按退避策略重试。" : "Catch-up failed and will retry with backoff.", tone: "warning" });
    }
  }

  function closeStockPage() {
    detailChartRequestRef.current += 1;
    detailChartInFlightRef.current = false;
    detailTechnicalAiRequestRef.current += 1;
    setStockPage(null);
    setDetailChartResult(null);
    setDetailChartLoading(false);
    setLatestTechnicalAiReport(null);
    setTechnicalAiHistory([]);
    setTechnicalAiHistoryOpen(false);
    setTechnicalAiRunning(false);
    setTechnicalAiError(null);
  }

  async function runTechnicalAiAnalysis() {
    if (!detailTechnicalAiRequest || aiProviderStatus?.status !== "available") {
      setTechnicalAiError(aiProviderStatus?.errorMessage ?? t("analysis.providerUnavailableDescription"));
      return;
    }
    if (appState.settings.technicalAiIncludeChartImage && !detailTechnicalAiRequest.chartImage) {
      setTechnicalAiError(technicalAiChartImageError ?? (language === "zh-CN" ? "图表图片正在准备，请稍后重试。" : "The chart image is still being prepared. Please try again shortly."));
      return;
    }
    const requestId = ++detailTechnicalAiRequestRef.current;
    setTechnicalAiRunning(true);
    setTechnicalAiError(null);
    try {
      const report = await technicalAiCopilotService.run(detailTechnicalAiRequest);
      if (detailTechnicalAiRequestRef.current !== requestId) return;
      if (report.status === "success") {
        setLatestTechnicalAiReport(report);
        setTechnicalAiHistory((current) => [report, ...current.filter((item) => item.id !== report.id)]);
      } else {
        setTechnicalAiError(report.errorMessage ?? t("analysis.failed"));
      }
    } catch (error) {
      if (detailTechnicalAiRequestRef.current === requestId) setTechnicalAiError(error instanceof Error ? error.message : t("analysis.failed"));
    } finally {
      if (detailTechnicalAiRequestRef.current === requestId) setTechnicalAiRunning(false);
    }
  }

  async function toggleTechnicalAiHistory() {
    if (!detailCard || !detailTechnicalAiRequest) return;
    const nextOpen = !technicalAiHistoryOpen;
    setTechnicalAiHistoryOpen(nextOpen);
    if (!nextOpen || technicalAiHistory.length) return;
    const requestId = detailTechnicalAiRequestRef.current;
    try {
      const reports = await technicalAiCopilotService.loadHistory(detailCard.id, detailTechnicalAiRequest.interval);
      if (detailTechnicalAiRequestRef.current === requestId) setTechnicalAiHistory(reports.filter((report) => report.status === "success"));
    } catch (error) {
      if (detailTechnicalAiRequestRef.current === requestId) setTechnicalAiError(error instanceof Error ? error.message : String(error));
    }
  }

  async function updatePlannedPrice(
    cardId: string,
    field: "plannedBuyPrice" | "plannedSellPrice",
    value: number | null,
    syncAlertState: boolean,
    quantity?: string | null
  ): Promise<boolean> {
    const card = appState.cards.find((item) => item.id === cardId);
    if (!card) return false;
    const plannedBuyPrice = field === "plannedBuyPrice" ? value : card.plannedBuyPrice;
    const plannedSellPrice = field === "plannedSellPrice" ? value : card.plannedSellPrice;
    const plannedBuyQuantity = plannedBuyPrice === null ? null : field === "plannedBuyPrice" && quantity !== undefined ? quantity : card.plannedBuyQuantity ?? null;
    const plannedSellQuantity = plannedSellPrice === null ? null : field === "plannedSellPrice" && quantity !== undefined ? quantity : card.plannedSellQuantity ?? null;
    try {
      const result = await storage.updateStockPlanPrices(card, plannedBuyPrice, plannedSellPrice, plannedBuyQuantity, plannedSellQuantity);
      const nextState = {
        ...appState,
        cards: appState.cards.map((item) =>
          item.id === cardId ? { ...item, plannedBuyPrice, plannedSellPrice, plannedBuyQuantity, plannedSellQuantity, rowVersion: result.rowVersion, updatedAt: new Date().toISOString() } : item
        )
      };
      setAppState(nextState);
      if (syncAlertState) recalculateAlertStateOnly(nextState.cards, nextState.settings);
      return true;
    } catch (error) {
      console.error("failed to update planned price", error);
      const reason = error instanceof Error ? error.message : String(error);
      const message = reason.includes("sell_quantity_exceeds_position")
        ? (language === "zh-CN" ? "卖出股数超过最新持仓，请调整数量后重试。" : "Quantity exceeds the latest holding. Adjust it and retry.")
        : reason.includes("row_version_conflict") ? (language === "zh-CN" ? "该股票计划已变化，请刷新后重试。" : "This plan changed. Refresh and retry.")
        : (language === "zh-CN" ? "计划保存失败，请重试。" : "Failed to save plan. Retry.");
      showToast({ message, tone: "error" });
      return false;
    }
  }

  function requestDeleteCard() {
    if (!selectedCard) {
      return;
    }

    setDeleteDialog({ kind: "card", cardId: selectedCard.id });
    setContextMenu(null);
  }

  async function toggleFloatingWindow() {
    if (!selectedCard) {
      return;
    }

    const isFixed = floatingWindows.some((window) => window.stockCardId === selectedCard.id && window.isPinned);
    try {
      const nextWindow = isFixed
        ? await storage.closeFloatingStockWindow(selectedCard.id)
        : await storage.openFloatingStockWindow(selectedCard.id);
      setFloatingWindows((current) => upsertFloatingWindow(current, nextWindow));
    } catch (error) {
      console.error("failed to toggle floating window", error);
    }
    setContextMenu(null);
  }

  async function confirmDelete() {
    if (!deleteDialog) {
      return;
    }

    if (deleteDialog.kind === "card") {
      await storage.deleteStockEntities([deleteDialog.cardId]);
      deleteCards([deleteDialog.cardId]);
    } else {
      const cardIds = appState.cards
        .filter((card) => card.laneId === deleteDialog.laneId)
        .map((card) => card.id);
      await storage.deleteStockEntities(cardIds, deleteDialog.laneId);
      updateAppState((state) => ({
        ...state,
        lanes: state.lanes.filter((lane) => lane.id !== deleteDialog.laneId),
        cards: state.cards.filter((card) => card.laneId !== deleteDialog.laneId)
      }));
      cleanupDeletedCards(cardIds);
    }

    setDeleteDialog(null);
  }

  function deleteCards(cardIds: string[]) {
    if (cardIds.length === 0) {
      return;
    }

    const deletedIds = new Set(cardIds);
    updateAppState((state) => ({
      ...state,
      cards: state.cards.filter((card) => !deletedIds.has(card.id))
    }));
    cleanupDeletedCards(cardIds);
  }

  function cleanupDeletedCards(cardIds: string[]) {
    if (cardIds.length === 0) {
      return;
    }

    const deletedIds = new Set(cardIds);
    setExpandedCardId((current) => (current && deletedIds.has(current) ? null : current));
    setLatestAnalysisReports((current) => {
      const next = new Map(current);
      cardIds.forEach((cardId) => next.delete(cardId));
      return next;
    });
    setAnalysisRunStates((current) => {
      const next = new Map(current);
      cardIds.forEach((cardId) => next.delete(cardId));
      return next;
    });
    setAnalysisReportDialog((current) => (current && deletedIds.has(current.stockCardId) ? null : current));
    setAnalysisHistoryDialog((current) => (current && deletedIds.has(current.cardId) ? null : current));
    setAnalysisPriceConfirm((current) => (current && deletedIds.has(current.cardId) ? null : current));
    setAnalysisRepeatConfirm((current) => (current && deletedIds.has(current.cardId) ? null : current));
    setAnalysisCompareDialog((current) =>
      current && (deletedIds.has(current.latestReport.stockCardId) || deletedIds.has(current.comparisonReport.stockCardId))
        ? null
        : current
    );
    if (stockPage && deletedIds.has(stockPage.cardId)) closeStockPage();
    setPositionSummaries((current) => {
      const next = new Map(current);
      cardIds.forEach((cardId) => next.delete(cardId));
      return next;
    });
    setTechnicalAlertSubscriptions((current) => current.filter((item) => !deletedIds.has(item.stockCardId)));
    setAlertStates((current) => {
      const next = current.filter((state) => !deletedIds.has(state.stockCardId));
      alertStatesRef.current = next;
      void storage.saveAlertStates(next).catch((error) => {
        console.error("failed to save alert states", error);
      });
      return next;
    });
    setFloatingWindows((current) => current.filter((window) => !deletedIds.has(window.stockCardId)));
  }

  function requestSetAnalysisPlannedPrice(field: AnalysisPriceConfirmState["field"], price: number) {
    const report = analysisReportDialog;
    if (!report) {
      return;
    }

    setAnalysisPriceConfirm({
      cardId: report.stockCardId,
      field,
      price
    });
  }

  async function confirmSetAnalysisPlannedPrice() {
    if (!analysisPriceConfirm) {
      return;
    }

    const card = appState.cards.find(item => item.id === analysisPriceConfirm.cardId);
    if (card) openAlertSettings(analysisPriceConfirm.field, card, analysisPriceConfirm.price);
    setAnalysisPriceConfirm(null);
  }

  async function refreshFromTitlebar() {
    try {
      await refreshQuotes();
    } catch {
      showToast({ message: language === "zh-CN" ? "行情刷新失败。" : "Quote refresh failed.", tone: "error" });
    }
  }

  const announceUpdate = useEffectEvent(() => {
    showToast({
      message: language === "zh-CN" ? "观研有新版本可用。" : "A Guanyan Desk update is available.",
      tone: "info",
      actionLabel: language === "zh-CN" ? "查看更新" : "View update",
      action: () => setSettingsOpen(true)
    });
  });

  useEffect(() => {
    if (loadStatus !== "ready") return;
    const timer = window.setTimeout(() => {
      void checkDesktopUpdateOnStartup().then(found => { if (found) announceUpdate(); });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [loadStatus]);

  function withSettings(page: ReactNode) {
    return <>
      <div className="main-page" hidden={settingsOpen}>{page}</div>
      {settingsOpen && <SettingsWindow researchRunning={Boolean(modelActivity?.running.length)} onBack={() => {
        if (isSettingsRoute()) window.history.replaceState(null, "", window.location.pathname + window.location.search);
        setSettingsOpen(false);
      }} />}
    </>;
  }

  const fixedCardIds = new Set(
    floatingWindows.filter((window) => window.isPinned).map((window) => window.stockCardId)
  );

  if (showGuide && loadStatus !== "error") {
    return withSettings(<main className="app-window launch-window" aria-label={t("app.mainAria")}>
      <OnboardingGuide language={language} onFinish={() => {
        storage.saveUiPreferences({ ...storage.loadUiPreferences(), onboardingVersion: ONBOARDING_VERSION });
        setShowGuide(false);
      }} />
    </main>);
  }

  if (showLanding && loadStatus !== "error") {
    const enter = (mode: "board" | "agent") => {
      setWorkspace(mode);
      markLaunchEntered();
      setShowLanding(false);
    };
    return withSettings(<main className="app-window launch-window" aria-label={t("app.mainAria")}>
      <TitleBar currentTime={currentTime} onOpenSettings={() => setSettingsOpen(true)} />
      <LaunchLanding language={language} onStartGuide={() => setShowGuide(true)} onEnter={enter} />
    </main>);
  }

  if (loadStatus === "loading") {
    return withSettings(
      <main className="app-window" aria-label={t("app.mainAria")}>
        <div className="app-loading">{t("app.loadingData")}</div>
      </main>
    );
  }

  if (loadStatus === "error") {
    return withSettings(
      <main className="app-window" aria-label={t("app.mainAria")}>
        <div className="app-loading error">{t("app.loadFailed", { error: loadError })}</div>
      </main>
    );
  }

  return withSettings(
    <FinancialVisibilityContext.Provider value={uiPreferences.showTotalProfit === true}>
    <main className={`app-window ${zen.active ? "zen-window" : ""} ${!taskManager && !stockPageOpen && !calendarOpen && (workspace === "board" || workspace === "split") ? "watchboard-window" : ""} ${stockPageOpen ? "stock-page-open" : ""} ${taskManager ? "task-manager-open" : ""} ${workspace==="agent"?"agent-full":workspace==="market"?"market-full":""} ${uiPreferences.compactCardMode ? "compact-cards" : ""}`} aria-label={t("app.mainAria")}>
      {!zen.active && <TitleBar
        workspace={workspace}
        onWorkspace={mode => { setTaskManager(null); if (stockPageOpen) closeStockPage(); setShowCalendar(false); if (mode === "market") setMarketOpened(true); setWorkspace(mode); }}
        currentTime={currentTime}
        onOpenSettings={() => setSettingsOpen(true)}
      />}
      {!zen.active && !taskManager && !stockPageOpen && (workspace==="board" || workspace==="split")&&<Toolbar
        onEnterZen={zen.available && !calendarOpen ? () => {
          const scrollHosts = document.querySelectorAll<HTMLElement>(".board-wrap > .board, .board-wrap .lane-body");
          zenScroll.current = Array.from(scrollHosts, getOverlayScrollElement)
            .filter(element => element !== null)
            .map(element => ({ element, left: element.scrollLeft, top: element.scrollTop }));
          setExpandedCardId(null);
          setContextMenu(null);
          setAddStockForm(null);
          setShowLanePopover(false);
          changeZenMode(true);
        } : undefined}
        zenPending={zen.pending}
        cardCount={appState.cards.length}
        profitTotals={portfolioProfit(appState.cards, positionSummaries, quotes)}
        onToggleProfit={() => storage.saveUiPreferences({ ...storage.loadUiPreferences(), showTotalProfit: uiPreferences.showTotalProfit !== true })}
        calendarOpen={calendarOpen}
        onToggleCalendar={() => setShowCalendar(open => !open)}
        onRefresh={() => {
          if (calendarOpen) setCalendarRefresh(previous => previous + 1);
          void refreshFromTitlebar();
        }}
        query={query}
        onQueryChange={setQuery}
        onCreateLane={() => { setShowCalendar(false); setShowLanePopover(true); }}
        onAddStock={() => {
          setShowCalendar(false);
          const firstLane = appState.lanes[0];
          if (!firstLane) {
            setShowLanePopover(true);
            return;
          }
          setAddStockForm({ laneId: firstLane.id, market: "SZ", symbol: "" });
        }}
      />}
      {!taskManager && detailCard && <StockDetailsPage key={detailCard.id} card={detailCard} quote={detailQuote}
        refreshing={detailChartLoading} financialAiAvailable={aiProviderStatus?.status === "available"} onBack={closeStockPage} onRefresh={() => {
          void refreshFromTitlebar();
          void loadDetailChart(detailCard, detailChartInterval, true);
        }}>
        <StockAnalysisPanel
          card={detailCard}
          interval={detailChartInterval}
          chartResult={detailChartResult}
          chartLoading={detailChartLoading}
          technicalAnalysis={detailTechnicalAnalysis}
          technicalInterpretation={detailTechnicalInterpretation}
          technicalAiRequest={detailTechnicalAiRequest}
          technicalAiReport={latestTechnicalAiReport}
          technicalAiHistory={technicalAiHistory}
          technicalAiRunning={technicalAiRunning}
          technicalAiError={technicalAiError}
          technicalAiHistoryOpen={technicalAiHistoryOpen}
          aiProviderAvailable={aiProviderStatus?.status === "available"}
          onSetAlerts={() => setAlertSettings({
            cardId: detailCard.id, field: "plannedBuyPrice",
            interval: isLongChartInterval(detailChartInterval) ? "1d" : detailChartInterval
          })}
          onRunTechnicalAi={() => void runTechnicalAiAnalysis()}
          onToggleTechnicalAiHistory={() => void toggleTechnicalAiHistory()}
          onIntervalChange={changeDetailChartInterval}
        />
      </StockDetailsPage>}
      {!taskManager && stockPage?.kind === "information" && stockPageCard && <CompanyInformationPage
        key={stockPageCard.id}
        card={stockPageCard}
        quote={stockPageQuote}
        provider={informationProvider}
        onProviderChange={provider => storage.saveUiPreferences({ ...storage.loadUiPreferences(), companyInformationProvider: provider })}
        autoRefresh={autoRefreshActive}
        refreshIntervalMs={appState.settings.refreshIntervalMs}
        active={!settingsOpen}
        onBack={closeStockPage}
        onOpenUrl={url => { void openInformationUrl(url); }}
      />}
      {!taskManager && stockPage?.kind === "community" && stockPageCard && <XueqiuCommunityPage
        key={stockPageCard.id}
        card={stockPageCard}
        quote={stockPageQuote}
        autoRefresh={autoRefreshActive}
        refreshIntervalMs={appState.settings.refreshIntervalMs}
        active={!settingsOpen}
        onBack={closeStockPage}
        onOpenReview={() => setStockPage({ cardId: stockPageCard.id, kind: "review" })}
      />}
      {!taskManager && stockPage?.kind === "review" && stockPageCard && <StockPage key={stockPageCard.id} card={stockPageCard} quote={stockPageQuote}
        title={t("detail.review")} className="stock-review-page" onBack={closeStockPage}>
        <div className="stock-page-scroll">
          <div className="stock-page-content">
            <StockReviewTimeline stockCardId={stockPageCard.id} language={language} />
          </div>
        </div>
      </StockPage>}
      {!taskManager && !stockPageOpen && calendarOpen && <ProfitCalendar cards={appState.cards} quotes={quotes} tradeCardIds={tradeCardIds}
        loadTrades={loadCalendarTrades} settings={appState.settings} refreshRevision={calendarRefresh}
        onBack={() => setShowCalendar(false)} />}
      <div className={`research-frame ${zen.active || workspace === "market" ? "board" : workspace}`} style={{"--research-width":`${researchWidth}%`, display: taskManager || workspace === "market" || calendarOpen || stockPageOpen ? "none" : undefined} as React.CSSProperties}>
      <section className="board-wrap">
        <AddLanePopover
          open={showLanePopover}
          name={laneName}
          onNameChange={setLaneName}
          onCancel={() => setShowLanePopover(false)}
          onSubmit={createLane}
        />
        <AddStockPopover
          open={Boolean(addStockForm)}
          market={addStockForm?.market ?? "SZ"}
          symbol={addStockForm?.symbol ?? ""}
          laneName={addStockLane?.name ?? ""}
          anchor={addStockForm?.anchor}
          onMarketChange={(market) =>
            setAddStockForm((form) =>
              form
                ? {
                    ...form,
                    market,
                    symbol: market === "FUTURES" ? "AU0" : form.market === "FUTURES" ? "" : form.symbol
                  }
                : form
            )
          }
          onSymbolChange={(symbol) => setAddStockForm((form) => (form ? { ...form, symbol } : form))}
          onCancel={() => setAddStockForm(null)}
          onSubmit={createStock}
        />
        <CardIntradayContext.Provider value={{ cache: intradayCache, enabled: !taskManager && !stockPageOpen && !calendarOpen && (workspace === "board" || workspace === "split"), autoRefresh: autoRefreshActive }}>
        <CardAlertsContext.Provider value={technicalAlertSubscriptions}><ResearchCardContext.Provider value={{changes:researchChanges,open:openChange}}><Board
          readOnly={zen.active}
          lanes={appState.lanes}
          cards={appState.cards}
          quotes={quotes}
          positionSummaries={positionSummaries}
          selectedCardId={contextMenu?.cardId}
          fixedCardIds={fixedCardIds}
          expandedCardId={expandedCardId}
          nearPriceThreshold={appState.settings.nearPriceThreshold}
          query={query}
          onAddStock={(laneId, event) =>
            setAddStockForm({
              laneId,
              market: "SZ",
              symbol: "",
              anchor: event ? { x: event.clientX, y: event.clientY } : undefined
            })
          }
          onRenameLane={renameLane}
          onDeleteLane={requestDeleteLane}
          onCardClick={setExpandedCardId}
          onCardContextMenu={openCardContextMenu}
          onReorderLanes={reorderLanes}
          onReorderCard={reorderCard}
        />
        {quickCard && <StockQuickView key={quickCard.id} card={quickCard} quote={quotes.get(identityKey(quickCard))}
          storage={storage} nearPriceThreshold={appState.settings.nearPriceThreshold} onClose={closeQuickView}
          onMore={event => openCardContextMenu(event, quickCard.id)} onDetails={() => openDetails(quickCard)} />}
        </ResearchCardContext.Provider></CardAlertsContext.Provider></CardIntradayContext.Provider>
        {contextMenu && selectedCard ? (
          <ContextMenu
            state={contextMenu}
            card={selectedCard}
            fixedToScreen={floatingWindows.some((window) => window.stockCardId === selectedCard.id && window.isPinned)}
            onSetAlerts={() => openAlertSettings("plannedBuyPrice")}
            onOpenTrading={() => void openTradingWindow()}
            onToggleFloatingWindow={() => void toggleFloatingWindow()}
            onResearch={["SH","SZ","BJ"].includes(selectedCard.market)?()=>openResearch(selectedCard):undefined}
            onDetails={() => openDetails()}
            onStockPage={openStockPage}
            onDelete={requestDeleteCard}
          />
        ) : null}
      </section>
      {!zen.active && workspace==="split"&&<div className="research-divider" role="separator" aria-orientation="vertical" aria-label={language==="zh-CN"?"调整研究面板宽度":"Resize research panel"} tabIndex={0}
        aria-valuemin={30} aria-valuemax={70} aria-valuenow={researchWidth}
        onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight")setResearchWidth(v=>Math.min(70,Math.max(30,v+(e.key==="ArrowLeft"?2:-2))));}}
        onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))setResearchWidth(Math.min(70,Math.max(30,(1-e.clientX/window.innerWidth)*100)));}}/>}
      <ResearchWorkspace onManageTasks={context => {
        taskManagerOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setTaskManager(context ?? {});
      }} cards={appState.cards} lanes={appState.lanes} quotes={quotes} language={language} mode={workspace === "market" ? "board" : workspace} onMode={setWorkspace} target={researchTarget}/>
      </div>
      {marketOpened && <div className="market-workspace" hidden={!!taskManager || workspace !== "market" || stockPageOpen}><MarketCenterWindow embedded /></div>}
      {taskManager && <TaskManager model={effectiveModels?.agent} lanes={appState.lanes} cards={appState.cards.map(card => ({ ...card, name: quotes.get(identityKey(card))?.name || card.name }))} language={language} context={taskManager} notificationsEnabled={appState.settings.notificationsEnabled && appState.settings.notifyTaskCompletedEnabled}
        onEnableNotifications={async () => {
          if (!(await notificationService.requestPermission())) return false;
          const current = await storage.loadAppSettings();
          const settings = await storage.saveAppSettings({ ...current, notificationsEnabled: true, notifyTaskCompletedEnabled: true });
          setAppState(current => ({ ...current, settings }));
          return true;
        }} onBack={() => {
          setTaskManager(null);
          const origin = taskManagerOrigin.current;
          requestAnimationFrame(() => origin?.focus({ preventScroll: true }));
        }}
        onOpenResearch={task => { const [, market, symbol] = task.instrument.split(":"); setResearchTarget(previous => ({ market, symbol, instrument: task.instrument, task: task.id, sequence: (previous?.sequence ?? 0) + 1 })); setWorkspace("agent"); setTaskManager(null); }} />}
      <StatusBar
        onExitZen={zen.active ? () => changeZenMode(false) : undefined}
        zenPending={zen.pending}
        workspace={taskManager ? "agent" : workspace}
        effectiveModels={effectiveModels}
        modelActivity={modelActivity}
        requestedQuoteProviderId={appState.settings.quoteProviderId}
        effectiveQuoteProviderId={lastRefresh.effectiveQuoteProviderId}
        autoRefreshMode={autoRefreshMode}
        autoRefresh={autoRefreshActive}
        refreshIntervalMs={appState.settings.refreshIntervalMs}
        lastUpdatedAt={lastRefresh.finishedAt}
        succeeded={lastRefresh.succeeded}
        failed={lastRefresh.failed}
        requested={lastRefresh.requested}
      />
      {alertSettings && alertSettingsCard && <AlertSettingsDialog
        key={`${alertSettings.cardId}:${alertSettings.field}:${alertSettings.proposedPrice ?? ""}`}
        card={alertSettingsCard} language={language} initialField={alertSettings.field} proposedPrice={alertSettings.proposedPrice} initialInterval={alertSettings.interval}
        subscriptions={technicalAlertSubscriptions.filter(item => item.stockCardId === alertSettingsCard.id)}
        loadChart={interval => serviceRef.current.loadChart(alertSettingsCard, { kind: "kline", interval, limit: DETAIL_ANALYSIS_HISTORY_LIMIT })}
        loadPosition={async () => {
          const [position] = await storage.loadStockPositionSummaries([alertSettingsCard.id]);
          if (!position) throw new Error("Position unavailable");
          setPositionSummaries(current => new Map(current).set(alertSettingsCard.id, position));
          return position.positionQuantity;
        }}
        onSavePrice={(field, price, quantity) => updatePlannedPrice(alertSettingsCard.id, field, price, true, quantity)}
        onSaveTechnical={saveTechnicalAlert} onToggleTechnical={toggleTechnicalAlert} onDeleteTechnical={deleteTechnicalAlert} onRetryTechnical={retryTechnicalAlert}
        onClose={() => setAlertSettings(null)}
      />}
      <TextInputDialog
        open={Boolean(renameLaneDialog)}
        title={t("dialog.renameLaneTitle")}
        label={t("dialog.laneName")}
        value={renameLaneInput}
        placeholder={renameLaneTarget?.name}
        submitText={t("dialog.save")}
        onValueChange={setRenameLaneInput}
        onCancel={() => setRenameLaneDialog(null)}
        onSubmit={saveLaneRename}
      />
      <ConfirmDialog
        open={Boolean(deleteDialog)}
        title={deleteDialog?.kind === "lane" ? t("dialog.deleteLaneTitle") : t("dialog.deleteCardTitle")}
        message={
          deleteDialog?.kind === "lane"
            ? t(deleteContainsTrades ? "dialog.deleteLaneWithTradesMessage" : "dialog.deleteLaneMessage", {
                lane: deleteLaneTarget?.name ?? "",
                count: deleteLaneCardCount
              })
            : t(deleteContainsTrades ? "dialog.deleteCardWithTradesMessage" : "dialog.deleteCardMessage", {
                name: deleteCardTarget?.name ?? "",
                symbol: deleteCardTarget ? `${deleteCardTarget.market} ${deleteCardTarget.symbol}` : ""
              })
        }
        confirmText={t("dialog.delete")}
        onCancel={() => setDeleteDialog(null)}
        onConfirm={() => void confirmDelete()}
      />
      <AiAnalysisReportDialog
        report={analysisReportDialog}
        onClose={() => setAnalysisReportDialog(null)}
        onSetPlannedPrice={requestSetAnalysisPlannedPrice}
      />
      <AiAnalysisHistoryDialog
        open={Boolean(analysisHistoryDialog)}
        reports={analysisHistoryDialog?.reports ?? []}
        latestReport={
          analysisHistoryDialog
            ? latestAnalysisReports.get(analysisHistoryDialog.cardId) ?? analysisHistoryDialog.reports[0] ?? null
            : null
        }
        onClose={() => setAnalysisHistoryDialog(null)}
        onOpenReport={(report) => {
          setAnalysisHistoryDialog(null);
          setAnalysisReportDialog(report);
        }}
        onCompareReport={compareAiHistoryReport}
      />
      <AiAnalysisCompareDialog
        latestReport={analysisCompareDialog?.latestReport ?? null}
        comparisonReport={analysisCompareDialog?.comparisonReport ?? null}
        onClose={() => setAnalysisCompareDialog(null)}
      />
      <ConfirmDialog
        open={Boolean(analysisPriceConfirm)}
        title={
          analysisPriceConfirm?.field === "plannedSellPrice"
            ? t("analysis.confirmSetSellTitle")
            : t("analysis.confirmSetBuyTitle")
        }
        message={t("analysis.confirmSetPriceMessage", {
          current: formatAnalysisPrice(analysisPriceConfirmCard?.[analysisPriceConfirm?.field ?? "plannedBuyPrice"] ?? null),
          next: formatAnalysisPrice(analysisPriceConfirm?.price ?? null)
        })}
        confirmText={t("analysis.confirmSetPrice")}
        destructive={false}
        onCancel={() => setAnalysisPriceConfirm(null)}
        onConfirm={confirmSetAnalysisPlannedPrice}
      />
      <ConfirmDialog
        open={Boolean(analysisRepeatConfirm)}
        title={t("analysis.repeatConfirmTitle")}
        message={t("analysis.repeatConfirmMessage", {
          name: analysisRepeatConfirmCard?.name ?? "",
          analysisType: analysisTypeText(analysisRepeatConfirm?.analysisType ?? "quick", t),
          analysisHorizon: analysisHorizonText(analysisRepeatConfirm?.analysisHorizon ?? "short", t),
          time: formatAnalysisDateTime(analysisRepeatConfirm?.latestReport.analysisCompletedAt ?? null, language)
        })}
        confirmText={t("analysis.repeatConfirm")}
        destructive={false}
        onCancel={() => setAnalysisRepeatConfirm(null)}
        onConfirm={confirmRepeatAiAnalysis}
      />
      <ToastViewport />
    </main>
    </FinancialVisibilityContext.Provider>
  );
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createRefreshStateFromQuotes(providerId: MarketProviderId, quotes: NormalizedQuote[]): QuoteRefreshResult {
  return {
    requestedQuoteProviderId: providerId,
    effectiveQuoteProviderId: providerId,
    requested: quotes.length,
    succeeded: quotes.filter((quote) => quote.status === "ok").length,
    failed: quotes.filter((quote) => quote.status !== "ok").length,
    quotes,
    errors: [],
    startedAt: "",
    finishedAt: latestQuoteUpdatedAt(quotes)
  };
}

function latestQuoteUpdatedAt(quotes: NormalizedQuote[]): string {
  return quotes.reduce((latest, quote) => (quote.updatedAt > latest ? quote.updatedAt : latest), "");
}

function upsertFloatingWindow(windows: FloatingStockWindow[], nextWindow: FloatingStockWindow): FloatingStockWindow[] {
  const exists = windows.some((window) => window.stockCardId === nextWindow.stockCardId);
  return exists
    ? windows.map((window) => (window.stockCardId === nextWindow.stockCardId ? nextWindow : window))
    : [...windows, nextWindow];
}

function upsertAnalysisRunState(
  states: Map<string, AnalysisRunState>,
  cardId: string,
  nextState: AnalysisRunState
): Map<string, AnalysisRunState> {
  return new Map(states).set(cardId, nextState);
}

function formatAnalysisPrice(price: number | null): string {
  return formatPrice(price);
}

function analysisTypeText(analysisType: AiAnalysisType, t: (key: any) => string): string {
  return analysisType === "deep" ? t("analysis.typeDeep") : t("analysis.typeQuick");
}

function analysisHorizonText(analysisHorizon: AiAnalysisHorizon, t: (key: any) => string): string {
  if (analysisHorizon === "medium") {
    return t("analysis.horizonMedium");
  }
  if (analysisHorizon === "long") {
    return t("analysis.horizonLong");
  }
  return t("analysis.horizonShort");
}

function formatAnalysisDateTime(iso: string | null, language: string): string {
  return iso ? new Date(iso).toLocaleString(language) : "--";
}

let floatingSnapshotRevision = 0;

async function publishFloatingSnapshots(
  snapshots: FloatingStockSnapshot[], cache: CardIntradayCache, isCurrent: () => boolean = () => true
): Promise<void> {
  const revision = ++floatingSnapshotRevision;
  const current = () => revision === floatingSnapshotRevision && isCurrent();
  // Share the board's cache and in-flight requests; the overlay never fetches independently.
  const restored = await Promise.all(snapshots.map(async snapshot => ({
    ...snapshot, intraday: await cache.restore(snapshot.card) ?? undefined
  })));
  if (!current()) return;
  await storage.emitFloatingStockSnapshots(restored);
  const refreshed = await Promise.all(snapshots.map(async snapshot => ({
    ...snapshot, intraday: await cache.get(snapshot.card, snapshot.quote?.updatedAt)
  })));
  if (current()) await storage.emitFloatingStockSnapshots(refreshed);
}

function createFloatingSnapshots(input: {
  cards: StockCard[];
  floatingWindows: FloatingStockWindow[];
  quotes: Map<string, NormalizedQuote>;
  nearPriceThreshold: number;
  language: string;
}): FloatingStockSnapshot[] {
  const snapshots: FloatingStockSnapshot[] = [];

  input.floatingWindows
    .filter((window) => window.isPinned)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .forEach((window) => {
      const card = input.cards.find((item) => item.id === window.stockCardId);
      if (!card) {
        return;
      }
      const quote = input.quotes.get(identityKey(card));
      snapshots.push({
        stockCardId: card.id,
        card,
        quote,
        status: computeStockCardStatus(card, quote, input.nearPriceThreshold),
        nearPriceThreshold: input.nearPriceThreshold,
        language: input.language
      });
    });

  return snapshots;
}

function canUseTauriEvents(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}
