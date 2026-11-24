import { useEffect } from "react";

export function useInformationAutoRefresh(
  refresh: () => void,
  autoRefresh: boolean,
  active: boolean,
  refreshIntervalMs: number
) {
  useEffect(() => {
    if (!autoRefresh || !active) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, refreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [active, autoRefresh, refreshIntervalMs, refresh]);
}
