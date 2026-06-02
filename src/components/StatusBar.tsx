import type { MarketProviderId } from "../types/domain";
import { formatTime } from "../utils/format";

type StatusBarProps = {
  activeProviderId: MarketProviderId;
  effectiveProviderId: MarketProviderId;
  autoRefresh: boolean;
  refreshIntervalMs: number;
  lastUpdatedAt?: string;
  succeeded: number;
  failed: number;
  requested: number;
};

export function StatusBar({
  activeProviderId,
  effectiveProviderId,
  autoRefresh,
  refreshIntervalMs,
  lastUpdatedAt,
  succeeded,
  failed,
  requested
}: StatusBarProps) {
  const sourceText =
    activeProviderId === effectiveProviderId
      ? activeProviderId
      : `${activeProviderId}，备用源 ${effectiveProviderId}`;
  const marketStatus = effectiveProviderId === "mock" ? "模拟" : activeProviderId === effectiveProviderId ? "实时" : "降级";

  return (
    <footer className="statusbar">
      <div className="status-left">
        <span>数据源：{sourceText}</span>
        <span>
          自动刷新：<b className="status-ok">{autoRefresh ? "开启" : "关闭"}</b>
        </span>
        <span>刷新频率：{refreshIntervalMs / 1000} 秒</span>
        <span>
          上次更新：<b>{formatTime(lastUpdatedAt)}</b>
        </span>
      </div>
      <div className="status-right">
        <span>
          成功：<b className="status-ok">{succeeded} / {requested}</b>
        </span>
        <span>失败：{failed}</span>
        <span>
          市场状态：<b className="status-market">{marketStatus}</b>
        </span>
      </div>
    </footer>
  );
}
