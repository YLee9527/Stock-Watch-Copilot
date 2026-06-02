import { invoke, isTauri } from "@tauri-apps/api/core";
import { createDefaultAppState } from "../../data/defaultState";
import type { AppState, MarketProviderSettings, NormalizedQuote, StockCard, StockLane } from "../../types/domain";

const LEGACY_BUSINESS_STORAGE_KEY = "stock-watch-copilot-pro-state-v1";
const UI_PREFERENCES_STORAGE_KEY = "stock-watch-copilot-pro-ui-preferences-v1";

export type UiPreferences = {
  theme?: string;
  compactCardMode?: boolean;
  collapsedLaneIds?: string[];
  lastSearchKeyword?: string;
  lastActiveFilter?: string;
  lastWindowState?: {
    width?: number;
    height?: number;
    x?: number;
    y?: number;
    maximized?: boolean;
  };
};

type PersistedBusinessState = {
  schemaVersion?: number;
  lanes: StockLane[];
  cards: Array<StockCard | (Omit<StockCard, "name"> & { name?: string })>;
  settings: Partial<MarketProviderSettings>;
};

type LoadBusinessStateResponse = {
  state: PersistedBusinessState | null;
  legacyImported: boolean;
};

type QuoteCacheRow = {
  market: NormalizedQuote["market"];
  symbol: string;
  providerId: NormalizedQuote["providerId"];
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

export class StorageService {
  async loadBusinessState(): Promise<AppState> {
    const fallback = createDefaultAppState();

    if (!canUseTauriCommands()) {
      return fallback;
    }

    const legacyState = this.readLegacyBusinessState(fallback);
    const response = await invoke<LoadBusinessStateResponse>("load_business_state", { legacyState });
    if (response.legacyImported) {
      window.localStorage.removeItem(LEGACY_BUSINESS_STORAGE_KEY);
    }

    return response.state ? normalizeBusinessState(response.state, fallback) : fallback;
  }

  async saveBusinessState(state: AppState): Promise<void> {
    if (!canUseTauriCommands()) {
      return;
    }

    await invoke("save_business_state", { state: toPersistedBusinessState(state) });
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

  loadUiPreferences(): UiPreferences {
    if (!canUseLocalStorage()) {
      return {};
    }

    try {
      const raw = window.localStorage.getItem(UI_PREFERENCES_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as UiPreferences) : {};
    } catch {
      return {};
    }
  }

  saveUiPreferences(preferences: UiPreferences): void {
    if (!canUseLocalStorage()) {
      return;
    }

    window.localStorage.setItem(UI_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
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

function normalizeBusinessState(state: PersistedBusinessState, fallback: AppState): AppState {
  const settings = {
    ...fallback.settings,
    ...state.settings,
    fallbackProviderIds: Array.isArray(state.settings?.fallbackProviderIds)
      ? state.settings.fallbackProviderIds
      : fallback.settings.fallbackProviderIds
  };

  return {
    schemaVersion: 2,
    lanes: state.lanes.map((lane) => ({ ...lane })),
    cards: state.cards.map((card) => ({
      ...card,
      name: normalizeCardName(card)
    })),
    settings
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
    settings: {
      activeProviderId: state.settings.activeProviderId,
      fallbackProviderIds: state.settings.fallbackProviderIds,
      refreshIntervalMs: state.settings.refreshIntervalMs,
      autoRefreshEnabled: state.settings.autoRefreshEnabled,
      requestTimeoutMs: state.settings.requestTimeoutMs,
      nearPriceThreshold: state.settings.nearPriceThreshold
    }
  };
}

function normalizeCardName(card: StockCard | (Omit<StockCard, "name"> & { name?: string })): string {
  const name = card.name?.trim();
  return name || `${card.market} ${card.symbol}`;
}

function quoteFromCacheRow(row: QuoteCacheRow): NormalizedQuote {
  return {
    market: row.market,
    symbol: row.symbol,
    providerSymbol: `${row.providerId}:${row.market}:${row.symbol}`,
    providerId: row.providerId,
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
    providerId: quote.providerId,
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

function canUseTauriCommands(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}

function canUseLocalStorage(): boolean {
  return typeof window !== "undefined" && Boolean(window.localStorage);
}
