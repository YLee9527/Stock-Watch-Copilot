import { getCurrentWindow } from "@tauri-apps/api/window"
import type { MouseEvent } from "react"
import { useI18n } from "../services/i18n/useI18n"

type TitleBarProps = {
  currentTime: string
}

export function TitleBar({
  currentTime,
}: TitleBarProps) {
  const { t } = useI18n()

  function handleMouseDown(event: MouseEvent<HTMLElement>) {
    if (event.button !== 0) {
      return
    }

    event.preventDefault()
    void getCurrentWindow().startDragging()
  }

  return (
    <header className="titlebar" onMouseDown={handleMouseDown}>
      <div className="titlebar-content">
        <div className="traffic" aria-hidden="true"></div>
        <div className="app-title">
          <span className="app-logo" aria-hidden="true"></span>
          <span>{t("app.title")}</span>
        </div>
        <div className="status-cluster">
          <span className="pill" aria-label={t("titlebar.timeAria", { time: currentTime })}>{currentTime}</span>
        </div>
      </div>
    </header>
  )
}
