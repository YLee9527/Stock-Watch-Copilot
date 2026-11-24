import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { hasRunningInformationMarks, informationItemKey, informationMarksRevision, loadInformationMarks, markCompanyInformation, readInformationMarks, subscribeToInformationMarks, type InformationMark } from "../services/information/CompanyInformationMarks";
import { canUseTauriTransport } from "../services/market/marketTransport";
import { XueqiuNoteDialog } from "./XueqiuNoteDialog";
import { xueqiuDiscussionUrl } from "../services/information/xueqiuLinks";
import { XueqiuContentButton } from "./XueqiuContent";
import { companyInformationProviders } from "../services/information/CompanyInformationService";
import { formatMarketProviderName, marketProviderIcon } from "../services/market/providerDisplay";
import type { CompanyInformationKind, CompanyInformationProviderId, CompanyInformationSnapshot, CompanyInformationSourceSnapshot, NormalizedQuote, StockCard } from "../types/domain";
import { formatTime } from "../utils/format";
import { HeaderIconButton } from "./HeaderIconButton";
import { Select } from "./Select";
import { StockPage } from "./StockPage";

const kindLabels = {
  companyNews: "detail.companyNews",
  companyAnnouncement: "detail.companyAnnouncement",
  researchReport: "detail.researchReport"
} as const;
const kinds = Object.keys(kindLabels) as CompanyInformationKind[];
const markLabels = {
  positive: "detail.informationPositive",
  negative: "detail.informationNegative",
  neutral: "detail.informationNeutral"
} as const;

type PageProps = {
  card: StockCard;
  quote?: NormalizedQuote;
  provider: CompanyInformationProviderId;
  onProviderChange: (provider: CompanyInformationProviderId) => void;
  autoRefresh: boolean;
  refreshIntervalMs: number;
  active: boolean;
  onBack: () => void;
  onOpenUrl: (url: string) => void;
  onOpenReview: () => void;
};

