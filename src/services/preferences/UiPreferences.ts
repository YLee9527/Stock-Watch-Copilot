import { invoke, isTauri } from "@tauri-apps/api/core";
import type { CompanyInformationProviderId } from "../../types/domain";
import { defaultLanguage, normalizeLanguage, type SupportedLanguage } from "../i18n/I18nService";

export type UiTheme = "dark" | "light" | "system";

export type UiPreferences = {
  theme?: UiTheme | string;
  language?: SupportedLanguage;
  compactCardMode?: boolean;
  showTotalProfit?: boolean;
  companyInformationProvider?: CompanyInformationProviderId;
  onboardingVersion?: number;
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

export const UI_PREFERENCES_STORAGE_KEY = "stock-watch-copilot-pro-ui-preferences-v1";
export const UI_PREFERENCES_CHANGED_EVENT = "ui-preferences-updated";

export const defaultUiPreferences: Required<Pick<UiPreferences, "theme" | "language">> = {
  theme: "dark",
  language: defaultLanguage
};

let lastNativeIconTheme: "dark" | "light" | null = null;
let pendingNativeIconTheme: "dark" | "light" | null = null;
let nativeIconTimer: number | undefined;

export function normalizeTheme(value: unknown): UiTheme {
  return value === "light" || value === "system" ? value : "dark";
}

export function normalizeUiPreferences(input: Partial<UiPreferences> | null | undefined): UiPreferences {
  return {
    ...input,
    theme: normalizeTheme(input?.theme),
    language: normalizeLanguage(input?.language)
  };
}

export function readUiPreferencesFromLocalStorage(): UiPreferences {
  if (!canUseLocalStorage()) {
    return { ...defaultUiPreferences };
  }

  try {
    const raw = window.localStorage.getItem(UI_PREFERENCES_STORAGE_KEY);
    return normalizeUiPreferences(raw ? (JSON.parse(raw) as Partial<UiPreferences>) : null);
  } catch {
    return { ...defaultUiPreferences };
  }
}

export function writeUiPreferencesToLocalStorage(preferences: UiPreferences): UiPreferences {
  const normalized = normalizeUiPreferences(preferences);
  if (canUseLocalStorage()) {
    window.localStorage.setItem(UI_PREFERENCES_STORAGE_KEY, JSON.stringify(normalized));
  }
  dispatchUiPreferencesChanged(normalized);
  return normalized;
}

export function dispatchUiPreferencesChanged(preferences: UiPreferences): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new CustomEvent<UiPreferences>(UI_PREFERENCES_CHANGED_EVENT, { detail: preferences }));
}

export function subscribeUiPreferences(listener: (preferences: UiPreferences) => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const onCustomEvent = (event: Event) => {
    listener(normalizeUiPreferences((event as CustomEvent<UiPreferences>).detail));
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === UI_PREFERENCES_STORAGE_KEY) {
      listener(readUiPreferencesFromLocalStorage());
    }
  };

  window.addEventListener(UI_PREFERENCES_CHANGED_EVENT, onCustomEvent);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(UI_PREFERENCES_CHANGED_EVENT, onCustomEvent);
    window.removeEventListener("storage", onStorage);
  };
}

export function applyThemePreference(theme: unknown): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  const normalized = normalizeTheme(theme);
  const media = typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: light)") : undefined;
  const apply = () => {
    const effectiveTheme = normalized === "system" && media?.matches ? "light" : normalized === "system" ? "dark" : normalized;
    document.documentElement.dataset.theme = effectiveTheme;
    document.documentElement.dataset.themePreference = normalized;
    document.documentElement.style.colorScheme = effectiveTheme;
    scheduleNativeThemeIcon(effectiveTheme);
  };

  apply();
  if (normalized !== "system" || !media) {
    return () => {};
  }

  media.addEventListener("change", apply);
  return () => media.removeEventListener("change", apply);
}

function canUseLocalStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function scheduleNativeThemeIcon(theme: "dark" | "light"): void {
  if (!canUseTauriCommands()) {
    return;
  }

  pendingNativeIconTheme = theme;
  if (lastNativeIconTheme === theme || nativeIconTimer !== undefined) {
    return;
  }

  nativeIconTimer = window.setTimeout(() => {
    const nextTheme = pendingNativeIconTheme;
    pendingNativeIconTheme = null;
    nativeIconTimer = undefined;
    if (!nextTheme || lastNativeIconTheme === nextTheme) {
      return;
    }

    lastNativeIconTheme = nextTheme;
    void invoke("apply_theme_icon", { theme: nextTheme }).catch((error) => {
      lastNativeIconTheme = null;
      console.error("failed to update native theme icon", error);
    });
  }, 80);
}

function canUseTauriCommands(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}
