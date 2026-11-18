import { getCurrentWindow } from "@tauri-apps/api/window";
import { type MouseEvent as ReactMouseEvent } from "react";
import { HeaderIconButton } from "./HeaderIconButton";
import { useI18n } from "../services/i18n/useI18n";
import type { EffectiveModels } from "../services/analysis/ModelProviderService";

type TitleBarProps = {
  workspace?: "board" | "split" | "agent" | "market";
  onWorkspace?: (mode: "board" | "agent" | "market") => void;
  currentTime: string;
  onOpenSettings: () => void;
  showAppIdentity?: boolean;
  effectiveModels?: EffectiveModels | null;
};

export function TitleBar({
  workspace,
  onWorkspace,
  currentTime,
  onOpenSettings,
  effectiveModels,
  showAppIdentity = true
}: TitleBarProps) {
  const { t, language } = useI18n();
  const scope = workspace === "market" ? "selection" : workspace === "agent" || workspace === "split" ? "agent" : "analysis";
  const zh = language === "zh-CN";
  const scopeLabel = scope === "selection" ? (zh ? "A 股选股" : "A-share selection")
    : scope === "agent" ? (zh ? "Agent 工作台" : "Agent workspace") : (zh ? "股票分析" : "Stock analysis");
  const model = effectiveModels?.[scope];
  const modelHint = `${scopeLabel} · ${model ? `${model.provider === "chatgpt" ? "ChatGPT" : "DeepSeek"} · ${model.model}` : effectiveModels ? (zh ? "未配置模型" : "No model configured") : (zh ? "模型未读取" : "Model unavailable to display")}`;
  function handleMouseDown(event: ReactMouseEvent<HTMLElement>) {
    if (event.button !== 0) {
      return;
    }

    if ((event.target as HTMLElement).closest("button, .titlebar-model")) {
      return;
    }

    event.preventDefault();
    void getCurrentWindow().startDragging();
  }

  return (
    <header className={`titlebar ${showAppIdentity ? "" : "native-titlebar"}`} onMouseDown={handleMouseDown}>
      <div className="titlebar-content">
        <div className="traffic" aria-hidden="true" />
        {showAppIdentity ? (
          <div className="app-title">
            <span className="app-logo" aria-hidden="true" />
            <span>{t("app.title")}</span>
          </div>
        ) : <div className="titlebar-spacer" aria-hidden="true" />}
        <div className="status-cluster">
          {onWorkspace && <span className="titlebar-model" role="img" aria-label={modelHint} title={modelHint}>
            {model?.provider === "deepseek" ? <img src="/model-logos/deepseek.svg" alt="" />
              : model?.provider === "chatgpt" ? <>
                <img className="titlebar-model-dark" src="/model-logos/chatgpt-dark.svg" alt="" />
                <img className="titlebar-model-light" src="/model-logos/chatgpt-light.svg" alt="" />
              </> : <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="6" y="6" width="12" height="12" rx="3" />
              <path d="M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3m-11-3 2 2 2-2-2-2z" />
            </svg>}
          </span>}
          {onWorkspace && (
            <nav className="workspace-switch">
              <button aria-pressed={workspace === "board"} onClick={() => onWorkspace("board")}>
                {language === "zh-CN" ? "股票看板" : "Watchlist"}
              </button>
              <button aria-pressed={workspace === "agent" || workspace === "split"} onClick={() => onWorkspace("agent")}>
                {language === "zh-CN" ? "Agent 工作台" : "Agent workspace"}
              </button>
              <button aria-pressed={workspace === "market"} onClick={() => onWorkspace("market")}>
                {language === "zh-CN" ? "A 股市场中心" : "A-share market"}
              </button>
            </nav>
          )}
          <span className="pill" aria-label={t("titlebar.timeAria", { time: currentTime })}>{currentTime}</span>
          <div className="header-shortcuts">
            <HeaderIconButton icon="settings" label={t("titlebar.openSettings")} onClick={onOpenSettings} />
          </div>
        </div>
      </div>
    </header>
  );
}
