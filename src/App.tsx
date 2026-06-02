import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Board } from "./components/Board";
import { ContextMenu } from "./components/ContextMenu";
import {
  AddLanePopover,
  AddStockPopover,
  MoveLaneDialog,
  PriceDialog,
  QuoteDetailsDialog,
  TextInputDialog
} from "./components/Popover";
import { StatusBar } from "./components/StatusBar";
import { TitleBar } from "./components/TitleBar";
import { Toolbar } from "./components/Toolbar";
import type {
  AppState,
  AlertState,
  ContextMenuState,
  MarketProviderId,
  MarketType,
  NormalizedQuote,
  QuoteRefreshResult,
  StockCard
} from "./types/domain";
import type { DropPlacement } from "./services/board/reorder";
import { reorderCardsByDrop, reorderLanesByDrop } from "./services/board/reorder";
import { createDefaultAppState } from "./data/defaultState";
import { identityKey, MarketDataService } from "./services/market/MarketDataService";
import { ProviderRegistry } from "./services/market/ProviderRegistry";
import { AlertService, type AlertNotificationCandidate } from "./services/alerts/AlertService";
import { NotificationService } from "./services/notifications/NotificationService";
import { StorageService } from "./services/storage/StorageService";

type AddStockForm = {
  laneId: string;
  market: MarketType;
  symbol: string;
};

type PriceDialogState = {
  cardId: string;
  field: "plannedBuyPrice" | "plannedSellPrice";
};

type RenameLaneDialogState = {
  laneId: string;
};

type MoveLaneDialogState = {
  cardId: string;
  targetLaneId: string;
};

const storage = new StorageService();
const alertService = new AlertService();
const notificationService = new NotificationService();

