import { AppUpdateSettings } from "./components/AppUpdateSettings";
import { Select } from "./components/Select";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import { ResearchRuntimeSettings } from "./components/ResearchRuntimeSettings";
import "./components/researchPlugins.css";
import { NotificationChannels, NotificationIcon } from "./components/NotificationChannels";
import { WeixinNotificationSettings } from "./components/WeixinNotificationSettings";
import { ResearchPluginSettings } from "./components/ResearchPluginSettings";
import { XueqiuSettings } from "./components/XueqiuSettings";
import { ModelApplicationSettings } from "./components/ModelPromptSettings";
import { LocalAiSettings } from "./components/LocalAiSettings";
import { ModelManager } from "./components/ModelManager";
import { HeaderIconButton } from "./components/HeaderIconButton";
import { DataStorageSettings } from "./components/DataStorageSettings";
import { ExternalDataSettings } from "./components/ExternalDataSettings";
import { createDefaultAppState } from "./data/defaultState";
import type { TranslationKey } from "./services/i18n/I18nService";
import { useI18n } from "./services/i18n/useI18n";
import { toProviderDescriptor } from "./services/market/MarketDataProvider";
import { marketProviderIcon } from "./services/market/providerDisplay";
import { ProviderRegistry } from "./services/market/ProviderRegistry";
import { getAutoRefreshMode } from "./services/market/tradingHours";
import { NotificationService, type NotificationPermissionStatus } from "./services/notifications/NotificationService";
import { applyThemePreference, type UiPreferences, type UiTheme } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import { verticalOverlayScrollbarOptions } from "./services/scrollbars/overlayScrollbars";
import {
  StorageService,
  type AutostartSyncStatus
} from "./services/storage/StorageService";
import type {
  AiAnalysisHorizon,
  AiAnalysisType,
  MarketProviderId,
  MarketProviderSettings
} from "./types/domain";

type SettingsSection = "general" | "market" | "notifications" | "appearance" | "models" | "local-ai" | "prompts" | "runtime" | "plugins" | "ai" | "storage" | "advanced" | "external-data";
type SaveStatus = "idle" | "saving" | "saved" | "error" | "refreshRequested" | "autostartSynced" | "autostartFailed";

