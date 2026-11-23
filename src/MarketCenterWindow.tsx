import { XueqiuLink } from "./components/XueqiuLink";
import { openValidatedExternalUrl } from "./services/information/externalUrl";
import { xueqiuHotStocksUrl } from "./services/information/xueqiuLinks";
import { Select } from "./components/Select";
import { SelectionWorkspace } from "./components/selection/SelectionWorkspace";
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "./services/i18n/useI18n";
import { applyThemePreference } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import {
  MARKET_SNAPSHOT_UPDATED_EVENT,
  MARKET_SYNC_PROGRESS_EVENT,
  StorageService
} from "./services/storage/StorageService";
import type {
  MarketPageResponse,
  MarketScreenRow,
  MarketSnapshotPage,
  MarketSnapshotQuery,
  MarketSyncStatus,
  MarketUniverseNode,
  MarketUniverseSummary,
  NumericRange,
  StockLane
} from "./types/domain";

const storage = new StorageService();
const DEFAULT_NODE_ID = "hs_a";
const PAGE_SIZE = 50;
const numericFilters = [
  ["price", "价格", "Price"],
  ["changePercent", "涨跌幅 %", "Change %"],
  ["turnoverRate", "换手率 %", "Turnover %"],
  ["amount", "成交额", "Amount"],
  ["pe", "市盈率", "PE"],
  ["pb", "市净率", "PB"],
  ["marketCap", "总市值", "Market cap"],
  ["floatMarketCap", "流通市值", "Float cap"]
] as const;

type ViewMode = "remote" | "snapshot";
type SnapshotUpdated = {
  providerId: string;
  nodeId: string;
  quoteGenerationId: string;
  membershipGenerationId: string;
};

