import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  normalizeUiPreferences,
  subscribeUiPreferences,
  UI_PREFERENCES_CHANGED_EVENT,
  type UiPreferences
} from "./UiPreferences";

type UiPreferenceReader = {
  loadUiPreferences: () => UiPreferences;
};

export function useUiPreferences(storage: UiPreferenceReader): UiPreferences {
  const [preferences, setPreferences] = useState<UiPreferences>(() => storage.loadUiPreferences());

  useEffect(() => {
    const unsubscribeLocal = subscribeUiPreferences((next) => setPreferences(normalizeUiPreferences(next)));
    let unlisten: (() => void) | undefined;

    if (canUseTauriEvents()) {
      void listen<UiPreferences>(UI_PREFERENCES_CHANGED_EVENT, (event) => {
        setPreferences(normalizeUiPreferences(event.payload));
      })
        .then((handler) => {
          unlisten = handler;
        })
        .catch(() => {});
    }

    return () => {
      unsubscribeLocal();
      unlisten?.();
    };
  }, []);

  return preferences;
}

function canUseTauriEvents(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}
