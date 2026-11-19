import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import type { MarketProviderId } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { horizontalOverlayScrollbarOptions } from "../services/scrollbars/overlayScrollbars";
import { formatTime } from "../utils/format";
import type { EffectiveModels } from "../services/analysis/ModelProviderService";

type StatusBarProps = {
  workspace: "board" | "split" | "agent" | "market";
  effectiveModels: EffectiveModels | null;
  requestedQuoteProviderId: MarketProviderId;
  effectiveQuoteProviderId: MarketProviderId;
  autoRefresh: boolean;
  refreshIntervalMs: number;
  lastUpdatedAt?: string;
  succeeded: number;
  failed: number;
  requested: number;
};

export function StatusBar({
  workspace,
  effectiveModels,
  requestedQuoteProviderId,
  effectiveQuoteProviderId,
  autoRefresh,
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
        <span>
          {t("status.autoRefresh")}
          <b className={autoRefresh ? "status-auto-on" : "status-auto-off"}>
            {autoRefresh ? t("status.autoRefreshOn", { seconds: refreshIntervalMs / 1000 }) : t("status.autoRefreshOff")}
          </b>
        </span>
        <span>
          {t("status.lastUpdated")}<b>{formatTime(lastUpdatedAt)}</b>
        </span>
      </div>
      <div className="status-right">
        <span className="statusbar-model">
          <span className="statusbar-model-icon" aria-hidden="true">
            {model?.provider === "deepseek" ? <img src="/model-logos/deepseek.svg" alt="" />
              : model?.provider === "chatgpt" ? <>
                <img className="statusbar-model-dark" src="/model-logos/chatgpt-dark.svg" alt="" />
                <img className="statusbar-model-light" src="/model-logos/chatgpt-light.svg" alt="" />
              </> : <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="6" y="6" width="12" height="12" rx="3" />
              <path d="M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3m-11-3 2 2 2-2-2-2z" />
            </svg>}
          </span>
          <span>{modelName}</span>
        </span>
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