export default function App() {
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [appState, setAppState] = useState<AppState>(() => createDefaultAppState());
  const [quotes, setQuotes] = useState<Map<string, NormalizedQuote>>(() => new Map());
  const [alertStates, setAlertStates] = useState<AlertState[]>([]);
  const [query, setQuery] = useState(() => storage.loadUiPreferences().lastSearchKeyword ?? "");
  const [laneName, setLaneName] = useState("");
  const [showLanePopover, setShowLanePopover] = useState(false);
  const [addStockForm, setAddStockForm] = useState<AddStockForm | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [priceDialog, setPriceDialog] = useState<PriceDialogState | null>(null);
  const [priceInput, setPriceInput] = useState("");
  const [renameLaneDialog, setRenameLaneDialog] = useState<RenameLaneDialogState | null>(null);
  const [renameLaneInput, setRenameLaneInput] = useState("");
  const [moveLaneDialog, setMoveLaneDialog] = useState<MoveLaneDialogState | null>(null);
  const [detailsCardId, setDetailsCardId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(() => new Date().toLocaleTimeString("zh-CN", { hour12: false }));
  const [lastRefresh, setLastRefresh] = useState<QuoteRefreshResult>(() => ({
    providerId: appState.settings.activeProviderId,
    effectiveProviderId: appState.settings.activeProviderId,
    requested: 0,
    succeeded: 0,
    failed: 0,
    quotes: [],
    errors: [],
    startedAt: new Date().toISOString(),
    finishedAt: ""
  }));
  const serviceRef = useRef(new MarketDataService(new ProviderRegistry(), appState.settings));
  const quotesRef = useRef(new Map<string, NormalizedQuote>());
  const alertStatesRef = useRef<AlertState[]>([]);

  useEffect(() => {
    serviceRef.current.setSettings(appState.settings);
  }, [appState.settings]);

  useEffect(() => {
    let cancelled = false;

    async function loadPersistedState() {
      try {
        const [loadedState, cachedQuotes, loadedAlertStates] = await Promise.all([
          storage.loadBusinessState(),
          storage.loadQuoteCache(),
          storage.loadAlertStates()
        ]);
        if (cancelled) {
          return;
        }

        setAppState(loadedState);
        serviceRef.current.setSettings(loadedState.settings);
        serviceRef.current.primeCache(cachedQuotes);
        const cachedQuoteMap = new Map(cachedQuotes.map((quote) => [identityKey(quote), quote]));
        const cachedRefresh = createRefreshStateFromQuotes(loadedState.settings.activeProviderId, cachedQuotes);
        quotesRef.current = cachedQuoteMap;
        alertStatesRef.current = loadedAlertStates;
        setQuotes(cachedQuoteMap);
        setAlertStates(loadedAlertStates);
        setLastRefresh(cachedRefresh);
        void storage.updateTraySummary(
          alertService.evaluate({
            cards: loadedState.cards,
            quotes: cachedQuoteMap,
            settings: loadedState.settings,
            alertStates: loadedAlertStates,
            refreshResult: cachedRefresh
          }).summary
        );
        setLoadStatus("ready");
      } catch (error) {
        if (cancelled) {
          return;
        }

        setLoadError(error instanceof Error ? error.message : "加载持久化数据失败");
        setLoadStatus("error");
      }
    }

    void loadPersistedState();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (loadStatus !== "ready") {
      return;
    }

    void storage.saveBusinessState(appState).catch((error) => {
      console.error("failed to save business state", error);
    });
  }, [appState, loadStatus]);

  useEffect(() => {
    storage.saveUiPreferences({
      ...storage.loadUiPreferences(),
      lastSearchKeyword: query
    });
  }, [query]);

  const evaluateAlerts = useCallback(
    async (result: QuoteRefreshResult, quoteMap: Map<string, NormalizedQuote>) => {
      const evaluation = alertService.evaluate({
        cards: appState.cards,
        quotes: quoteMap,
        settings: appState.settings,
        alertStates: alertStatesRef.current,
        refreshResult: result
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
      void storage.updateTraySummary(evaluation.summary).catch((error) => {
        console.error("failed to update tray summary", error);
      });
    },
    [appState.cards, appState.settings]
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
    setLastRefresh(result);
    void storage.saveQuoteCache(result.quotes).catch((error) => {
      console.error("failed to save quote cache", error);
    });

    await evaluateAlerts(result, nextQuotes);
  }, [appState.cards, evaluateAlerts]);

  useEffect(() => {
    if (loadStatus !== "ready") {
      return;
    }

    void refreshQuotes();
  }, [loadStatus, refreshQuotes, appState.settings.activeProviderId]);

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
    if (loadStatus !== "ready" || !canUseTauriEvents()) {
      return;
    }

    let unlisten: (() => void) | undefined;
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
        unlisten = handler;
      })
      .catch((error) => {
        console.error("failed to listen settings event", error);
      });

    return () => {
      unlisten?.();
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
      refreshResult: lastRefresh
    }).summary;
    void storage.updateTraySummary(summary).catch((error) => {
      console.error("failed to update tray summary", error);
    });
  }, [appState.cards, appState.settings, lastRefresh, loadStatus]);

  useEffect(() => {
    if (loadStatus !== "ready" || !appState.settings.autoRefreshEnabled) {
      return;
    }

    const timer = window.setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [appState.settings.autoRefreshEnabled, loadStatus]);

  useEffect(() => {
    if (loadStatus !== "ready" || !appState.settings.autoRefreshEnabled) {
      return;
    }

    const timer = window.setInterval(() => {
      void refreshQuotes();
    }, appState.settings.refreshIntervalMs);

    return () => window.clearInterval(timer);
  }, [appState.settings.autoRefreshEnabled, appState.settings.refreshIntervalMs, loadStatus, refreshQuotes]);

  useEffect(() => {
    function closeFloatingUi() {
      setContextMenu(null);
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setContextMenu(null);
        setAddStockForm(null);
        setShowLanePopover(false);
        setPriceDialog(null);
        setRenameLaneDialog(null);
        setMoveLaneDialog(null);
        setDetailsCardId(null);
      }
    }

    document.addEventListener("click", closeFloatingUi);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("click", closeFloatingUi);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const providers = useMemo(() => serviceRef.current.listProviders(), []);
  const selectedCard = contextMenu ? appState.cards.find((card) => card.id === contextMenu.cardId) : undefined;
  const priceDialogCard = priceDialog ? appState.cards.find((card) => card.id === priceDialog.cardId) : undefined;
  const renameLaneTarget = renameLaneDialog
    ? appState.lanes.find((lane) => lane.id === renameLaneDialog.laneId)
    : undefined;
  const moveLaneCard = moveLaneDialog ? appState.cards.find((card) => card.id === moveLaneDialog.cardId) : undefined;
  const detailsCard = detailsCardId ? appState.cards.find((card) => card.id === detailsCardId) : undefined;
  const addStockLane = addStockForm ? appState.lanes.find((lane) => lane.id === addStockForm.laneId) : undefined;

  function updateAppState(updater: (state: AppState) => AppState) {
    setAppState((current) => updater(current));
  }

  function createLane() {
    const name = laneName.trim();
    if (!name) {
      return;
    }

    const now = new Date().toISOString();
    updateAppState((state) => ({
      ...state,
      lanes: [
        ...state.lanes,
        {
          id: createId("lane"),
          name,
          sortOrder: state.lanes.length,
          createdAt: now,
          updatedAt: now
        }
      ]
    }));
    setLaneName("");
    setShowLanePopover(false);
  }

  function renameLane(laneId: string) {
    const lane = appState.lanes.find((item) => item.id === laneId);
    if (!lane) {
      return;
    }

    setRenameLaneDialog({ laneId });
    setRenameLaneInput(lane.name);
  }

  function saveLaneRename() {
    if (!renameLaneDialog) {
      return;
    }

    const nextName = renameLaneInput.trim();
    if (!nextName) {
      return;
    }

    updateAppState((state) => ({
      ...state,
      lanes: state.lanes.map((item) =>
        item.id === renameLaneDialog.laneId ? { ...item, name: nextName, updatedAt: new Date().toISOString() } : item
      )
    }));
    setRenameLaneDialog(null);
    setRenameLaneInput("");
  }

  function createStock() {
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
      laneId: addStockForm.laneId,
      market: addStockForm.market,
      symbol,
      name: `${addStockForm.market} ${symbol}`,
      plannedBuyPrice: null,
      plannedSellPrice: null,
      pinned: false,
      sortOrder: laneCards.length,
      createdAt: now,
      updatedAt: now
    };

    updateAppState((state) => ({
      ...state,
      cards: [...state.cards, card]
    }));
    setAddStockForm(null);
  }

  function changeProvider(providerId: MarketProviderId) {
    updateAppState((state) => ({
      ...state,
      settings: {
        ...state.settings,
        activeProviderId: providerId
      }
    }));
  }

  function changeRefreshInterval(refreshIntervalMs: number) {
    updateAppState((state) => ({
      ...state,
      settings: {
        ...state.settings,
        refreshIntervalMs
      }
    }));
  }

  function toggleAutoRefresh() {
    updateAppState((state) => ({
      ...state,
      settings: {
        ...state.settings,
        autoRefreshEnabled: !state.settings.autoRefreshEnabled
      }
    }));
  }

  function openSettingsWindow() {
    void storage.openSettingsWindow().catch((error) => {
      console.error("failed to open settings window", error);
    });
  }

  function reorderLanes(activeLaneId: string, targetLaneId: string, placement: DropPlacement) {
    updateAppState((state) => ({
      ...state,
      lanes: reorderLanesByDrop(state.lanes, {
        activeLaneId,
        targetLaneId,
        placement,
        updatedAt: new Date().toISOString()
      })
    }));
  }

  function reorderCard(
    activeCardId: string,
    targetLaneId: string,
    targetCardId: string | undefined,
    placement: DropPlacement | undefined
  ) {
    updateAppState((state) => ({
      ...state,
      cards: reorderCardsByDrop(state.cards, {
        activeCardId,
        targetLaneId,
        targetCardId,
        placement,
        updatedAt: new Date().toISOString()
      })
    }));
  }

  function openCardContextMenu(event: React.MouseEvent, cardId: string) {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      cardId,
      x: Math.min(event.clientX, window.innerWidth - 220),
      y: Math.min(event.clientY, window.innerHeight - 240)
    });
  }

  function openPriceDialog(field: PriceDialogState["field"]) {
    if (!selectedCard) {
      return;
    }

    setPriceDialog({ cardId: selectedCard.id, field });
    setPriceInput(String(selectedCard[field] ?? ""));
    setContextMenu(null);
  }

  function savePlannedPrice() {
    if (!priceDialog) {
      return;
    }

    const normalized = priceInput.trim();
    const nextValue = normalized === "" ? null : Number(normalized);
    if (nextValue !== null && (!Number.isFinite(nextValue) || nextValue <= 0)) {
      return;
    }

    updateAppState((state) => ({
      ...state,
      cards: state.cards.map((card) =>
        card.id === priceDialog.cardId
          ? { ...card, [priceDialog.field]: nextValue, updatedAt: new Date().toISOString() }
          : card
      )
    }));
    setPriceDialog(null);
    setPriceInput("");
  }

  function markPinned() {
    if (!selectedCard) {
      return;
    }

    updateAppState((state) => ({
      ...state,
      cards: state.cards.map((card) =>
        card.id === selectedCard.id ? { ...card, pinned: true, updatedAt: new Date().toISOString() } : card
      )
    }));
    setContextMenu(null);
  }

  function deleteSelectedCard() {
    if (!selectedCard) {
      return;
    }

    updateAppState((state) => ({
      ...state,
      cards: state.cards.filter((card) => card.id !== selectedCard.id)
    }));
    setContextMenu(null);
  }

  function openMoveLaneDialog() {
    if (!selectedCard) {
      return;
    }

    const targetLane = appState.lanes.find((lane) => lane.id !== selectedCard.laneId);
    if (!targetLane) {
      setContextMenu(null);
      return;
    }

    setMoveLaneDialog({ cardId: selectedCard.id, targetLaneId: targetLane.id });
    setContextMenu(null);
  }

  function moveCardToLane() {
    if (!moveLaneDialog) {
      return;
    }

    updateAppState((state) => ({
      ...state,
      cards: reorderCardsByDrop(state.cards, {
        activeCardId: moveLaneDialog.cardId,
        targetLaneId: moveLaneDialog.targetLaneId,
        updatedAt: new Date().toISOString()
      })
    }));
    setMoveLaneDialog(null);
  }

  function openDetailsDialog() {
    if (!selectedCard) {
      return;
    }

    setDetailsCardId(selectedCard.id);
    setContextMenu(null);
  }

  if (loadStatus === "loading") {
    return (
      <main className="app-window" aria-label="Stock Watch Copilot macOS main window">
        <div className="app-loading">正在加载本地数据...</div>
      </main>
    );
  }

  if (loadStatus === "error") {
    return (
      <main className="app-window" aria-label="Stock Watch Copilot macOS main window">
        <div className="app-loading error">本地数据加载失败：{loadError}</div>
      </main>
    );
  }

  return (
    <main className="app-window" aria-label="Stock Watch Copilot macOS main window">
      <TitleBar
        sourceLabel={appState.settings.activeProviderId}
        autoRefresh={appState.settings.autoRefreshEnabled}
        currentTime={currentTime}
      />
      <Toolbar
        query={query}
        providers={providers}
        activeProviderId={appState.settings.activeProviderId}
        autoRefresh={appState.settings.autoRefreshEnabled}
        refreshIntervalMs={appState.settings.refreshIntervalMs}
        onQueryChange={setQuery}
        onCreateLane={() => setShowLanePopover(true)}
        onProviderChange={changeProvider}
        onAutoRefreshToggle={toggleAutoRefresh}
        onIntervalChange={changeRefreshInterval}
        onRefresh={() => void refreshQuotes()}
        onOpenSettings={openSettingsWindow}
      />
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
          onMarketChange={(market) => setAddStockForm((form) => (form ? { ...form, market } : form))}
          onSymbolChange={(symbol) => setAddStockForm((form) => (form ? { ...form, symbol } : form))}
          onCancel={() => setAddStockForm(null)}
          onSubmit={createStock}
        />
        <Board
          lanes={appState.lanes}
          cards={appState.cards}
          quotes={quotes}
          selectedCardId={contextMenu?.cardId}
          nearPriceThreshold={appState.settings.nearPriceThreshold}
          query={query}
          onAddStock={(laneId) => setAddStockForm({ laneId, market: "SZ", symbol: "" })}
          onRenameLane={renameLane}
          onCardContextMenu={openCardContextMenu}
          onReorderLanes={reorderLanes}
          onReorderCard={reorderCard}
        />
        {contextMenu && selectedCard ? (
          <ContextMenu
            state={contextMenu}
            card={selectedCard}
            onSetBuyPrice={() => openPriceDialog("plannedBuyPrice")}
            onSetSellPrice={() => openPriceDialog("plannedSellPrice")}
            onTogglePinned={markPinned}
            onMoveLane={openMoveLaneDialog}
            onViewDetails={openDetailsDialog}
            onDelete={deleteSelectedCard}
          />
        ) : null}
      </section>
      <StatusBar
        activeProviderId={appState.settings.activeProviderId}
        effectiveProviderId={lastRefresh.effectiveProviderId}
        autoRefresh={appState.settings.autoRefreshEnabled}
        refreshIntervalMs={appState.settings.refreshIntervalMs}
        lastUpdatedAt={lastRefresh.finishedAt}
        succeeded={lastRefresh.succeeded}
        failed={lastRefresh.failed}
        requested={lastRefresh.requested}
      />
      <PriceDialog
        open={Boolean(priceDialog)}
        title={priceDialog?.field === "plannedSellPrice" ? "设置计划卖出价" : "设置计划买入价"}
        card={priceDialogCard}
        value={priceInput}
        onValueChange={setPriceInput}
        onCancel={() => setPriceDialog(null)}
        onSubmit={savePlannedPrice}
      />
      <TextInputDialog
        open={Boolean(renameLaneDialog)}
        title="编辑卡片栏"
        label="卡片栏名称"
        value={renameLaneInput}
        placeholder={renameLaneTarget?.name}
        submitText="保存"
        onValueChange={setRenameLaneInput}
        onCancel={() => setRenameLaneDialog(null)}
        onSubmit={saveLaneRename}
      />
      <MoveLaneDialog
        open={Boolean(moveLaneDialog)}
        card={moveLaneCard}
        lanes={appState.lanes}
        selectedLaneId={moveLaneDialog?.targetLaneId ?? ""}
        onSelectedLaneIdChange={(targetLaneId) =>
          setMoveLaneDialog((dialog) => (dialog ? { ...dialog, targetLaneId } : dialog))
        }
        onCancel={() => setMoveLaneDialog(null)}
        onSubmit={moveCardToLane}
      />
      <QuoteDetailsDialog
        open={Boolean(detailsCardId)}
        card={detailsCard}
        quote={detailsCard ? quotes.get(identityKey(detailsCard)) : undefined}
        onClose={() => setDetailsCardId(null)}
      />
    </main>
  );
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createRefreshStateFromQuotes(providerId: MarketProviderId, quotes: NormalizedQuote[]): QuoteRefreshResult {
  return {
    providerId,
    effectiveProviderId: providerId,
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

function canUseTauriEvents(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}
