import { Select } from "./components/Select";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createDefaultAppState } from "./data/defaultState";
import { toProviderDescriptor } from "./services/market/MarketDataProvider";
import { ProviderRegistry } from "./services/market/ProviderRegistry";
import { NotificationService, type NotificationPermissionStatus } from "./services/notifications/NotificationService";
import { StorageService, type StorageOverview, type UiPreferences } from "./services/storage/StorageService";
import type { MarketProviderId, MarketProviderSettings } from "./types/domain";

type SettingsSection = "general" | "market" | "notifications" | "appearance" | "storage" | "advanced";

const storage = new StorageService();
const notifications = new NotificationService();
const sections: Array<{ id: SettingsSection; label: string }> = [
  { id: "general", label: "General" },
  { id: "market", label: "Market Data" },
  { id: "notifications", label: "Notifications" },
  { id: "appearance", label: "Appearance" },
  { id: "storage", label: "Data & Storage" },
  { id: "advanced", label: "Advanced" }
];

export function SettingsWindow() {
  const [section, setSection] = useState<SettingsSection>("general");
  const [settings, setSettings] = useState<MarketProviderSettings>(() => createDefaultAppState().settings);
  const [uiPreferences, setUiPreferences] = useState<UiPreferences>(() => storage.loadUiPreferences());
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [permission, setPermission] = useState<NotificationPermissionStatus>("unsupported");
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [saveStatus, setSaveStatus] = useState("");
  const providers = useMemo(() => new ProviderRegistry().list().map(toProviderDescriptor), []);

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      try {
        const [loadedSettings, loadedOverview, loadedPermission] = await Promise.all([
          storage.loadAppSettings(),
          storage.loadStorageOverview(),
          notifications.getPermissionStatus()
        ]);
        if (cancelled) {
          return;
        }

        setSettings(loadedSettings);
        setOverview(loadedOverview);
        setPermission(loadedPermission);
        setLoadStatus("ready");
      } catch {
        if (!cancelled) {
          setLoadStatus("error");
        }
      }
    }

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, []);

  function updateSettings(updater: (current: MarketProviderSettings) => MarketProviderSettings) {
    setSettings((current) => {
      const next = updater(current);
      void persistSettings(next);
      return next;
    });
  }

  async function persistSettings(next: MarketProviderSettings) {
    setSaveStatus("保存中...");
    try {
      const saved = await storage.saveAppSettings(next);
      setSettings(saved);
      setSaveStatus("已保存");
    } catch {
      setSaveStatus("保存失败");
    }
  }

  function updateUiPreferences(next: UiPreferences) {
    setUiPreferences(next);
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

  const content =
    loadStatus === "loading" ? (
      <div className="settings-loading">正在加载设置...</div>
    ) : loadStatus === "error" ? (
      <div className="settings-loading error">设置加载失败</div>
    ) : (
      <>
        {section === "general" ? (
          <SettingsPanel title="General" description="应用刷新行为。">
            <ToggleRow
              label="自动刷新"
              description="控制主窗口是否按间隔刷新行情。"
              checked={settings.autoRefreshEnabled}
              onChange={(checked) => updateSettings((current) => ({ ...current, autoRefreshEnabled: checked }))}
            />
            <NumberRow
              label="刷新间隔"
              suffix="ms"
              min={1000}
              value={settings.refreshIntervalMs}
              onChange={(value) => updateSettings((current) => ({ ...current, refreshIntervalMs: value }))}
            />
          </SettingsPanel>
        ) : null}
        {section === "market" ? (
          <SettingsPanel title="Market Data" description="行情源与请求策略。">
            <SelectRow
              label="当前行情源"
              value={settings.quoteProviderId}
              onChange={(value) =>
                updateSettings((current) => ({ ...current, quoteProviderId: value as MarketProviderId }))
              }
              options={providers.map((provider) => ({ value: provider.id, label: provider.name }))}
            />
            <CheckboxGroup
              label="备用行情源"
              values={settings.quoteFallbackProviderIds}
              options={providers.map((provider) => ({ value: provider.id, label: provider.name }))}
              onChange={(values) =>
                updateSettings((current) => ({ ...current, quoteFallbackProviderIds: values as MarketProviderId[] }))
              }
            />
            <NumberRow
              label="请求超时"
              suffix="ms"
              min={1000}
              value={settings.requestTimeoutMs}
              onChange={(value) => updateSettings((current) => ({ ...current, requestTimeoutMs: value }))}
            />
          </SettingsPanel>
        ) : null}
        {section === "notifications" ? (
          <SettingsPanel title="Notifications" description="计划价接近提醒。">
            <div className="settings-row">
              <div>
                <b>通知权限</b>
                <p>{permission === "granted" ? "已授权" : permission === "unsupported" ? "当前环境不可用" : "未授权"}</p>
              </div>
              <button className="settings-btn" type="button" onClick={() => void enableNotifications()}>
                请求权限并开启
              </button>
            </div>
            <ToggleRow
              label="系统通知"
              description="默认关闭；关闭后 badge 和菜单栏摘要仍正常更新。"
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
              label="接近买入价通知"
              checked={settings.notifyNearBuyEnabled}
              onChange={(checked) => updateSettings((current) => ({ ...current, notifyNearBuyEnabled: checked }))}
            />
            <ToggleRow
              label="接近卖出价通知"
              checked={settings.notifyNearSellEnabled}
              onChange={(checked) => updateSettings((current) => ({ ...current, notifyNearSellEnabled: checked }))}
            />
            <NumberRow
              label="通知冷却时间"
              suffix="ms"
              min={60000}
              value={settings.notificationCooldownMs}
              onChange={(value) => updateSettings((current) => ({ ...current, notificationCooldownMs: value }))}
            />
            <NumberRow
              label="接近价阈值"
              suffix="ratio"
              min={0.001}
              step={0.001}
              value={settings.nearPriceThreshold}
              onChange={(value) => updateSettings((current) => ({ ...current, nearPriceThreshold: value }))}
            />
          </SettingsPanel>
        ) : null}
        {section === "appearance" ? (
          <SettingsPanel title="Appearance" description="轻量 UI 偏好，仅保存到 localStorage。">
            <SelectRow
              label="Theme"
              value={uiPreferences.theme ?? "dark"}
              onChange={(theme) => updateUiPreferences({ ...uiPreferences, theme })}
              options={[
                { value: "dark", label: "Dark" },
                { value: "system", label: "System" }
              ]}
            />
            <ToggleRow
              label="Compact Card Mode"
              checked={Boolean(uiPreferences.compactCardMode)}
              onChange={(checked) => updateUiPreferences({ ...uiPreferences, compactCardMode: checked })}
            />
          </SettingsPanel>
        ) : null}
        {section === "storage" ? (
          <SettingsPanel title="Data & Storage" description="当前持久化来源概览。">
            <ReadOnlyGrid
              items={[
                ["Business data", "SQLite"],
                ["UI preferences", "localStorage"],
                ["Lanes", String(overview?.laneCount ?? 0)],
                ["Cards", String(overview?.cardCount ?? 0)],
                ["Quote cache", String(overview?.quoteCacheCount ?? 0)],
                ["Alert states", String(overview?.alertStateCount ?? 0)],
                ["Alert events", String(overview?.alertEventCount ?? 0)]
              ]}
            />
          </SettingsPanel>
        ) : null}
        {section === "advanced" ? (
          <SettingsPanel title="Advanced" description="Provider fallback 和 cache 策略。">
            <ToggleRow
              label="Enable Fallback"
              checked={settings.enableQuoteFallback}
              onChange={(checked) => updateSettings((current) => ({ ...current, enableQuoteFallback: checked }))}
            />
            <ToggleRow
              label="Enable Cache Fallback"
              checked={settings.enableCacheFallback}
              onChange={(checked) => updateSettings((current) => ({ ...current, enableCacheFallback: checked }))}
            />
            <NumberRow
              label="Stale After"
              suffix="ms"
              min={1000}
              value={settings.staleAfterMs}
              onChange={(value) => updateSettings((current) => ({ ...current, staleAfterMs: value }))}
            />
            <NumberRow
              label="Max Batch Size"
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
        <div className="settings-title">Settings</div>
        {sections.map((item) => (
          <button
            key={item.id}
            className={section === item.id ? "settings-nav-item active" : "settings-nav-item"}
            type="button"
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </aside>
      <section className="settings-content">
        <div className="settings-save-state">{saveStatus}</div>
        {content}
      </section>
    </main>
  );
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
      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </label>
  );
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
