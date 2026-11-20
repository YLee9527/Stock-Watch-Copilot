import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { companyInformationProviders } from "../services/information/CompanyInformationService";
import { formatMarketProviderName, marketProviderIcon } from "../services/market/providerDisplay";
import type { CompanyInformationKind, CompanyInformationProviderId, CompanyInformationSnapshot, CompanyInformationSourceSnapshot, StockIdentity } from "../types/domain";
import { formatTime } from "../utils/format";
import { HeaderIconButton } from "./HeaderIconButton";
import { Select } from "./Select";

const kindLabels = {
  companyNews: "detail.companyNews",
  companyAnnouncement: "detail.companyAnnouncement",
  researchReport: "detail.researchReport"
} as const;
const kinds = Object.keys(kindLabels) as CompanyInformationKind[];

type PageProps = StockIdentity & {
  name: string;
  provider: CompanyInformationProviderId;
  onProviderChange: (provider: CompanyInformationProviderId) => void;
  autoRefresh: boolean;
  refreshIntervalMs: number;
  active: boolean;
  onBack: () => void;
  onOpenUrl: (url: string) => void;
};

export function CompanyInformationPage({ name, market, symbol, provider, onProviderChange, onBack, ...loadingProps }: PageProps) {
  const { t } = useI18n();
  const [kind, setKind] = useState<CompanyInformationKind>("companyNews");
  const stockCode = `${market} ${symbol}`;
  return (
    <section className="company-information-page" aria-labelledby="company-information-stock">
      <header className="company-information-header">
        <HeaderIconButton icon="back" label={t("detail.informationBack")} onClick={onBack} autoFocus />
        <div className="company-information-stock">
          <h1 id="company-information-stock">{name || stockCode}</h1>
          {name && name !== stockCode && <span>{stockCode}</span>}
        </div>
        <Select aria-label={t("detail.informationProvider")} value={provider} optionIcon={marketProviderIcon}
          onChange={event => onProviderChange(event.target.value as CompanyInformationProviderId)}>
          {Object.keys(companyInformationProviders).map(id => (
            <option key={id} value={id}>{formatMarketProviderName(id as CompanyInformationProviderId)}</option>
          ))}
        </Select>
      </header>
      <CompanyInformationContent
        key={`${market}:${symbol}:${provider}`}
        market={market} symbol={symbol} provider={provider} kind={kind} onKindChange={setKind} {...loadingProps}
      />
    </section>
  );
}

type ContentProps = Pick<PageProps, "market" | "symbol" | "provider" | "autoRefresh" | "refreshIntervalMs" | "active" | "onOpenUrl"> & {
  kind: CompanyInformationKind;
  onKindChange: (kind: CompanyInformationKind) => void;
};

function CompanyInformationContent({ market, symbol, provider, kind, onKindChange, autoRefresh, refreshIntervalMs, active, onOpenUrl }: ContentProps) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<CompanyInformationSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const requestRef = useRef<Promise<CompanyInformationSnapshot> | null>(null);
  const mountedRef = useRef(false);
  const refresh = useCallback(() => {
    if (requestRef.current) return;
    setLoading(true);
    const request = companyInformationProviders[provider].loadSnapshot({ market, symbol }, true, 20);
    requestRef.current = request;
    void request.then(next => {
      requestRef.current = null;
      if (!mountedRef.current) return;
      setSnapshot(next);
      setLoading(false);
    });
  }, [market, symbol, provider]);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    return () => { mountedRef.current = false; };
  }, [refresh]);

  useEffect(() => {
    if (!autoRefresh || !active) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, refreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [active, autoRefresh, refreshIntervalMs, refresh]);

  return (
    <div className="company-information-content">
      <div className="company-information-toolbar">
        <div className="information-subtabs" role="tablist" aria-label={t("detail.information")}>
          {kinds.map(item => (
            <button key={item} id={`information-tab-${item}`} type="button" role="tab" aria-selected={kind === item}
              aria-controls="information-panel" className={kind === item ? "active" : ""} onClick={() => onKindChange(item)}>
              {t(kindLabels[item])}
            </button>
          ))}
        </div>
        {!autoRefresh && <button type="button" className="ghost-btn" onClick={refresh} disabled={loading}>
          {t(loading ? "detail.informationRefreshing" : "detail.informationRefresh")}
        </button>}
      </div>
      <div key={kind} id="information-panel" role="tabpanel" aria-labelledby={`information-tab-${kind}`} aria-busy={loading} className="company-information-scroll">
        <CompanyInformationList source={snapshot?.sources[kind]} loading={loading} onOpenUrl={onOpenUrl} />
      </div>
    </div>
  );
}

export function CompanyInformationList({ source, loading, onOpenUrl }: {
  source?: CompanyInformationSourceSnapshot;
  loading: boolean;
  onOpenUrl: (url: string) => void;
}) {
  const { t } = useI18n();
  if (!source) return loading ? <div className="information-state" role="status">{t("detail.informationLoading")}</div> : null;
  const items = [...source.items].sort((left, right) => (right.publishedAt ?? "").localeCompare(left.publishedAt ?? "")).slice(0, 20);
  const overviewUrl = source.overviewUrl;

  return <>
    <div className="information-source-meta">
      <span>{source.fetchedAt ? `${t("detail.updatedAt")}: ${formatTime(source.fetchedAt)}` : t("detail.informationNeverFetched")}</span>
      {source.state === "cached" && <span className="information-cached">{t("detail.informationCached")}</span>}
    </div>
    {source.state === "unsupported" && <div className="information-state">{t("detail.informationUnsupported")}</div>}
    {source.state === "error" && <div className="information-state error">{t("detail.informationFailed")}</div>}
    {source.state === "empty" && <div className="information-state">{t("detail.informationEmpty")}</div>}
    {source.state === "cached" && source.errorMessage && <div className="information-state warning">{t("detail.informationCachedAfterFailure")}</div>}
    {items.length > 0 && <ul className="information-list">
      {items.map((item, index) => {
        const url = item.url;
        return <li key={`${item.publishedAt ?? "unknown"}:${item.title}:${index}`}>
          {url ? <button className="information-link" type="button" onClick={() => onOpenUrl(url)}>{item.title}</button> : <span className="information-title">{item.title}</span>}
          <div className="information-item-meta">
            {item.publishedAt && <span>{item.publishedAt}</span>}
            {item.reportType && <span>{item.reportType}</span>}
            {item.organization && <span>{item.organization}</span>}
            {item.analyst && <span>{item.analyst}</span>}
          </div>
        </li>;
      })}
    </ul>}
    {overviewUrl && <div className="information-overview-link">
      <button className="ghost-btn" type="button" onClick={() => onOpenUrl(overviewUrl)}>{t("detail.informationViewAll")}</button>
    </div>}
  </>;
}
