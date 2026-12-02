import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import type { AutoRefreshMode, MarketProviderId } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { horizontalOverlayScrollbarOptions } from "../services/scrollbars/overlayScrollbars";
import { HeaderIconButton } from "./HeaderIconButton";
import { formatTime } from "../utils/format";
import type { EffectiveModels } from "../services/analysis/ModelProviderService";

type StatusModel = {
  provider: "local" | "deepseek" | "chatgpt";
  model: string;
};

export type ModelActivity = {
  revision: number;
  localModel: string | null;
  running: StatusModel[];
};

type StatusBarProps = {
  workspace: "board" | "split" | "agent" | "market";
  effectiveModels: EffectiveModels | null;
  modelActivity?: ModelActivity;
  requestedQuoteProviderId: MarketProviderId;
  effectiveQuoteProviderId: MarketProviderId;
  onExitZen?: () => void;
  zenPending?: boolean;
  autoRefresh: boolean;
  autoRefreshMode?: AutoRefreshMode;
  refreshIntervalMs: number;
  lastUpdatedAt?: string;
  succeeded: number;
  failed: number;
  requested: number;
};

export function StatusBar({
  workspace,
  effectiveModels,
  modelActivity,
  requestedQuoteProviderId,
  effectiveQuoteProviderId,
  onExitZen,
  zenPending,
  autoRefresh,
  autoRefreshMode,
  refreshIntervalMs,
  lastUpdatedAt,
  succeeded,
  failed,
  requested
}: StatusBarProps) {
  const { t, language } = useI18n();
  const scope = workspace === "market" ? "selection" : workspace === "board" ? "analysis" : "agent";
  const model = effectiveModels?.[scope];
  const modelName = model?.model ?? (effectiveModels
    ? (language === "zh-CN" ? "未配置模型" : "No model configured")
    : (language === "zh-CN" ? "模型未读取" : "Model not loaded"));

  const localModel = modelActivity?.localModel;
  const running = modelActivity?.running ?? [];
  const models: StatusModel[] = [
    ...(localModel ? [{ provider: "local" as const, model: localModel }] : []),
    ...(model ? [model] : []),
  ];
  const sameModel = (a: StatusModel, b: StatusModel) => a.provider === b.provider && a.model === b.model;
  for (const active of running) {
    if (!models.some(candidate => sameModel(candidate, active))) models.push(active);
  }
  const zh = language === "zh-CN";

  const marketStatus =
    effectiveQuoteProviderId === "mock"
      ? t("status.mock")
      : requestedQuoteProviderId === effectiveQuoteProviderId
        ? t("status.realtime")
        : t("status.degraded");

  return (
    <OverlayScrollbarsComponent
      element="footer"
      className="statusbar"
      options={horizontalOverlayScrollbarOptions}
      defer
    >
      <div className="status-left">
        {onExitZen && <HeaderIconButton icon="back" className="zen-exit" label={t("zen.exit")} onClick={onExitZen} autoFocus disabled={zenPending} />}
        <span>
          {t("status.autoRefresh")}
          <b className={autoRefresh ? "status-auto-on" : "status-auto-off"}>
            {autoRefresh
              ? t(autoRefreshMode === "smart" ? "status.autoRefreshSmartOn" : "status.autoRefreshOn", { seconds: refreshIntervalMs / 1000 })
              : t(autoRefreshMode === "smart" ? "status.autoRefreshSmartPaused" : "status.autoRefreshOff")}
          </b>
        </span>
        <span>
          {t("status.lastUpdated")}<b>{formatTime(lastUpdatedAt)}</b>
        </span>
      </div>
      <div className="status-right">
        {models.length ? models.map(item => (
          <ModelBadge
            key={`${item.provider}:${item.model}`}
            provider={item.provider}
            model={item.model}
            running={running.some(active => sameModel(item, active))}
            zh={zh}
          />
        )) : <ModelBadge model={modelName} zh={zh} />}
        <span>
          {t("status.success")}<b className="status-ok">{succeeded} / {requested}</b>
        </span>
        <span>{t("status.failed", { count: failed })}</span>
        <span>
          {t("status.marketStatus")}<b className="status-market">{marketStatus}</b>
        </span>
      </div>
    </OverlayScrollbarsComponent>
  );
}


function ModelBadge({ provider, model, running = false, zh }: {
  provider?: StatusModel["provider"];
  model: string;
  running?: boolean;
  zh: boolean;
}) {
  const local = provider === "local";
  const localLabel = zh ? "内置模型" : "Local model";
  return (
    <span className="statusbar-model" data-running={running || undefined} title={local ? localLabel : undefined}>
      <span className={`statusbar-model-icon${local ? " statusbar-model-local" : ""}`} aria-hidden="true">
        {provider === "deepseek" ? <img src="/model-logos/deepseek.svg" alt="" />
          : provider === "chatgpt" ? <>
            <img className="statusbar-model-dark" src="/model-logos/chatgpt-dark.svg" alt="" />
            <img className="statusbar-model-light" src="/model-logos/chatgpt-light.svg" alt="" />
          </> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="6" y="6" width="12" height="12" rx="3" />
            <path d="M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3m-11-3 2 2 2-2-2-2z" />
          </svg>}
      </span>
      {local && <span className="statusbar-model-kind">{localLabel}</span>}
      <span>{model}</span>
      {running && <span className="statusbar-model-announcement">{zh ? "正在运行" : "Running"}</span>}
    </span>
  );
}
