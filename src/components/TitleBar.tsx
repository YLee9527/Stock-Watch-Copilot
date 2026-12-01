import { getCurrentWindow } from "@tauri-apps/api/window";
import { type MouseEvent as ReactMouseEvent } from "react";
import { HeaderIconButton } from "./HeaderIconButton";
import { useI18n } from "../services/i18n/useI18n";

type TitleBarProps = {
  workspace?: "board" | "split" | "agent" | "market";
  onWorkspace?: (mode: "board" | "agent" | "market") => void;
  currentTime: string;
  onOpenSettings: () => void;
  showAppIdentity?: boolean;
};

export function TitleBar({
  workspace,
  onWorkspace,
  currentTime,
  onOpenSettings,
  showAppIdentity = true
}: TitleBarProps) {
  const { t, language } = useI18n();
  function handleMouseDown(event: ReactMouseEvent<HTMLElement>) {
    if (event.button !== 0) {
      return;
    }
    if ((event.target as HTMLElement).closest("button")) {
      return;
    }
    event.preventDefault();
    void getCurrentWindow().startDragging();
  }

  return (
    <header className={`titlebar ${showAppIdentity ? "" : "native-titlebar"}`} onMouseDown={handleMouseDown}>
      <div className="titlebar-content">
        <div className="traffic" aria-hidden="true" />
        {showAppIdentity || onWorkspace ? (
          <div className="app-title">
            <span className="app-logo" aria-hidden="true" />
            <span>{t("app.title")}</span>
          </div>
        ) : <div className="titlebar-spacer" aria-hidden="true" />}
        <div className="status-cluster">
          {onWorkspace && (
            <nav className="workspace-switch" aria-label={language === "zh-CN" ? "主导航" : "Main navigation"}>
              <button aria-pressed={workspace === "board"} onClick={() => onWorkspace("board")}>
                {language === "zh-CN" ? "自选看板" : "Watchlist"}
              </button>
              <button aria-pressed={workspace === "market"} onClick={() => onWorkspace("market")}>
                {language === "zh-CN" ? "市场中心" : "A-share market"}
              </button>
              <button aria-pressed={workspace === "agent" || workspace === "split"} onClick={() => onWorkspace("agent")}>
                {language === "zh-CN" ? "Agent 工作台" : "Agent workspace"}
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
