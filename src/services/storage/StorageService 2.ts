import { createDefaultAppState } from "../../data/defaultState";
import type { AppState } from "../../types/domain";

const STORAGE_KEY = "stock-watch-copilot-pro-state-v1";
type StoredAppState = Omit<Partial<AppState>, "schemaVersion"> & { schemaVersion?: number };

export class StorageService {
  loadAppState(): AppState {
    const fallback = createDefaultAppState();

    if (!this.canUseLocalStorage()) {
      return fallback;
    }

    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      this.saveAppState(fallback);
      return fallback;
    }

    try {
      const parsed = JSON.parse(raw) as StoredAppState;
      if (![1, 2].includes(parsed.schemaVersion ?? 0) || !Array.isArray(parsed.lanes) || !Array.isArray(parsed.cards)) {
        return fallback;
      }

      const settings = {
        ...fallback.settings,
        ...parsed.settings,
        autoRefreshEnabled: fallback.settings.autoRefreshEnabled
      };
      if (parsed.schemaVersion === 1 && settings.activeProviderId === "mock") {
        settings.activeProviderId = fallback.settings.activeProviderId;
      }

      return {
        schemaVersion: 2,
        lanes: parsed.lanes,
        cards: parsed.cards,
        settings
      };
    } catch {
      return fallback;
    }
  }

  saveAppState(state: AppState): void {
    if (!this.canUseLocalStorage()) {
      return;
    }

    const { autoRefreshEnabled, ...settings } = state.settings;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, settings }));
  }

  private canUseLocalStorage(): boolean {
    return typeof window !== "undefined" && Boolean(window.localStorage);
  }
}
