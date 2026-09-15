import { useEffect, useMemo, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import { ConfirmDialog } from "./components/Popover";
import { createDefaultAppState } from "./data/defaultState";
import { AiAnalysisProviderRegistry } from "./services/analysis/AiAnalysisProviderRegistry";
import { AiAnalysisService } from "./services/analysis/AiAnalysisService";
import type { TranslationKey } from "./services/i18n/I18nService";
import { useI18n } from "./services/i18n/useI18n";
import { toProviderDescriptor } from "./services/market/MarketDataProvider";
import { ProviderRegistry } from "./services/market/ProviderRegistry";
import { NotificationService, type NotificationPermissionStatus } from "./services/notifications/NotificationService";
import { applyThemePreference, type UiPreferences, type UiTheme } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import { verticalOverlayScrollbarOptions } from "./services/scrollbars/overlayScrollbars";
import {
  StorageService,
  type AiPromptDefaults,
  type AutostartSyncStatus,
  type BackupPreview,
  type StorageOverview
} from "./services/storage/StorageService";
import type {
  AiAnalysisHorizon,
  AiAnalysisType,
  AiProviderStatus,
  FloatingWindowInitialPosition,
  MarketProviderId,
  MarketProviderSettings
} from "./types/domain";

type SettingsSection = "general" | "market" | "notifications" | "appearance" | "ai" | "storage" | "advanced";
type SaveStatus = "idle" | "saving" | "saved" | "error" | "refreshRequested" | "autostartSynced" | "autostartFailed";

const storage = new StorageService();
const notifications = new NotificationService();
const aiAnalysisService = new AiAnalysisService(new AiAnalysisProviderRegistry(storage));
const refreshIntervalOptions = [3000, 5000, 7000];
const sections: Array<{ id: SettingsSection; labelKey: TranslationKey }> = [
  { id: "general", labelKey: "settings.general" },
  { id: "market", labelKey: "settings.market" },
  { id: "notifications", labelKey: "settings.notifications" },
  { id: "appearance", labelKey: "settings.appearance" },
  { id: "ai", labelKey: "settings.aiAnalysis" },
  { id: "storage", labelKey: "settings.storage" },
  { id: "advanced", labelKey: "settings.advanced" }
];

export function SettingsWindow() {
  const uiPreferences = useUiPreferences(storage);
  const { t } = useI18n(uiPreferences);
  const [section, setSection] = useState<SettingsSection>("general");
  const [settings, setSettings] = useState<MarketProviderSettings>(() => createDefaultAppState().settings);
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [permission, setPermission] = useState<NotificationPermissionStatus>("unsupported");
  const [autostartStatus, setAutostartStatus] = useState<AutostartSyncStatus | null>(null);
  const [aiProviderStatus, setAiProviderStatus] = useState<AiProviderStatus | null>(null);
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [openAiApiKeyConfigured, setOpenAiApiKeyConfigured] = useState(false);
  const [openAiCredentialError, setOpenAiCredentialError] = useState<string | null>(null);
  const [openAiModelDraft, setOpenAiModelDraft] = useState("");
  const [aiPromptDefaults, setAiPromptDefaults] = useState<AiPromptDefaults | null>(null);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null);
  const [backupPath, setBackupPath] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const providers = useMemo(() => new ProviderRegistry().list().map(toProviderDescriptor).filter((provider) => provider.id !== "mock"), []);
  const quoteProviders = useMemo(() => providers.filter((provider) => provider.capability.supportsQuote), [providers]);
  const chartProviders = useMemo(() => providers.filter((provider) => provider.capability.supportsKLine), [providers]);

  useEffect(() => applyThemePreference(uiPreferences.theme), [uiPreferences.theme]);

  useEffect(() => {
    const title = t("settings.windowTitle");
    document.title = title;
    if (canUseTauriWindow()) {
      void getCurrentWindow().setTitle(title).catch(() => {});
    }
  }, [t]);

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      try {
        const loadedSettings = await storage.loadAppSettings();
        if (cancelled) {
          return;
        }

        setSettings(loadedSettings);
        setLoadStatus("ready");
        void loadSupplementalSettings(loadedSettings);
      } catch {
        if (!cancelled) {
          setLoadStatus("error");
        }
      }
    }

    async function loadSupplementalSettings(loadedSettings: MarketProviderSettings) {
      const [loadedOverview, loadedPermission, loadedAutostartEnabled, loadedApiKeyConfigured, loadedPromptDefaults] = await Promise.allSettled([
        storage.loadStorageOverview(),
        notifications.getPermissionStatus(),
        storage.readLaunchAtLoginRuntimeState(),
        storage.isOpenAiCompatibleApiKeyConfigured(),
        storage.loadAiPromptDefaults()
      ]);
      if (cancelled) {
        return;
      }

      if (loadedOverview.status === "fulfilled") {
        setOverview(loadedOverview.value);
      }
      if (loadedPermission.status === "fulfilled") {
        setPermission(loadedPermission.value);
      }
      if (loadedAutostartEnabled.status === "fulfilled") {
        setAutostartStatus(
          loadedAutostartEnabled.value === null
            ? "unsupported"
            : loadedAutostartEnabled.value === loadedSettings.launchAtLoginEnabled
              ? "synced"
              : "failed"
        );
      }
      if (loadedApiKeyConfigured.status === "fulfilled") {
        setOpenAiApiKeyConfigured(loadedApiKeyConfigured.value);
      }
      if (loadedPromptDefaults.status === "fulfilled") {
        setAiPromptDefaults(loadedPromptDefaults.value);
      }
      void checkAiProviderStatus(loadedSettings);
    }

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, []);

  function updateSettings(
    updater: (current: MarketProviderSettings) => MarketProviderSettings,
    options?: { syncLaunchAtLogin?: boolean }
  ) {
    setSettings((current) => {
      const next = updater(current);
      void persistSettings(next, options);
      return next;
    });
  }

  async function persistSettings(next: MarketProviderSettings, options?: { syncLaunchAtLogin?: boolean }) {
    setSaveStatus("saving");
    try {
      const saved = await storage.saveAppSettings(next);
      setSettings(saved);
      if (options?.syncLaunchAtLogin) {
        const syncStatus = await storage.syncLaunchAtLogin(saved.launchAtLoginEnabled);
        setAutostartStatus(syncStatus);
        setSaveStatus(syncStatus === "failed" ? "autostartFailed" : syncStatus === "synced" ? "autostartSynced" : "saved");
      } else {
        setSaveStatus("saved");
      }
    } catch {
      setSaveStatus("error");
    }
  }

  function updateUiPreferences(next: UiPreferences) {
    storage.saveUiPreferences(next);
  }

  async function enableNotifications() {
    const granted = await notifications.requestPermission();
    setPermission(granted ? "granted" : "not_granted");
    updateSettings((current) => ({
      ...current,
      notificationsEnabled: granted
    }));
  }

  async function requestRefresh() {
    try {
      await storage.requestRefresh();
      setSaveStatus("refreshRequested");
    } catch {
      setSaveStatus("error");
    }
  }

  async function exportBackup() {
    const path = await save({
      title: t("settings.exportBackup"),
      defaultPath: `stock-watch-copilot-backup-${backupTimestamp()}.json`,
      filters: [{ name: "JSON", extensions: ["json"] }]
    });
    if (!path) {
      return;
    }

    setBackupBusy(true);
    setBackupMessage("");
    try {
      const result = await storage.exportBackup(path, uiPreferences);
      setBackupMessage(t("settings.backupExported"));
      setBackupPreview(result.preview);
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : t("settings.backupFailed"));
    } finally {
      setBackupBusy(false);
    }
  }

  async function selectBackupForImport() {
    const selected = await open({
      title: t("settings.importBackup"),
      multiple: false,
      directory: false,
      filters: [{ name: "JSON", extensions: ["json"] }]
    });
    if (!selected || Array.isArray(selected)) {
      return;
    }

    setBackupBusy(true);
    setBackupMessage("");
    try {
      const preview = await storage.inspectBackup(selected);
      setBackupPath(selected);
      setBackupPreview(preview);
    } catch (error) {
      setBackupPath(null);
      setBackupPreview(null);
      setBackupMessage(error instanceof Error ? error.message : t("settings.backupFailed"));
    } finally {
      setBackupBusy(false);
    }
  }

  async function confirmBackupImport() {
    if (!backupPath || backupBusy) {
      return;
    }
    setBackupBusy(true);
    setBackupMessage("");
    try {
      const result = await storage.importBackup(backupPath, uiPreferences);
      storage.saveUiPreferences(result.uiPreferences);
      setBackupPreview(null);
      setBackupPath(null);
      setOverview(await storage.loadStorageOverview());
      setBackupMessage(t("settings.backupImported"));
      setSettings(await storage.loadAppSettings());
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : t("settings.backupFailed"));
    } finally {
      setBackupBusy(false);
    }
  }

  async function checkAiProviderStatus(nextSettings = settings) {
    setAiProviderStatus({
      providerId: nextSettings.aiAnalysisProviderId,
      displayName: "OpenAI Compatible",
      status: "checking",
      version: null,
      executablePath: null,
      lastCheckedAt: null,
      errorMessage: null
    });
    try {
      setAiProviderStatus(await aiAnalysisService.checkProviderStatus(nextSettings));
    } catch (error) {
      setAiProviderStatus({
        providerId: nextSettings.aiAnalysisProviderId,
        displayName: "OpenAI Compatible",
        status: "error",
        version: null,
        executablePath: null,
        lastCheckedAt: new Date().toISOString(),
        errorMessage: error instanceof Error ? error.message : "AI provider check failed"
      });
    }
  }

  async function saveOpenAiApiKey() {
    try {
      if (!openAiApiKey.trim()) {
        return;
      }
      setOpenAiCredentialError(null);
      const configured = await storage.saveOpenAiCompatibleApiKey(openAiApiKey.trim());
      if (!configured) {
        throw new Error("API key was not saved");
      }
      setOpenAiApiKeyConfigured(configured);
      setOpenAiApiKey("");
      setSaveStatus("saved");
      void checkAiProviderStatus();
    } catch (error) {
      setOpenAiCredentialError(error instanceof Error ? error.message : "Failed to save API key");
      setSaveStatus("error");
    }
  }

  async function clearOpenAiApiKey() {
    try {
      setOpenAiCredentialError(null);
      const configured = await storage.clearOpenAiCompatibleApiKey();
      setOpenAiApiKeyConfigured(configured);
      setOpenAiApiKey("");
      setSaveStatus("saved");
      void checkAiProviderStatus();
    } catch (error) {
      setOpenAiCredentialError(error instanceof Error ? error.message : "Failed to clear API key");
      setSaveStatus("error");
    }
  }

  function addOpenAiModel() {
    const model = openAiModelDraft.trim();
    if (!model) {
      return;
    }
    setOpenAiModelDraft("");
    setAiProviderStatus(null);
    updateSettings((current) => ({ ...current, openaiCompatibleModel: model }));
  }

  function removeOpenAiModel() {
    setOpenAiModelDraft("");
    setAiProviderStatus(null);
    updateSettings((current) => ({ ...current, openaiCompatibleModel: "" }));
  }

  const saveStatusText =
    saveStatus === "idle"
      ? ""
      : saveStatus === "saving"
        ? t("settings.saving")
        : saveStatus === "saved"
          ? t("settings.saved")
          : saveStatus === "refreshRequested"
            ? t("settings.refreshRequested")
            : saveStatus === "autostartSynced"
              ? t("settings.launchAtLoginSynced")
              : saveStatus === "autostartFailed"
                ? t("settings.launchAtLoginFailed")
            : t("settings.saveFailed");

  const content =
    loadStatus === "loading" ? (
      <div className="settings-loading">{t("settings.loading")}</div>
    ) : loadStatus === "error" ? (
      <div className="settings-loading error">{t("settings.loadFailed")}</div>
    ) : (
      <>
        {section === "general" ? (
          <SettingsPanel title={t("settings.general")} description={t("settings.generalDescription")}>
            <ToggleRow
              label={t("settings.autoRefresh")}
              description={t("settings.autoRefreshDescription")}
              checked={settings.autoRefreshEnabled}
              onChange={(checked) => updateSettings((current) => ({ ...current, autoRefreshEnabled: checked }))}
            />
            <SelectRow
              label={t("settings.refreshInterval")}
              value={String(settings.refreshIntervalMs)}
              onChange={(value) => updateSettings((current) => ({ ...current, refreshIntervalMs: Number(value) }))}
              options={refreshIntervalOptions.map((interval) => ({
                value: String(interval),
                label: `${interval / 1000}s`
              }))}
            />
            <ToggleRow
              label={t("settings.launchAtLogin")}
              description={
                autostartStatus === "failed"
                  ? t("settings.launchAtLoginFailed")
                  : t("settings.launchAtLoginDescription")
              }
              checked={settings.launchAtLoginEnabled}
              onChange={(checked) =>
                updateSettings((current) => ({ ...current, launchAtLoginEnabled: checked }), {
                  syncLaunchAtLogin: true
                })
              }
            />
            <SelectRow
              label={t("settings.floatingWindowInitialPosition")}
              value={settings.floatingWindowInitialPosition}
              onChange={(value) =>
                updateSettings((current) => ({
                  ...current,
                  floatingWindowInitialPosition: value as FloatingWindowInitialPosition
                }))
              }
              options={[
                { value: "topLeft", label: t("settings.floatingPositionTopLeft") },
                { value: "topRight", label: t("settings.floatingPositionTopRight") },
                { value: "bottomLeft", label: t("settings.floatingPositionBottomLeft") },
                { value: "bottomRight", label: t("settings.floatingPositionBottomRight") }
              ]}
            />
            <ActionRow
              label={t("settings.refreshNow")}
              description={t("settings.refreshNowDescription")}
              buttonText={t("settings.refreshNow")}
              onClick={() => void requestRefresh()}
            />
          </SettingsPanel>
        ) : null}
        {section === "market" ? (
          <SettingsPanel title={t("settings.market")} description={t("settings.marketDescription")}>
            <SelectRow
              label={t("settings.quoteProvider")}
              value={settings.quoteProviderId}
              onChange={(value) =>
                updateSettings((current) => ({
                  ...current,
                  quoteProviderId: value as MarketProviderId,
                  quoteFallbackProviderIds: current.quoteFallbackProviderIds.filter((id) => id !== value)
                }))
              }
              options={quoteProviders.map((provider) => ({ value: provider.id, label: provider.name }))}
            />
            <CheckboxGroup
              label={t("settings.quoteFallbackProviders")}
              values={settings.quoteFallbackProviderIds}
              options={quoteProviders.filter((provider) => provider.id !== settings.quoteProviderId).map((provider) => ({ value: provider.id, label: provider.name }))}
              onChange={(values) =>
                updateSettings((current) => ({ ...current, quoteFallbackProviderIds: values as MarketProviderId[] }))
              }
            />
            <ToggleRow
              label={t("settings.enableQuoteFallback")}
              checked={settings.enableQuoteFallback}
              onChange={(checked) => updateSettings((current) => ({ ...current, enableQuoteFallback: checked }))}
            />
            <SelectRow
              label={t("settings.chartProvider")}
              value={settings.chartProviderId}
              onChange={(value) =>
                updateSettings((current) => ({
                  ...current,
                  chartProviderId: value as MarketProviderId,
                  chartFallbackProviderIds: current.chartFallbackProviderIds.filter((id) => id !== value)
                }))
              }
              options={chartProviders.map((provider) => ({ value: provider.id, label: provider.name }))}
            />
            <CheckboxGroup
              label={t("settings.chartFallbackProviders")}
              values={settings.chartFallbackProviderIds}
              options={chartProviders.filter((provider) => provider.id !== settings.chartProviderId).map((provider) => ({ value: provider.id, label: provider.name }))}
              onChange={(values) =>
                updateSettings((current) => ({ ...current, chartFallbackProviderIds: values as MarketProviderId[] }))
              }
            />
            <ToggleRow
              label={t("settings.enableChartFallback")}
              checked={settings.enableChartFallback}
              onChange={(checked) => updateSettings((current) => ({ ...current, enableChartFallback: checked }))}
            />
            <NumberRow
              label={t("settings.requestTimeout")}
              suffix="s"
              min={1}
              value={toSeconds(settings.requestTimeoutMs)}
              onChange={(value) => updateSettings((current) => ({ ...current, requestTimeoutMs: toMillis(value) }))}
            />
          </SettingsPanel>
        ) : null}
        {section === "notifications" ? (
          <SettingsPanel title={t("settings.notifications")} description={t("settings.notificationsDescription")}>
            <div className="settings-row">
              <div>
                <b>{t("settings.permission")}</b>
                <p>
                  {permission === "granted"
                    ? t("settings.permissionGranted")
                    : permission === "unsupported"
                      ? t("settings.permissionUnsupported")
                      : t("settings.permissionDenied")}
                </p>
              </div>
              <button className="settings-btn" type="button" onClick={() => void enableNotifications()}>
                {t("settings.requestPermission")}
              </button>
            </div>
            <ToggleRow
              label={t("settings.systemNotifications")}
              description={t("settings.systemNotificationsDescription")}
              checked={settings.notificationsEnabled}
              onChange={(checked) => {
                if (checked) {
                  void enableNotifications();
                  return;
                }
                updateSettings((current) => ({ ...current, notificationsEnabled: false }));
              }}
            />
            <ToggleRow
              label={t("settings.notifyNearBuy")}
              checked={settings.notifyNearBuyEnabled}
              onChange={(checked) => updateSettings((current) => ({ ...current, notifyNearBuyEnabled: checked }))}
            />
            <ToggleRow
              label={t("settings.notifyNearSell")}
              checked={settings.notifyNearSellEnabled}
              onChange={(checked) => updateSettings((current) => ({ ...current, notifyNearSellEnabled: checked }))}
            />
            <NumberRow
              label={t("settings.cooldown")}
              suffix="s"
              min={60}
              value={toSeconds(settings.notificationCooldownMs)}
              onChange={(value) => updateSettings((current) => ({ ...current, notificationCooldownMs: toMillis(value) }))}
            />
            <NumberRow
              label={t("settings.nearThreshold")}
              suffix="ratio"
              min={0.001}
              step={0.001}
              value={settings.nearPriceThreshold}
              onChange={(value) => updateSettings((current) => ({ ...current, nearPriceThreshold: value }))}
            />
          </SettingsPanel>
        ) : null}
        {section === "appearance" ? (
          <SettingsPanel title={t("settings.appearance")} description={t("settings.appearanceDescription")}>
            <SelectRow
              label={t("settings.language")}
              value={uiPreferences.language ?? "zh-CN"}
              onChange={(language) => updateUiPreferences({ ...uiPreferences, language: language as UiPreferences["language"] })}
              options={[
                { value: "zh-CN", label: t("settings.languageZh") },
                { value: "en-US", label: t("settings.languageEn") }
              ]}
            />
            <SelectRow
              label={t("settings.theme")}
              value={uiPreferences.theme ?? "dark"}
              onChange={(theme) => updateUiPreferences({ ...uiPreferences, theme: theme as UiTheme })}
              options={[
                { value: "dark", label: t("settings.themeDark") },
                { value: "light", label: t("settings.themeLight") },
                { value: "system", label: t("settings.themeSystem") }
              ]}
            />
            <ToggleRow
              label={t("settings.compactCardMode")}
              checked={Boolean(uiPreferences.compactCardMode)}
              onChange={(checked) => updateUiPreferences({ ...uiPreferences, compactCardMode: checked })}
            />
          </SettingsPanel>
        ) : null}
        {section === "ai" ? (
          <SettingsPanel title={t("settings.aiAnalysis")} description={t("settings.aiAnalysisDescription")}>
            <ReadOnlyGrid
              items={[
                [t("settings.aiProvider"), "openai-compatible"],
                [t("settings.aiProviderStatus"), aiProviderStatus ? t(aiProviderStatusKey(aiProviderStatus.status)) : t("settings.aiStatusUnavailable")],
                [t("settings.openAiApiKeyStatus"), openAiApiKeyConfigured ? t("settings.openAiApiKeyConfigured") : t("settings.openAiApiKeyMissing")],
                [t("settings.aiLastCheckedAt"), formatSettingsTime(aiProviderStatus?.lastCheckedAt ?? null)],
                [t("settings.aiErrorMessage"), openAiCredentialError ?? aiProviderStatus?.errorMessage ?? "--"]
              ]}
            />
            <TextRow
              label={t("settings.openAiBaseUrl")}
              description={t("settings.openAiBaseUrlDescription")}
              value={settings.openaiCompatibleBaseUrl}
              placeholder="https://api.openai.com/v1"
              onChange={(value) => updateSettings((current) => ({ ...current, openaiCompatibleBaseUrl: value }))}
            />
            <AiModelRow
              label={t("settings.openAiModel")}
              description={t("settings.openAiModelDescription")}
              model={settings.openaiCompatibleModel}
              draft={openAiModelDraft}
              placeholder="gpt-4o-mini"
              addText={t("settings.addOpenAiModel")}
              removeText={t("settings.removeOpenAiModel")}
              onDraftChange={setOpenAiModelDraft}
              onAdd={addOpenAiModel}
              onRemove={removeOpenAiModel}
            />
            <PasswordRow
              label={t("settings.openAiApiKey")}
              description={t("settings.openAiApiKeyDescription")}
              value={openAiApiKey}
              placeholder={openAiApiKeyConfigured ? t("settings.openAiApiKeyConfiguredPlaceholder") : "sk-..."}
              onChange={setOpenAiApiKey}
            />
            <div className="settings-actions-row">
              <button className="settings-btn" type="button" onClick={() => void saveOpenAiApiKey()} disabled={!openAiApiKey.trim()}>
                {t("settings.saveOpenAiApiKey")}
              </button>
              <button className="settings-btn" type="button" onClick={() => void clearOpenAiApiKey()} disabled={!openAiApiKeyConfigured}>
                {t("settings.clearOpenAiApiKey")}
              </button>
              <button className="settings-btn" type="button" onClick={() => void checkAiProviderStatus()}>
                {t("settings.checkAiProvider")}
              </button>
            </div>
            {aiPromptDefaults ? (
              <>
                <AiPromptEditor
                  label={t("settings.aiAnalysisPrompt")}
                  description={t("settings.aiAnalysisPromptDescription")}
                  prompt={settings.aiAnalysisPrompt || aiPromptDefaults.aiAnalysisPrompt}
                  saveText={t("settings.saveAiPrompt")}
                  restoreText={t("settings.restoreDefaultAiPrompt")}
                  onSave={(prompt) => updateSettings((current) => ({ ...current, aiAnalysisPrompt: prompt }))}
                  onRestore={() => updateSettings((current) => ({ ...current, aiAnalysisPrompt: "" }))}
                />
                <AiPromptEditor
                  label={t("settings.technicalAiPrompt")}
                  description={t("settings.technicalAiPromptDescription")}
                  prompt={settings.technicalAiPrompt || aiPromptDefaults.technicalAiPrompt}
                  saveText={t("settings.saveAiPrompt")}
                  restoreText={t("settings.restoreDefaultAiPrompt")}
                  onSave={(prompt) => updateSettings((current) => ({ ...current, technicalAiPrompt: prompt }))}
                  onRestore={() => updateSettings((current) => ({ ...current, technicalAiPrompt: "" }))}
                />
              </>
            ) : (
              <p className="settings-prompt-loading">{t("settings.aiPromptLoading")}</p>
            )}
            <ToggleRow
              label={t("settings.technicalAiChartImage")}
              description={t("settings.technicalAiChartImageDescription")}
              checked={settings.technicalAiIncludeChartImage}
              onChange={(technicalAiIncludeChartImage) => updateSettings((current) => ({ ...current, technicalAiIncludeChartImage }))}
            />
            <NumberRow
              label={t("settings.aiAnalysisTimeout")}
              suffix="s"
              min={10}
              value={toSeconds(settings.aiAnalysisTimeoutMs)}
              onChange={(value) => updateSettings((current) => ({ ...current, aiAnalysisTimeoutMs: toMillis(value) }))}
            />
            <SelectRow
              label={t("settings.defaultAnalysisType")}
              value={settings.defaultAnalysisType}
              onChange={(value) => updateSettings((current) => ({ ...current, defaultAnalysisType: value as AiAnalysisType }))}
              options={[
                { value: "quick", label: t("analysis.typeQuick") },
                { value: "deep", label: t("analysis.typeDeep") }
              ]}
            />
            <SelectRow
              label={t("settings.defaultAnalysisHorizon")}
              value={settings.defaultAnalysisHorizon}
              onChange={(value) =>
                updateSettings((current) => ({ ...current, defaultAnalysisHorizon: value as AiAnalysisHorizon }))
              }
              options={[
                { value: "short", label: t("analysis.horizonShort") },
                { value: "medium", label: t("analysis.horizonMedium") },
                { value: "long", label: t("analysis.horizonLong") }
              ]}
            />
          </SettingsPanel>
        ) : null}
        {section === "storage" ? (
          <SettingsPanel title={t("settings.storage")} description={t("settings.storageDescription")}>
            <ReadOnlyGrid
              items={[
                [t("settings.businessData"), "SQLite"],
                [t("settings.uiPreferences"), "localStorage"],
                [t("settings.lanes"), String(overview?.laneCount ?? 0)],
                [t("settings.cards"), String(overview?.cardCount ?? 0)],
                [t("settings.quoteCache"), String(overview?.quoteCacheCount ?? 0)],
                [t("settings.alertStates"), String(overview?.alertStateCount ?? 0)],
                [t("settings.alertEvents"), String(overview?.alertEventCount ?? 0)],
                [t("settings.floatingWindows"), String(overview?.floatingWindowCount ?? 0)]
              ]}
            />
            <div className="settings-backup-actions">
              <ActionRow
                label={t("settings.exportBackup")}
                description={t("settings.exportBackupDescription")}
                buttonText={backupBusy ? t("settings.backupWorking") : t("settings.exportBackup")}
                disabled={backupBusy}
                onClick={() => void exportBackup()}
              />
              <ActionRow
                label={t("settings.importBackup")}
                description={t("settings.importBackupDescription")}
                buttonText={backupBusy ? t("settings.backupWorking") : t("settings.importBackup")}
                disabled={backupBusy}
                onClick={() => void selectBackupForImport()}
              />
            </div>
            {backupMessage ? <p className="settings-backup-message" role="status">{backupMessage}</p> : null}
          </SettingsPanel>
        ) : null}
        {section === "advanced" ? (
          <SettingsPanel title={t("settings.advanced")} description={t("settings.advancedDescription")}>
            <ToggleRow
              label={t("settings.enableCacheFallback")}
              checked={settings.enableCacheFallback}
              onChange={(checked) => updateSettings((current) => ({ ...current, enableCacheFallback: checked }))}
            />
            <NumberRow
              label={t("settings.staleAfter")}
              suffix="s"
              min={1}
              value={toSeconds(settings.staleAfterMs)}
              onChange={(value) => updateSettings((current) => ({ ...current, staleAfterMs: toMillis(value) }))}
            />
            <NumberRow
              label={t("settings.maxBatchSize")}
              min={1}
              value={settings.maxBatchSize}
              onChange={(value) => updateSettings((current) => ({ ...current, maxBatchSize: value }))}
            />
          </SettingsPanel>
        ) : null}
      </>
    );

  return (
    <main className="settings-window">
      <aside className="settings-sidebar">
        <div className="settings-title">
          <span className="app-logo settings-logo" aria-hidden="true"></span>
          <span>{t("settings.title")}</span>
        </div>
        {sections.map((item) => (
          <button
            key={item.id}
            className={section === item.id ? "settings-nav-item active" : "settings-nav-item"}
            type="button"
            onClick={() => setSection(item.id)}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </aside>
      <OverlayScrollbarsComponent
        element="section"
        className="settings-content"
        options={verticalOverlayScrollbarOptions}
        defer
      >
        <div className="settings-save-state">{saveStatusText}</div>
        {content}
      </OverlayScrollbarsComponent>
      <ConfirmDialog
        open={backupPath !== null && backupPreview !== null}
        title={t("settings.importBackupConfirmTitle")}
        message={backupPreview ? backupPreviewDescription(backupPreview, t) : ""}
        confirmText={backupBusy ? t("settings.backupWorking") : t("settings.importBackupConfirm")}
        destructive
        disabled={backupBusy}
        onCancel={() => {
          if (!backupBusy) {
            setBackupPath(null);
            setBackupPreview(null);
          }
        }}
        onConfirm={() => void confirmBackupImport()}
      />
    </main>
  );
}

function canUseTauriWindow(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}

function toSeconds(milliseconds: number): number {
  return Math.round(milliseconds / 1000);
}

function toMillis(seconds: number): number {
  return Math.max(0, Math.round(seconds * 1000));
}

function backupTimestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function backupPreviewDescription(preview: BackupPreview, t: ReturnType<typeof useI18n>["t"]): string {
  return t("settings.backupPreview", {
    version: preview.formatVersion,
    lanes: preview.counts.lanes,
    cards: preview.counts.cards,
    alerts: preview.counts.alerts,
    trades: preview.counts.trades,
    reviews: preview.counts.reviews,
    analysis: preview.counts.analysisReports + preview.counts.technicalAnalysisReports
  });
}

function SettingsPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="settings-panel">
      <header className="settings-panel-header">
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      <div className="settings-form">{children}</div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="settings-row">
      <div>
        <b>{label}</b>
        {description ? <p>{description}</p> : null}
      </div>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function ActionRow({
  label,
  description,
  buttonText,
  disabled = false,
  onClick
}: {
  label: string;
  description?: string;
  buttonText: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="settings-row">
      <div>
        <b>{label}</b>
        {description ? <p>{description}</p> : null}
      </div>
      <button className="settings-btn" type="button" onClick={onClick} disabled={disabled}>
        {buttonText}
      </button>
    </div>
  );
}

function NumberRow({
  label,
  value,
  min,
  step = 1,
  suffix,
  onChange
}: {
  label: string;
  value: number;
  min: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="settings-row">
      <b>{label}</b>
      <span className="settings-inline-control">
        <input
          type="number"
          min={min}
          step={step}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        {suffix ? <span>{suffix}</span> : null}
      </span>
    </label>
  );
}

function TextRow({
  label,
  description,
  value,
  placeholder,
  onChange
}: {
  label: string;
  description?: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="settings-row">
      <div>
        <b>{label}</b>
        {description ? <p>{description}</p> : null}
      </div>
      <input type="text" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function AiPromptEditor({
  label,
  description,
  prompt,
  saveText,
  restoreText,
  onSave,
  onRestore
}: {
  label: string;
  description: string;
  prompt: string;
  saveText: string;
  restoreText: string;
  onSave: (prompt: string) => void;
  onRestore: () => void;
}) {
  const [draft, setDraft] = useState(prompt);

  useEffect(() => setDraft(prompt), [prompt]);

  return (
    <section className="settings-prompt-editor">
      <div>
        <b>{label}</b>
        <p>{description}</p>
      </div>
      <textarea aria-label={label} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <div className="settings-actions-row">
        <button className="settings-btn" type="button" onClick={onRestore}>
          {restoreText}
        </button>
        <button className="settings-btn" type="button" onClick={() => onSave(draft)} disabled={!draft.trim() || draft === prompt}>
          {saveText}
        </button>
      </div>
    </section>
  );
}

export function AiModelRow({
  label,
  description,
  model,
  draft,
  placeholder,
  addText,
  removeText,
  onDraftChange,
  onAdd,
  onRemove
}: {
  label: string;
  description: string;
  model: string;
  draft: string;
  placeholder: string;
  addText: string;
  removeText: string;
  onDraftChange: (value: string) => void;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const configuredModel = model.trim();
  return (
    <div className="settings-row">
      <div>
        <b>{label}</b>
        <p>{description}</p>
      </div>
      {configuredModel ? (
        <div className="settings-inline-control settings-configured-model">
          <span title={configuredModel}>{configuredModel}</span>
          <button className="settings-btn" type="button" onClick={onRemove}>
            {removeText}
          </button>
        </div>
      ) : (
        <div className="settings-inline-control">
          <input
            type="text"
            aria-label={label}
            value={draft}
            placeholder={placeholder}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && draft.trim()) {
                onAdd();
              }
            }}
          />
          <button className="settings-btn" type="button" onClick={onAdd} disabled={!draft.trim()}>
            {addText}
          </button>
        </div>
      )}
    </div>
  );
}

function PasswordRow({
  label,
  description,
  value,
  placeholder,
  onChange
}: {
  label: string;
  description?: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="settings-row">
      <div>
        <b>{label}</b>
        {description ? <p>{description}</p> : null}
      </div>
      <input type="password" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function SelectRow({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="settings-row">
      <b>{label}</b>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function aiProviderStatusKey(status: AiProviderStatus["status"]): TranslationKey {
  if (status === "available") {
    return "settings.aiStatusAvailable";
  }
  if (status === "checking") {
    return "settings.aiStatusChecking";
  }
  if (status === "error") {
    return "settings.aiStatusError";
  }
  return "settings.aiStatusUnavailable";
}

function formatSettingsTime(iso: string | null): string {
  if (!iso) {
    return "--";
  }

  const timestamp = /^\d+$/.test(iso) ? Number(iso) : iso;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "--";
  }

  return date.toLocaleTimeString("zh-CN", { hour12: false });
}

function CheckboxGroup({
  label,
  values,
  options,
  onChange
}: {
  label: string;
  values: string[];
  options: Array<{ value: string; label: string }>;
  onChange: (values: string[]) => void;
}) {
  return (
    <div className="settings-row multi">
      <b>{label}</b>
      <div className="settings-check-list">
        {options.map((option) => (
          <label key={option.value}>
            <input
              type="checkbox"
              checked={values.includes(option.value)}
              onChange={(event) => {
                onChange(
                  event.target.checked
                    ? [...values, option.value]
                    : values.filter((value) => value !== option.value)
                );
              }}
            />
            {option.label}
          </label>
        ))}
      </div>
    </div>
  );
}

function ReadOnlyGrid({ items }: { items: Array<[string, string]> }) {
  return (
    <div className="settings-readonly-grid">
      {items.map(([label, value]) => (
        <div key={label} className="settings-readonly-row">
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}
