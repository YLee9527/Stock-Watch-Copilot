import { useMemo } from "react";
import { createTranslator } from "./I18nService";
import { readUiPreferencesFromLocalStorage, type UiPreferences } from "../preferences/UiPreferences";
import { useUiPreferences } from "../preferences/useUiPreferences";

const preferenceReader = {
  loadUiPreferences: readUiPreferencesFromLocalStorage
};

export function useI18n(preferences?: UiPreferences) {
  const syncedPreferences = useUiPreferences(preferenceReader);
  const language = preferences?.language ?? syncedPreferences.language ?? "zh-CN";
  const t = useMemo(() => createTranslator(language), [language]);

  return { language, t };
}
