import { getCurrentWindow } from "@tauri-apps/api/window"
import type { MouseEvent } from "react"

type TitleBarProps = {
  sourceLabel: string
  autoRefresh: boolean
  currentTime: string
}

export function TitleBar({
  sourceLabel,
  autoRefresh,
  currentTime,
}: TitleBarProps) {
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
          <span className="app-mark">⌁</span>
          <span>Stock Watch Copilot</span>
        </div>
        <div className="status-cluster">
          <span className="pill">
            <span className="live-dot" />
            数据源 {sourceLabel}
          </span>
          <span className="pill">自动刷新 {autoRefresh ? '开启' : '关闭'}</span>
          <span className="pill">{currentTime}</span>
        </div>
      </div>
    </header>
  )
}
