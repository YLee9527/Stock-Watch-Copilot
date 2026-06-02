import type { MarketProviderDescriptor, MarketProviderId } from "../types/domain";

type ToolbarProps = {
  query: string;
  providers: MarketProviderDescriptor[];
  activeProviderId: MarketProviderId;
  autoRefresh: boolean;
  refreshIntervalMs: number;
  onQueryChange: (value: string) => void;
  onCreateLane: () => void;
  onProviderChange: (providerId: MarketProviderId) => void;
  onAutoRefreshToggle: () => void;
  onIntervalChange: (value: number) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
};

const intervals = [3000, 5000, 10000];

export function Toolbar({
  query,
  providers,
  activeProviderId,
  autoRefresh,
  refreshIntervalMs,
  onQueryChange,
  onCreateLane,
  onProviderChange,
  onAutoRefreshToggle,
  onIntervalChange,
  onRefresh,
  onOpenSettings
}: ToolbarProps) {
  return (
    <section className="toolbar" aria-label="Stock board tools">
      <label className="search">
        <input
          value={query}
          type="search"
          placeholder="搜索股票 / 代码"
          autoComplete="off"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </label>
      <button className="primary-btn" type="button" onClick={onCreateLane}>
        + 新增卡片栏
      </button>
      <select
        className="select"
        aria-label="行情数据源"
        value={activeProviderId}
        onChange={(event) => onProviderChange(event.target.value as MarketProviderId)}
      >
        {providers.map((provider) => (
          <option key={provider.id} value={provider.id}>
            {provider.name}
          </option>
        ))}
      </select>
      <button className="switch" type="button" aria-pressed={autoRefresh} onClick={onAutoRefreshToggle}>
        <span className={autoRefresh ? "switch-knob on" : "switch-knob"} aria-hidden="true" />
        自动刷新
      </button>
      <select
        className="select narrow"
        aria-label="刷新频率"
        value={refreshIntervalMs}
        onChange={(event) => onIntervalChange(Number(event.target.value))}
      >
        {intervals.map((interval) => (
          <option key={interval} value={interval}>
            {interval / 1000}s
          </option>
        ))}
      </select>
      <button className="icon-btn" type="button" aria-label="手动刷新" onClick={onRefresh}>
        ↻
      </button>
      <button className="icon-btn" type="button" aria-label="打开设置" onClick={onOpenSettings}>
        ⚙
      </button>
    </section>
  );
}
