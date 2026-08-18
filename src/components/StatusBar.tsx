import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import type { MarketProviderId } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { horizontalOverlayScrollbarOptions } from "../services/scrollbars/overlayScrollbars";
import { formatTime } from "../utils/format";

type StatusBarProps = {
  requestedQuoteProviderId: MarketProviderId;
  effectiveQuoteProviderId: MarketProviderId;
  autoRefresh: boolean;
  refreshIntervalMs: number;
  lastUpdatedAt?: string;
  succeeded: number;
  failed: number;
  requested: number;
};

export function StatusBar({
  requestedQuoteProviderId,
  effectiveQuoteProviderId,
  autoRefresh,
  refreshIntervalMs,
  lastUpdatedAt,
  succeeded,
  failed,
  requested
}: StatusBarProps) {
  const { t } = useI18n();
  const marketStatus =
    effectiveQuoteProviderId === "mock"
      ? t("status.mock")
      : requestedQuoteProviderId === effectiveQuoteProviderId
        ? t("status.realtime")
        : t("status.degraded");

  return (
    <OverlayScrollbarsComponent
      element="footer"
      className="statusbar"
      options={horizontalOverlayScrollbarOptions}
      defer
    >
      <div className="status-left">
        <span>
          {t("status.autoRefresh")}
          <b className={autoRefresh ? "status-auto-on" : "status-auto-off"}>
            {autoRefresh ? t("status.autoRefreshOn", { seconds: refreshIntervalMs / 1000 }) : t("status.autoRefreshOff")}
          </b>
        </span>
        <span>
          {t("status.lastUpdated")}<b>{formatTime(lastUpdatedAt)}</b>
        </span>
      </div>
      <div className="status-right">
        <span>
          {t("status.success")}<b className="status-ok">{succeeded} / {requested}</b>
        </span>
        <span>{t("status.failed", { count: failed })}</span>
        <span>
          {t("status.marketStatus")}<b className="status-market">{marketStatus}</b>
        </span>
      </div>
    </OverlayScrollbarsComponent>
  );
}
