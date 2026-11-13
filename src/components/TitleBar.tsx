import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useI18n } from "../services/i18n/useI18n";

type TitleBarProps = {
  workspace?: "board" | "split" | "agent";
  onWorkspace?: (mode: "board" | "agent") => void;
  currentTime: string;
  onRefresh: () => void;
  onShowFloating: () => void;
  onOpenMarket: () => void;
  onOpenAnalysis: () => void;
  onOpenSettings: () => void;
  showAppIdentity?: boolean;
};

export function TitleBar({
  workspace,
  onWorkspace,
  currentTime,
  onRefresh,
  onShowFloating,
  onOpenMarket,
  onOpenAnalysis,
  onOpenSettings,
  showAppIdentity = true
}: TitleBarProps) {
  const { t, language } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    function closeMenu(event: globalThis.MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && menuRef.current?.contains(event.target as Node)) return;
      setMenuOpen(false);
    }

    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeMenu);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeMenu);
    };
  }, [menuOpen]);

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

  function run(action: () => void) {
    setMenuOpen(false);
    action();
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
          <div className="titlebar-menu-wrap" ref={menuRef}>
            <button
              className="titlebar-menu-trigger"
              type="button"
              aria-label={t("titlebar.more")}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span aria-hidden="true">•••</span>
            </button>
            {menuOpen ? (
              <div className="context-menu titlebar-menu" role="menu" aria-label={t("titlebar.more")}>
                <button className="menu-item" type="button" role="menuitem" onClick={() => run(onRefresh)}>{t("titlebar.refresh")}</button>
                <button className="menu-item" type="button" role="menuitem" onClick={() => run(onShowFloating)}>{t("titlebar.showFloating")}</button>
                <button className="menu-item" type="button" role="menuitem" onClick={() => run(onOpenMarket)}>{t("titlebar.openMarket")}</button>
                <button className="menu-item" type="button" role="menuitem" onClick={() => run(onOpenAnalysis)}>{t("titlebar.openAnalysis")}</button>
                <div className="menu-separator" role="separator" />
                <button className="menu-item" type="button" role="menuitem" onClick={() => run(onOpenSettings)}>{t("titlebar.openSettings")}</button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