export function CompanyInformationPage({
  card, quote, provider, onProviderChange, onBack, autoRefresh, refreshIntervalMs, active, onOpenUrl, onOpenReview
}: PageProps) {
  const { language, t } = useI18n();
  const { market, symbol } = card;
  const [result, setResult] = useState<{ provider: CompanyInformationProviderId; snapshot: CompanyInformationSnapshot } | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const snapshot = result?.provider === provider ? result.snapshot : null;
  const loading = refreshing || !snapshot;
  const [markError, setMarkError] = useState<string | null>(null);
  useSyncExternalStore(subscribeToInformationMarks, informationMarksRevision, informationMarksRevision);
  const stock = { market, symbol };
  const hasXueqiuDiscussion = xueqiuDiscussionUrl(stock) !== null;
  const canSaveXueqiuNote = hasXueqiuDiscussion && canUseTauriTransport();
  const [savingXueqiuNote, setSavingXueqiuNote] = useState(false);
  const marks = readInformationMarks(stock);
  const marking = hasRunningInformationMarks(stock);
  const items = kinds.flatMap(kind => visibleInformationItems(snapshot?.sources[kind]));
  const hasUnmarkedItems = items.some(item => !marks[informationItemKey(item)]);
  const requestRef = useRef<{ provider: CompanyInformationProviderId; request: Promise<CompanyInformationSnapshot> } | null>(null);
  const mountedRef = useRef(false);
  useEffect(() => { void loadInformationMarks({ market, symbol }); }, [market, symbol]);
  const refresh = useCallback(() => {
    if (requestRef.current?.provider === provider) return;
    setRefreshing(true);
    const request = companyInformationProviders[provider].loadSnapshot({ market, symbol }, true, 20);
    requestRef.current = { provider, request };
    void request.then(next => {
      if (requestRef.current?.request !== request) return;
      requestRef.current = null;
      if (!mountedRef.current) return;
      setResult({ provider, snapshot: next });
      setRefreshing(false);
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

  async function markItems() {
    setMarkError(null);
    try {
      await markCompanyInformation(stock, items, language);
    } catch (error) {
      setMarkError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <StockPage card={card} quote={quote} title={t("detail.information")} className="company-information-page" onBack={onBack} actions={
      <div className="company-information-actions">
        {hasXueqiuDiscussion && <XueqiuContentButton request={{ kind: "discussions", symbol: market + symbol }}
          label={language === "zh-CN" ? "雪球讨论" : "Xueqiu discussions"} />}
        <HeaderIconButton icon="ai" label={t(marking ? "detail.informationMarking" : "detail.informationMark")}
          onClick={() => void markItems()} disabled={marking || !hasUnmarkedItems}
          title={snapshot && !hasUnmarkedItems && !marking ? t("detail.informationNothingToMark") : undefined} />
        <Select aria-label={t("detail.informationProvider")} value={provider} optionIcon={marketProviderIcon}
          onChange={event => {
            setMarkError(null);
            onProviderChange(event.target.value as CompanyInformationProviderId);
          }}>
          {Object.keys(companyInformationProviders).map(id => (
            <option key={id} value={id}>{formatMarketProviderName(id as CompanyInformationProviderId)}</option>
          ))}
        </Select>
      </div>
    }>
      {savingXueqiuNote && <XueqiuNoteDialog stockCardId={card.id} onClose={() => setSavingXueqiuNote(false)} onSaved={onOpenReview} />}
      <div className="company-information-content">
        {(!autoRefresh || markError !== null || canSaveXueqiuNote) && <div className="company-information-toolbar">
          {canSaveXueqiuNote && <button type="button" className="ghost-btn company-information-save-link"
            onClick={() => setSavingXueqiuNote(true)}>{language === "zh-CN" ? "保存雪球线索" : "Save Xueqiu link"}</button>}
          {markError !== null && <span className="information-mark-error" role="alert" title={markError}>
            {t("detail.informationMarkFailed")}
          </span>}
          {!autoRefresh && <button type="button" className="ghost-btn" onClick={refresh} disabled={loading}>
            {t(loading ? "detail.informationRefreshing" : "detail.informationRefresh")}
          </button>}
        </div>}
        <div className="company-information-columns" key={provider}>
          {kinds.map(kind => (
            <section key={kind} className="company-information-column" aria-labelledby={`information-heading-${kind}`}>
              <h2 id={`information-heading-${kind}`}>{t(kindLabels[kind])}</h2>
              <div className="company-information-scroll" aria-busy={loading} tabIndex={0}>
                <CompanyInformationList source={snapshot?.sources[kind]} loading={loading} onOpenUrl={onOpenUrl} marks={marks} />
              </div>
            </section>
          ))}
        </div>
      </div>
    </StockPage>
  );
}

function visibleInformationItems(source?: CompanyInformationSourceSnapshot) {
  return source ? [...source.items].sort((left, right) => (right.publishedAt ?? "").localeCompare(left.publishedAt ?? "")).slice(0, 20) : [];
}

export function CompanyInformationList({ source, loading, onOpenUrl, marks }: {
  source?: CompanyInformationSourceSnapshot;
  loading: boolean;
  onOpenUrl: (url: string) => void;
  marks?: Record<string, InformationMark>;
}) {
  const { t } = useI18n();
  if (!source) return loading ? <div className="information-state" role="status">{t("detail.informationLoading")}</div> : null;
  const items = visibleInformationItems(source);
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
        const mark = marks?.[informationItemKey(item)];
        const status = t(mark ? markLabels[mark.label] : "detail.informationUnmarked");
        const card = <>
          <span className="information-card-heading">
            <span className="information-title" title={item.title}>{item.title}</span>
            <span className={`information-mark ${mark?.label ?? "unmarked"}`} role="img" aria-label={status}
              title={mark?.reason ? `${status} · ${mark.reason}` : status} />
          </span>
          <span className="information-item-meta">
            {item.publishedAt && <time>{item.publishedAt}</time>}
            {item.reportType && <span>{item.reportType}</span>}
            {item.organization && <span>{item.organization}</span>}
            {item.analyst && <span>{item.analyst}</span>}
          </span>
        </>;
        return <li key={`${item.publishedAt ?? "unknown"}:${item.title}:${index}`}>
          {url
            ? <button className="information-card" type="button" onClick={() => onOpenUrl(url)}>{card}</button>
            : <div className="information-card">{card}</div>}
        </li>;
      })}
    </ul>}
    {overviewUrl && <div className="information-overview-link">
      <button className="ghost-btn" type="button" onClick={() => onOpenUrl(overviewUrl)}>{t("detail.informationViewAll")}</button>
    </div>}
  </>;
}
