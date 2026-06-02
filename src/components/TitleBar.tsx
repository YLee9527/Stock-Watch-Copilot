type TitleBarProps = {
  sourceLabel: string;
  autoRefresh: boolean;
  currentTime: string;
};

export function TitleBar({ sourceLabel, autoRefresh, currentTime }: TitleBarProps) {
  return (
    <header className="titlebar">
      <div className="traffic" aria-hidden="true">
        <span className="traffic-dot red" />
        <span className="traffic-dot yellow" />
        <span className="traffic-dot green" />
      </div>
      <div className="app-title">
        <span className="app-mark">⌁</span>
        <span>Stock Watch Copilot</span>
      </div>
      <div className="status-cluster">
        <span className="pill">
          <span className="live-dot" />
          数据源 {sourceLabel}
        </span>
        <span className="pill">自动刷新 {autoRefresh ? "开启" : "关闭"}</span>
        <span className="pill">{currentTime}</span>
      </div>
    </header>
  );
}