const storage = new StorageService();
const notifications = new NotificationService();
const refreshIntervalOptions = [3000, 5000, 7000];
const sectionGroups: { label: [string, string]; items: { id: SettingsSection; labelKey: TranslationKey; path: string }[] }[] = [
  { label: ["偏好", "Preferences"], items: [
    { id: "general", labelKey: "settings.general", path: "M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-5 1v4" },
    { id: "notifications", labelKey: "settings.notifications", path: "M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20h4" },
    { id: "appearance", labelKey: "settings.appearance", path: "M12 3v2m0 14v2M3 12h2m14 0h2M6 6l1 1m10 10 1 1M6 18l1-1M17 7l1-1M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
  ] },
  { label: ["行情与研究", "Market & research"], items: [
    { id: "market", labelKey: "settings.market", path: "M4 4v16h16M7 15l4-5 4 2 5-6" },
    { id: "models", labelKey: "settings.models", path: "M7 7h10v10H7zM10 3v4m4-4v4m-4 10v4m4-4v4M3 10h4m-4 4h4m10-4h4m-4 4h4" },
    { id: "local-ai", labelKey: "settings.localAi", path: "M5 5h14v11H5zM9 20h6m-3-4v4M8 9h8m-8 3h5" },
    { id: "prompts", labelKey: "settings.prompts", path: "M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h5" },
    { id: "ai", labelKey: "settings.aiAnalysis", path: "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z" },
    { id: "runtime", labelKey: "runtime.title", path: "M4 5h16v14H4zM7 9l3 3-3 3m6 0h4" },
    { id: "plugins", labelKey: "plugins.title", path: "M8 3v5m8-5v5M6 8h12v3a6 6 0 0 1-12 0zm6 9v4" },
  ] },
  { label: ["数据与维护", "Data & maintenance"], items: [
    { id: "storage", labelKey: "settings.storage", path: "M4 7c0-4 16-4 16 0s-16 4-16 0v10c0 4 16 4 16 0V7M4 12c0 4 16 4 16 0" },
    { id: "external-data", labelKey: "settings.externalData", path: "M4 4h16v10H4zM8 20h8m-4-6v6M8 9h1m3 0h1m3 0h1" },
    { id: "advanced", labelKey: "settings.advanced", path: "M6 4v16m6-16v16m6-16v16M3 8h6m0 8h6m0-6h6" },
  ] },
];

import { OnboardingGuide } from "./components/OnboardingGuide";

export function SettingsWindow({ onBack, researchRunning = false }: { onBack: () => void; researchRunning?: boolean }) {
  const [showGuide, setShowGuide] = useState(false);
  const uiPreferences = useUiPreferences(storage);
  const { t } = useI18n(uiPreferences);
  const [section, setSection] = useState<SettingsSection>(() => window.location.hash === "#/settings/storage" ? "storage" : "general");
  const [search, setSearch] = useState("");
  const contentScroll = useRef<HTMLElement | null>(null);
  const languageIndex = uiPreferences.language === "en-US" ? 1 : 0;
  const label = (zh: string, en: string) => languageIndex ? en : zh;
  const query = search.trim().toLocaleLowerCase();
  const visibleGroups = sectionGroups.map(group => ({
    ...group,
    items: group.items.filter(item => [t(item.labelKey), ...group.label, item.id].some(value => value.toLocaleLowerCase().includes(query))),
  })).filter(group => group.items.length > 0);
  function openSection(next: SettingsSection) {
    setSection(next);
    if (contentScroll.current) contentScroll.current.scrollTop = 0;
  }
  const [settings, setSettings] = useState<MarketProviderSettings>(() => createDefaultAppState().settings);
  const [permission, setPermission] = useState<NotificationPermissionStatus>("unsupported");
  const [autostartStatus, setAutostartStatus] = useState<AutostartSyncStatus | null>(null);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const providers = useMemo(() => new ProviderRegistry().list().map(toProviderDescriptor).filter((provider) => provider.id !== "mock"), []);
  const quoteProviders = useMemo(() => providers.filter((provider) => provider.capability.supportsQuote), [providers]);
  const chartProviders = useMemo(() => providers.filter((provider) => provider.capability.supportsKLine), [providers]);

  useEffect(() => applyThemePreference(uiPreferences.theme), [uiPreferences.theme]);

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
      const [loadedPermission, loadedAutostartEnabled] = await Promise.allSettled([
        notifications.getPermissionStatus(),
        storage.readLaunchAtLoginRuntimeState()
      ]);
      if (cancelled) {
        return;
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
            <SettingsGroup title={label("应用更新", "Application updates")}>
              <AppUpdateSettings zh={languageIndex === 0} researchRunning={researchRunning} />
            </SettingsGroup>
            <SettingsGroup title={label("启动与引导", "Startup & guide")}>
              <ActionRow
                label={uiPreferences.language === "en-US" ? "Quick start guide" : "基本功能引导"}
                description={uiPreferences.language === "en-US" ? "Review watchlists, research, privacy and hanging cards." : "了解看板整理、研究工作台、隐私与悬挂卡片。"}
                buttonText={uiPreferences.language === "en-US" ? "View guide" : "查看引导"}
                onClick={() => setShowGuide(true)}
              />
              <ToggleRow
                label={t("settings.launchAtLogin")}
                description={autostartStatus === "failed" ? t("settings.launchAtLoginFailed") : t("settings.launchAtLoginDescription")}
                checked={settings.launchAtLoginEnabled}
                onChange={(checked) => updateSettings((current) => ({ ...current, launchAtLoginEnabled: checked }), { syncLaunchAtLogin: true })}
              />
            </SettingsGroup>
            <SettingsGroup title={label("行情刷新", "Quote refresh")}>
              <div className="settings-row settings-refresh-mode">
                <div>
                  <b id="settings-refresh-mode-label">{t("settings.autoRefresh")}</b>
                  <p id="settings-refresh-mode-description">{t("settings.autoRefreshDescription")}</p>
                </div>
                <div className="settings-refresh-segments" role="radiogroup" aria-labelledby="settings-refresh-mode-label" aria-describedby="settings-refresh-mode-description">
                  {([
                    ["off", t("settings.autoRefreshOff")],
                    ["on", t("settings.autoRefreshOn")],
                    ["smart", t("settings.autoRefreshSmart")],
                  ] as const).map(([mode, text]) => <label key={mode}>
                    <input type="radio" name="quote-refresh-mode" value={mode} checked={getAutoRefreshMode(settings) === mode}
                      onChange={() => updateSettings((current) => ({ ...current, autoRefreshMode: mode, autoRefreshEnabled: mode === "on" }))} />
                    <span>{text}</span>
                  </label>)}
                </div>
              </div>
              <SelectRow
                label={t("settings.refreshInterval")}
                value={String(settings.refreshIntervalMs)}
                onChange={(value) => updateSettings((current) => ({ ...current, refreshIntervalMs: Number(value) }))}
                options={refreshIntervalOptions.map((interval) => ({
                  value: String(interval),
                  label: `${interval / 1000}s`
                }))}
              />
              <ActionRow
                label={t("settings.refreshNow")}
                description={t("settings.refreshNowDescription")}
                buttonText={t("settings.refreshNow")}
                onClick={() => void requestRefresh()}
              />
            </SettingsGroup>
          </SettingsPanel>
        ) : null}
        {section === "market" ? (
          <SettingsPanel title={t("settings.market")} description={t("settings.marketDescription")}>
            <SettingsGroup title={label("实时报价", "Live quotes")}>
              <SelectRow
                label={t("settings.quoteProvider")}
                optionIcon={marketProviderIcon}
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
              <FallbackProviderRow
                label={t("settings.quoteFallbackProviders")}
                emptyLabel={label("未选择", "None selected")}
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
            </SettingsGroup>
            <SettingsGroup title={label("图表数据", "Chart data")}>
              <p className="settings-footnote">{label(
                "四个数据源均支持 A 股日 K、周 K 和月 K。腾讯财经或同花顺作为主源时，可选择新浪财经或东方财富作为分钟 K 备用源。",
                "All four sources provide daily, weekly, and monthly A-share candles. For minute candles, use Sina Finance or Eastmoney as a fallback when Tencent Finance or Tonghuashun is the primary source."
              )}</p>
              <SelectRow
                label={t("settings.chartProvider")}
                optionIcon={marketProviderIcon}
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
              <FallbackProviderRow
                label={t("settings.chartFallbackProviders")}
                emptyLabel={label("未选择", "None selected")}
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
            </SettingsGroup>
            <SettingsGroup title={label("网络", "Network")}>
              <NumberRow
                label={t("settings.requestTimeout")}
                suffix="s"
                min={1}
                value={toSeconds(settings.requestTimeoutMs)}
                onChange={(value) => updateSettings((current) => ({ ...current, requestTimeoutMs: toMillis(value) }))}
              />
            </SettingsGroup>
            <SettingsGroup title={label("雪球", "Xueqiu")} className="xueqiu-settings">
              <XueqiuSettings />
            </SettingsGroup>
          </SettingsPanel>
        ) : null}
        {section === "notifications" ? (
          <SettingsPanel title={t("settings.notifications")} description={t("settings.notificationsDescription")}>
            <NotificationChannels
              label={label("通知渠道", "Notification channels")}
              systemLabel={label("系统通知", "System notifications")}
              wechatLabel={label("微信通知", "WeChat notifications")}
              wechat={<WeixinNotificationSettings onManageConnection={() => openSection("plugins")} />}
              system={<>
                <section className="notification-card">
                  <div className="notification-channel-heading">
                    <span className="notification-channel-icon"><NotificationIcon channel="system" /></span>
                    <div className="notification-channel-summary">
                      <h2>{label("系统通知权限", "System notification permission")}</h2>
                      <p>{label("通过设备的通知中心接收提醒。", "Receive alerts in your device’s notification center.")}</p>
                    </div>
                    <span className="notification-status" data-ready={permission === "granted"}>
                      {permission === "granted"
                        ? t("settings.permissionGranted")
                        : permission === "unsupported"
                          ? t("settings.permissionUnsupported")
                          : t("settings.permissionDenied")}
                    </span>
                    {permission === "not_granted" &&
                      <button className="settings-btn" type="button" onClick={() => void enableNotifications()}>
                        {t("settings.requestPermission")}
                      </button>}
                  </div>
                  <div className="notification-card-body notification-divided">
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
                  </div>
                </section>
                <SettingsGroup title={label("提醒项目", "Alert types")}>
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
                  <ToggleRow
                    label={t("settings.notifyTaskCompleted")}
                    description={t("settings.notifyTaskCompletedDescription")}
                    checked={settings.notifyTaskCompletedEnabled}
                    onChange={(checked) => updateSettings((current) => ({ ...current, notifyTaskCompletedEnabled: checked }))}
                  />
                </SettingsGroup>
                <SettingsGroup title={label("价格提醒参数", "Price alert rules")}>
                  <NumberRow
                    label={t("settings.cooldown")}
                    suffix="s"
                    min={60}
                    value={toSeconds(settings.notificationCooldownMs)}
                    onChange={(value) => updateSettings((current) => ({ ...current, notificationCooldownMs: toMillis(value) }))}
                  />
                  <NumberRow
                    label={t("settings.nearThreshold")}
                    suffix="%"
                    min={0.1}
                    step={0.1}
                    value={Number((settings.nearPriceThreshold * 100).toPrecision(15))}
                    onChange={(value) => updateSettings((current) => ({ ...current, nearPriceThreshold: value / 100 }))}
                  />
                </SettingsGroup>
              </>}
            />
          </SettingsPanel>
        ) : null}
        {section === "appearance" ? (
          <SettingsPanel title={t("settings.appearance")} description={t("settings.appearanceDescription")}>
            <SettingsGroup title={label("界面", "Interface")}>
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
            </SettingsGroup>
          </SettingsPanel>
        ) : null}
        {section === "models" ? (
          <SettingsPanel title={t("settings.models")} description={t("settings.modelsDescription")}>
            <ModelManager onChanged={async () => setSettings(await storage.loadAppSettings())} />
          </SettingsPanel>
        ) : null}
        {section === "local-ai" ? (
          <SettingsPanel title={t("settings.localAi")} description={label("按需下载模型，在本机生成研究标题、识别报告和提取微信摘要。", "Download a model for research titles, report recognition and WeChat summaries.")}>
            <LocalAiSettings zh={languageIndex === 0} />
          </SettingsPanel>
        ) : null}
        {section === "prompts" ? (
          <SettingsPanel title={t("settings.prompts")} description={label("按功能选择模型来源、查看和编辑提示词。", "Choose model sources and edit prompts by feature.")}>
            <ModelApplicationSettings zh={languageIndex === 0} onCloudAnalysisSaved={(key, prompt) => {
              const field = key === "stockAnalysis" ? "aiAnalysisPrompt" : "technicalAiPrompt";
              setSettings(current => ({ ...current, [field]: prompt }));
            }} />
          </SettingsPanel>
        ) : null}
        {section === "runtime" ? (
          <SettingsPanel title={t("runtime.title")} description={t("runtime.description")}>
            <ResearchRuntimeSettings />
          </SettingsPanel>
        ) : null}
        {section === "plugins" ? (
          <SettingsPanel title={t("plugins.title")} description={t("plugins.description")}>
            <ResearchPluginSettings />
          </SettingsPanel>
        ) : null}
        {section === "ai" ? (
          <SettingsPanel title={t("settings.aiAnalysis")} description={t("settings.aiAnalysisDescription")}>
            <SettingsGroup title={label("分析偏好", "Analysis preferences")}>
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
            </SettingsGroup>
          </SettingsPanel>
        ) : null}
        {section === "storage" ? (
          <SettingsPanel title={t("settings.storage")} description={t("settings.storageDescription")}>
            <DataStorageSettings storage={storage} uiPreferences={uiPreferences}
              onImported={async () => setSettings(await storage.loadAppSettings())} />
          </SettingsPanel>
        ) : null}
        {section === "external-data" ? (
          <SettingsPanel title={t("settings.externalData")} description={t("settings.externalDataDescription")}>
            <ExternalDataSettings english={languageIndex === 1} />
          </SettingsPanel>
        ) : null}
        {section === "advanced" ? (
          <SettingsPanel title={t("settings.advanced")} description={t("settings.advancedDescription")}>
            <SettingsGroup title={label("缓存与请求", "Cache & requests")}>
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
            </SettingsGroup>
          </SettingsPanel>
        ) : null}
      </>
    );

  return (
    <main className={`settings-window${isTauri() ? " settings-native-overlay" : ""}`}>
      {showGuide && <OnboardingGuide language={uiPreferences.language ?? "zh-CN"} onFinish={() => setShowGuide(false)} />}
      <aside className="settings-sidebar">
        <div className="settings-title">
          <HeaderIconButton icon="back" label={uiPreferences.language === "en-US" ? "Back to previous page" : "返回上一页"} onClick={onBack} autoFocus />
          <span>{t("settings.title")}</span>
        </div>
        <form className="settings-search" role="search" onSubmit={event => {
          event.preventDefault();
          const first = visibleGroups[0]?.items[0];
          if (first) openSection(first.id);
        }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 16l4 4m-2-9a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z" /></svg>
          <input type="search" aria-label={label("搜索设置分类", "Search settings categories")} placeholder={label("搜索分类", "Search categories")} value={search} onChange={event => setSearch(event.target.value)} />
        </form>
        <nav className="settings-nav" aria-label={label("设置分类", "Settings categories")}>
          {visibleGroups.map(group => <section className="settings-nav-group" key={group.label[0]} aria-label={group.label[languageIndex]}>
            <h2>{group.label[languageIndex]}</h2>
            {group.items.map(item => <button key={item.id} className={`settings-nav-item${section === item.id ? " active" : ""}`}
              type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => openSection(item.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.path} /></svg>
              <span>{t(item.labelKey)}</span>
            </button>)}
          </section>)}
          {!visibleGroups.length && <p className="settings-no-results" role="status">{label("没有匹配的分类", "No matching categories")}</p>}
        </nav>
      </aside>
      <OverlayScrollbarsComponent
        element="section"
        className="settings-content"
        options={verticalOverlayScrollbarOptions}
        defer
        events={{ initialized: instance => { contentScroll.current = instance.elements().viewport; } }}
      >
        <div className="settings-content-inner">
          {saveStatusText && <div className="settings-save-state" role="status">{saveStatusText}</div>}
          {content}
        </div>
      </OverlayScrollbarsComponent>
    </main>
  );
}

function toSeconds(milliseconds: number): number {
  return Math.round(milliseconds / 1000);
}

function toMillis(seconds: number): number {
  return Math.max(0, Math.round(seconds * 1000));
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

function SettingsGroup({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return <section className={className ? `settings-group ${className}` : "settings-group"} aria-label={title}>
    <h2>{title}</h2>
    <div className="settings-group-card">{children}</div>
  </section>;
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
      <input className="settings-switch" type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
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

function SelectRow({
  label,
  value,
  options,
  onChange,
  optionIcon
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  optionIcon?: (value: string) => string | undefined;
}) {
  return (
    <label className="settings-row">
      <b>{label}</b>
      <Select optionIcon={optionIcon} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </label>
  );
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

function FallbackProviderRow({
  label, emptyLabel, values, options, onChange
}: {
  label: string;
  emptyLabel: string;
  values: string[];
  options: Array<{ value: string; label: string }>;
  onChange: (values: string[]) => void;
}) {
  return (
    <label className="settings-row">
      <b>{label}</b>
      <Select selectedValues={values} onValuesChange={onChange} emptyLabel={emptyLabel} optionIcon={marketProviderIcon}>
        {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </Select>
    </label>
  );
}