export function MarketCenterWindow({ embedded = false }: { embedded?: boolean }) {
  const [section, setSection] = useState<"market" | "selection">("market");
  const preferences = useUiPreferences(storage);
  const { language } = useI18n(preferences);
  const zh = language === "zh-CN";
  const [nodes, setNodes] = useState<MarketUniverseNode[]>([]);
  const [nodeId, setNodeId] = useState(DEFAULT_NODE_ID);
  const [mode, setMode] = useState<ViewMode>("remote");
  const [remotePage, setRemotePage] = useState<MarketPageResponse | null>(null);
  const [snapshot, setSnapshot] = useState<MarketUniverseSummary | null>(null);
  const [snapshotPage, setSnapshotPage] = useState<MarketSnapshotPage | null>(null);
  const [lockedGenerationId, setLockedGenerationId] = useState<string | null>(null);
  const [sync, setSync] = useState<MarketSyncStatus | null>(null);
  const [pendingSnapshot, setPendingSnapshot] = useState(false);
  const [lanes, setLanes] = useState<StockLane[]>([]);
  const [laneId, setLaneId] = useState("");
  const [page, setPage] = useState(1);
  const [queryText, setQueryText] = useState("");
  const [sortBy, setSortBy] = useState("changePercent");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [markets, setMarkets] = useState<string[]>([]);
  const [ranges, setRanges] = useState<Record<string, NumericRange>>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => applyThemePreference(preferences.theme), [preferences.theme]);

  useEffect(() => {
    if (embedded) return;
    const title = zh ? "A 股市场中心" : "A-Share Market Center";
    document.title = title;
    if (isTauri()) void getCurrentWindow().setTitle(title).catch(() => {});
  }, [zh, embedded]);

  const loadUniverse = useCallback(async (selectedNode: string) => {
    const active = await storage.loadMarketUniverse(selectedNode);
    setSnapshot(active);
    if (!lockedGenerationId && active) setLockedGenerationId(active.quoteGenerationId);
  }, [lockedGenerationId]);

  const loadRemote = useCallback(async (selectedNode: string, selectedPage: number, forceRefresh = false) => {
    setLoading(true);
    setMessage("");
    try {
      const result = await storage.loadMarketPage({
        nodeId: selectedNode,
        page: selectedPage,
        pageSize: PAGE_SIZE,
        sortBy,
        sortDirection,
        forceRefresh
      });
      setRemotePage(result);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [sortBy, sortDirection]);

  const loadStable = useCallback(async (generationId: string, selectedPage: number) => {
    setLoading(true);
    setMessage("");
    try {
      const query: MarketSnapshotQuery = {
        quoteGenerationId: generationId,
        text: queryText,
        markets,
        price: ranges.price,
        changePercent: ranges.changePercent,
        turnoverRate: ranges.turnoverRate,
        amount: ranges.amount,
        pe: ranges.pe,
        pb: ranges.pb,
        marketCap: ranges.marketCap,
        floatMarketCap: ranges.floatMarketCap,
        sortBy,
        sortDirection,
        page: selectedPage,
        pageSize: PAGE_SIZE
      };
      setSnapshotPage(await storage.queryMarketSnapshot(query));
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [markets, queryText, ranges, sortBy, sortDirection]);

  useEffect(() => {
    if (!isTauri()) {
      setMessage(zh ? "市场中心仅在桌面应用中可用。" : "Market Center is available in the desktop app.");
      return;
    }
    let cancelled = false;
    Promise.all([
      storage.loadMarketNodes(),
      storage.loadBusinessState(),
      storage.loadMarketUniverse(DEFAULT_NODE_ID),
      storage.getMarketSyncStatus(DEFAULT_NODE_ID)
    ]).then(([loadedNodes, state, active, currentSync]) => {
      if (cancelled) return;
      setNodes(loadedNodes);
      setLanes(state.lanes);
      setLaneId(state.lanes[0]?.id ?? "");
      setSnapshot(active);
      setLockedGenerationId(active?.quoteGenerationId ?? null);
      setSync(currentSync);
    }).catch((error) => setMessage(errorMessage(error)));
    return () => { cancelled = true; };
  }, [zh, embedded]);

  useEffect(() => {
    let unlistenProgress: (() => void) | undefined;
    let unlistenUpdated: (() => void) | undefined;
    void listen<MarketSyncStatus>(MARKET_SYNC_PROGRESS_EVENT, (event) => {
      if (event.payload.nodeId === nodeId) setSync(event.payload);
    }).then((handler) => { unlistenProgress = handler; }).catch(() => {});
    void listen<SnapshotUpdated>(MARKET_SNAPSHOT_UPDATED_EVENT, (event) => {
      if (event.payload.nodeId !== nodeId) return;
      setPendingSnapshot(true);
      void loadUniverse(nodeId);
    }).then((handler) => { unlistenUpdated = handler; }).catch(() => {});
    return () => {
      unlistenProgress?.();
      unlistenUpdated?.();
    };
  }, [loadUniverse, nodeId]);

  useEffect(() => {
    if (!isTauri()) return;
    if (mode === "remote") void loadRemote(nodeId, page);
    else if (lockedGenerationId) void loadStable(lockedGenerationId, page);
  }, [loadRemote, loadStable, lockedGenerationId, mode, nodeId, page]);

  const rows = mode === "remote" ? remotePage?.rows ?? [] : snapshotPage?.rows ?? [];
  const total = mode === "remote" ? remotePage?.sourceCount ?? 0 : snapshotPage?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const selectableNodes = useMemo(() => {
    const priority = ["hs_a", "sh_a", "sz_a", "bj_a", "cyb", "kcb"];
    return [...nodes].sort((a, b) => {
      const ai = priority.indexOf(a.nodeId);
      const bi = priority.indexOf(b.nodeId);
      if (ai >= 0 || bi >= 0) return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
      return a.name.localeCompare(b.name, zh ? "zh-CN" : "en-US");
    });
  }, [nodes, zh]);

  async function changeNode(next: string) {
    setNodeId(next);
    setPage(1);
    setSnapshotPage(null);
    setPendingSnapshot(false);
    const active = await storage.loadMarketUniverse(next).catch(() => null);
    setSnapshot(active);
    setLockedGenerationId(active?.quoteGenerationId ?? null);
    setSync(await storage.getMarketSyncStatus(next).catch(() => null));
  }

  async function startRefresh() {
    setMessage("");
    try {
      setSync(await storage.refreshMarketSnapshot(nodeId));
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  async function cancelRefresh() {
    try {
      setSync(await storage.cancelMarketSnapshotRefresh(nodeId));
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  function useNewestSnapshot() {
    if (!snapshot) return;
    setLockedGenerationId(snapshot.quoteGenerationId);
    setPendingSnapshot(false);
    setMode("snapshot");
    setPage(1);
  }

  async function addToLane(row: MarketScreenRow) {
    if (!laneId) {
      setMessage(zh ? "请先在主看板创建卡片栏。" : "Create a lane on the main board first.");
      return;
    }
    try {
      await storage.addMarketStockToLane(laneId, row.instrumentId);
      setMessage(zh ? `${row.name} 已加入自选。` : `${row.name} was added to the watchlist.`);
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  return (
    <section className={`market-center-window${embedded ? " market-center-embedded" : ""}`} aria-label={zh ? "A 股市场中心" : "A-share market center"}>
      <header className="market-center-header">
        <div>
          <h1>{zh ? "市场概览" : "Market overview"}</h1>
          <p>{zh ? "发现机会，筛选并加入自选" : "Explore, screen and build your watchlist"}</p>
        </div>
        <div className="market-center-actions">
          {section === "market" && <XueqiuLink href={xueqiuHotStocksUrl} label={zh ? "雪球热股" : "Xueqiu trending stocks"}
            onOpenUrl={url => { void openValidatedExternalUrl(url).catch(error => setMessage(errorMessage(error))); }} />}
          <Select value={nodeId} onChange={(event) => void changeNode(event.target.value)} aria-label={zh ? "股票池" : "Universe node"}>
            {(selectableNodes.length ? selectableNodes : fallbackNodes()).map((node) => (
              <option key={node.nodeId} value={node.nodeId}>{node.name}</option>
            ))}
          </Select>
          {sync?.syncState === "running" || sync?.syncState === "cancelling" ? (
            <button type="button" className="danger-secondary" disabled={sync.syncState === "cancelling"} onClick={() => void cancelRefresh()}>
              {sync.syncState === "cancelling" ? (zh ? "正在取消…" : "Cancelling…") : (zh ? "取消同步" : "Cancel sync")}
            </button>
          ) : (
            <button type="button" className="primary-button" onClick={() => void startRefresh()}>{zh ? "更新市场数据" : "Update market data"}</button>
          )}
        </div>
      </header>

      <nav className="selection-market-nav" aria-label={zh ? "市场中心内容" : "Market center content"}>
        <button type="button" aria-pressed={section === "market"} onClick={() => setSection("market")}>{zh ? "市场概览 / 股票筛选" : "Market / Screen"}</button>
        <button type="button" aria-pressed={section === "selection"} onClick={() => setSection("selection")}>{zh ? "AI 选股" : "AI selection"}</button>
      </nav>
      <div className="market-browse-content" hidden={section !== "market"}>
      <div className="market-center-content">
        {sync?.syncState === "running" || sync?.syncState === "cancelling" ? (
          <section className="market-sync-banner">
            <span>{zh ? "正在同步" : "Syncing"} {sync.pagesCompleted}/{sync.totalPages || "—"}</span>
            <progress value={sync.pagesCompleted} max={Math.max(1, sync.totalPages)} />
            <span>{sync.recordsLoaded}/{sync.sourceCount ?? "—"}</span>
          </section>
        ) : null}
        {sync?.syncState === "failed" ? <p className="market-message error">{sync.error?.code}: {sync.error?.message}</p> : null}
        {message ? <p className="market-message">{message}</p> : null}
        {pendingSnapshot ? (
          <section className="market-new-snapshot">
            <span>{zh ? "已有新完整快照。当前结果仍锁定旧版本。" : "A new complete snapshot is ready. Current results remain locked."}</span>
            <button type="button" onClick={useNewestSnapshot}>{zh ? "刷新并回到第一页" : "Use new snapshot"}</button>
          </section>
        ) : null}

        <section className="market-breadth-grid" aria-label={zh ? "完整快照市场概况" : "Complete snapshot overview"}>
          <BreadthCard label={zh ? "股票总数" : "Instruments"} value={snapshot?.breadth.instrumentCount} />
          <article className="market-breadth-card"><span>{zh ? "上涨 / 下跌 / 平盘" : "Adv / Dec / Flat"}</span><strong className="market-breadth-movement"><b className="market-up">{snapshot?.breadth.advanceCount ?? "—"}</b><i>/</i><b className="market-down">{snapshot?.breadth.declineCount ?? "—"}</b><i>/</i><b>{snapshot?.breadth.flatCount ?? "—"}</b></strong></article>
          <BreadthCard label={zh ? "有效 / 停牌 / 缺失" : "Valid / Susp / Missing"} value={snapshot ? `${snapshot.breadth.validQuoteCount} / ${snapshot.breadth.suspendedCount} / ${snapshot.breadth.missingQuoteCount}` : undefined} />
          <BreadthCard label={zh ? "完整快照时间" : "Snapshot completed"} value={snapshot ? formatTimestamp(snapshot.completedAt) : undefined} />
        </section>

        <section className="market-toolbar">
          <div className="market-mode-switch" role="group" aria-label={zh ? "数据模式" : "Data mode"}>
            <button className={mode === "remote" ? "active" : ""} type="button" onClick={() => { setMode("remote"); setPage(1); }}>{zh ? "行情浏览" : "Browse"}</button>
            <button className={mode === "snapshot" ? "active" : ""} type="button" disabled={!lockedGenerationId} onClick={() => { setMode("snapshot"); setPage(1); }}>{zh ? "快照筛选" : "Screen"}</button>
          </div>
          <input aria-label={zh ? "搜索证券名称或代码" : "Search name or symbol"} value={queryText} disabled={mode === "remote"} placeholder={mode === "remote" ? (zh ? "切换快照筛选后可搜索" : "Search in snapshot mode") : (zh ? "搜索名称或代码…" : "Search name or symbol…")} onChange={(event) => setQueryText(event.target.value)} />
          <Select aria-label={zh ? "排序指标" : "Sort metric"} value={sortBy} onChange={(event) => { setSortBy(event.target.value); setPage(1); }}>
            {numericFilters.map(([id, zhLabel, enLabel]) => <option key={id} value={id}>{zh ? zhLabel : enLabel}</option>)}
          </Select>
          <button type="button" className="market-sort-direction" aria-label={zh ? (sortDirection === "asc" ? "切换为降序" : "切换为升序") : "Toggle sort direction"} onClick={() => setSortDirection((value) => value === "asc" ? "desc" : "asc")}>
            {sortDirection === "asc" ? "↑" : "↓"}
          </button>
          {mode === "snapshot" && <button type="button" aria-expanded={filtersOpen} aria-controls="market-advanced-filters" className={filtersOpen ? "market-filter-toggle active" : "market-filter-toggle"} onClick={()=>setFiltersOpen(v=>!v)}>{zh ? "筛选条件" : "Filters"}{(markets.length + Object.values(ranges).filter(r=>r.min!=null || r.max!=null).length)>0 && <span className="market-filter-count">{markets.length + Object.values(ranges).filter(r=>r.min!=null || r.max!=null).length}</span>}</button>}
          {mode === "snapshot" ? <button type="button" className="primary-button" onClick={() => { setPage(1); if (lockedGenerationId) void loadStable(lockedGenerationId, 1); }}>{zh ? "应用筛选" : "Apply"}</button> : null}
        </section>

        <details className="market-source-note">
          <summary>{zh ? (mode === "remote" ? "行情浏览 · 数据说明" : "完整快照 · 数据说明") : "Data notes"}</summary>
          <p>{zh ? "新浪实验性数据源，非官方且无 SLA。行情浏览跨页可能出现重复或遗漏，市场统计与稳定筛选使用完整快照。" : "Experimental, unofficial Sina source without an SLA. Live preview pages may repeat or omit rows; statistics and screening use complete snapshots."}</p>
        </details>
        {mode === "snapshot" && filtersOpen ? (
          <div className="market-filter-panel" id="market-advanced-filters">
            <div className="market-filter-markets">
              {["SH", "SZ", "BJ"].map((market) => (
                <label key={market}><input type="checkbox" checked={markets.includes(market)} onChange={() => setMarkets((current) => current.includes(market) ? current.filter((item) => item !== market) : [...current, market])} />{zh ? ({SH:"沪市",SZ:"深市",BJ:"北交所"}[market]) : market}</label>
              ))}
            </div>
            <button type="button" className="market-filter-reset" onClick={()=>{setMarkets([]);setRanges({});}}>{zh ? "重置条件" : "Reset filters"}</button>
            {numericFilters.map(([id, zhLabel, enLabel]) => (
              <label className="market-range" key={id}>
                <span>{zh ? zhLabel : enLabel}</span>
                <input type="number" placeholder={zh ? "最小" : "Min"} value={ranges[id]?.min ?? ""} onChange={(event) => updateRange(setRanges, id, "min", event.target.value)} />
                <input type="number" placeholder={zh ? "最大" : "Max"} value={ranges[id]?.max ?? ""} onChange={(event) => updateRange(setRanges, id, "max", event.target.value)} />
              </label>
            ))}
          </div>
        ) : null}

        <section className="market-table-wrap" aria-label={zh ? "市场行情列表" : "Market quotes"} aria-busy={loading}>
          {loading && <div className="market-loading" role="status">{zh ? "正在加载行情…" : "Loading quotes…"}</div>}
          <table className="market-table">
            <thead><tr><th>{zh ? "证券" : "Instrument"}</th><th>{zh ? "价格" : "Price"}</th><th>{zh ? "涨跌幅" : "Change"}</th><th>{zh ? "换手" : "Turnover"}</th><th>{zh ? "成交额" : "Amount"}</th><th>PE / PB</th><th>{zh ? "总市值 / 流通" : "Cap / Float"}</th><th>{zh ? "状态" : "Status"}</th><th>{zh ? "加入自选" : "Watchlist"}</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.instrumentId}>
                  <td><strong>{row.name}</strong><small>{row.market} {row.symbol}</small></td>
                  <td>{formatNumber(row.price)}</td>
                  <td className={tone(row.changePercent)}>{formatPercent(row.changePercent)}</td>
                  <td>{formatPercent(row.turnoverRate)}</td>
                  <td>{formatCompact(row.amount)}</td>
                  <td>{formatMetric(row.pe)}<small>PB {formatMetric(row.pb)}</small></td>
                  <td>{formatCompact(row.marketCap)}<small>{formatCompact(row.floatMarketCap)}</small></td>
                  <td><span className={`market-status ${row.tradingStatus.toLowerCase()}`}>{zh ? ({Trading:"交易中",Suspended:"停牌",PreOpen:"盘前",Closed:"已收盘",Unknown:"未知"}[row.tradingStatus] ?? row.tradingStatus) : row.tradingStatus}</span></td>
                  <td><button type="button" className="market-add-stock" disabled={!laneId} aria-label={zh ? `将${row.name}加入自选` : `Add ${row.name} to watchlist`} title={zh ? "加入目标卡片栏" : "Add to selected lane"} onClick={() => void addToLane(row)}>＋</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && rows.length === 0 ? <p className="market-empty">{zh ? "暂无数据" : "No data"}</p> : null}
        </section>
      </div>

      <footer className="market-pagination">
        <Select value={laneId} onChange={(event) => setLaneId(event.target.value)} aria-label={zh ? "目标卡片栏" : "Target lane"}>
          {lanes.map((lane) => <option key={lane.id} value={lane.id}>{zh ? "加入" : "Add to"} · {lane.name}</option>)}
        </Select>
        <span>{zh ? `共 ${total} 只` : `${total} instruments`} · {page}/{totalPages}</span>
        <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>{zh ? "上一页" : "Previous"}</button>
        <button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>{zh ? "下一页" : "Next"}</button>
      </footer>
      </div>
      {section === "selection" && <SelectionWorkspace generationId={snapshot?.quoteGenerationId ?? null} providerId={snapshot?.providerId ?? null} zh={zh} />}
    </section>
  );
}

function BreadthCard({ label, value }: { label: string; value: string | number | undefined }) {
  return <article className="market-breadth-card"><span>{label}</span><strong>{value ?? "—"}</strong></article>;
}

function fallbackNodes(): MarketUniverseNode[] {
  return [
    { providerId: "sina", nodeId: "hs_a", parentId: null, name: "沪深京 A 股", kind: "market", path: [], fetchedAt: "" },
    { providerId: "sina", nodeId: "sh_a", parentId: null, name: "沪市 A 股", kind: "market", path: [], fetchedAt: "" },
    { providerId: "sina", nodeId: "sz_a", parentId: null, name: "深市 A 股", kind: "market", path: [], fetchedAt: "" },
    { providerId: "sina", nodeId: "bj_a", parentId: null, name: "北交所", kind: "market", path: [], fetchedAt: "" }
  ];
}

function updateRange(
  setter: Dispatch<SetStateAction<Record<string, NumericRange>>>,
  id: string,
  bound: "min" | "max",
  raw: string
) {
  setter((current) => {
    const next = { ...(current[id] ?? {}) };
    if (raw === "") delete next[bound];
    else next[bound] = Number(raw);
    return { ...current, [id]: next };
  });
}

function formatNumber(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);
}

function formatPercent(value: number | null) {
  return value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function formatCompact(value: number | null) {
  if (value == null) return "—";
  return new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 2 }).format(value);
}

function formatMetric(metric: MarketScreenRow["pe"]) {
  if (metric.status === "missing") return "—";
  if (metric.status === "invalid") return "?";
  return metric.value?.toFixed(2) ?? "—";
}

function tone(value: number | null) {
  return value == null || value === 0 ? "" : value > 0 ? "market-up" : "market-down";
}

function formatTimestamp(value: string) {
  const numeric = Number(value);
  const date = Number.isFinite(numeric) ? new Date(numeric) : new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function errorMessage(error: unknown) {
  if (typeof error === "object" && error && "message" in error) return String(error.message);
  return error instanceof Error ? error.message : String(error);
}
