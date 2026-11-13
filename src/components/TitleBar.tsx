import { getCurrentWindow } from "@tauri-apps/api/window";
import { type MouseEvent as ReactMouseEvent } from "react";
import { HeaderIconButton } from "./HeaderIconButton";
import { useI18n } from "../services/i18n/useI18n";

type TitleBarProps = {
  workspace?: "board" | "split" | "agent";
  onWorkspace?: (mode: "board" | "agent") => void;
  currentTime: string;
  onShowFloating: () => void;
  onOpenMarket: () => void;
  onOpenSettings: () => void;
  showAppIdentity?: boolean;
};

export function TitleBar({
  workspace,
  onWorkspace,
  currentTime,
  onShowFloating,
  onOpenMarket,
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
        {showAppIdentity ? (
          <div className="app-title">
            <span className="app-logo" aria-hidden="true" />
            <span>{t("app.title")}</span>
          </div>
        ) : <div className="titlebar-spacer" aria-hidden="true" />}
        <div className="status-cluster">
          {onWorkspace && (
            <nav className="workspace-switch">
              <button aria-pressed={workspace === "board"} onClick={() => onWorkspace("board")}>
                {language === "zh-CN" ? "股票看板" : "Watchlist"}
              </button>
              <button aria-pressed={workspace === "agent"} onClick={() => onWorkspace("agent")}>
                {language === "zh-CN" ? "Agent 工作台" : "Agent workspace"}
              </button>
            </nav>
          )}
          <span className="pill" aria-label={t("titlebar.timeAria", { time: currentTime })}>{currentTime}</span>
          <div className="header-shortcuts">
            <HeaderIconButton icon="floating" label={t("titlebar.showFloating")} onClick={onShowFloating} />
            <HeaderIconButton icon="market" label={t("titlebar.openMarket")} onClick={onOpenMarket} />
            <HeaderIconButton icon="settings" label={t("titlebar.openSettings")} onClick={onOpenSettings} />
          </div>
        </div>
      </div>
    </header>
  );
}
