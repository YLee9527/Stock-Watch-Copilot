import { useMemo, useState } from "react";
import { useCockpitData } from "./hooks/useCockpitData";
import type { StockStatus, TradePlan } from "./domain/types";
import type { ProviderSettings } from "./domain/types";
import { getAiConfig, maskApiKey } from "./services/aiService";
import { calculateHoldingMetrics } from "./services/portfolioService";
import type { CockpitDataState, CockpitQuote } from "./services/cockpitServiceTypes";
import type { RuntimeWatchEvent } from "./engine/watchEventEngine";
import "./App.css";

type Page = "dashboard" | "watchlist" | "detail" | "zone" | "holdings" | "review" | "settings";
type CockpitActions = ReturnType<typeof useCockpitData>;

const pages: Array<{ id: Page; label: string; glyph: string }> = [
  { id: "dashboard", label: "Dashboard", glyph: "01" },
  { id: "watchlist", label: "Watchlist", glyph: "02" },
  { id: "detail", label: "Stock Detail", glyph: "03" },
  { id: "zone", label: "AI Zone", glyph: "04" },
  { id: "holdings", label: "Holdings", glyph: "05" },
  { id: "review", label: "Review", glyph: "06" },
  { id: "settings", label: "Settings", glyph: "07" },
];

const statusText: Record<StockStatus, string> = {
  strong: "强势",
  watch: "观察",
  risk: "风险",
  calm: "平静",
};

function formatPercent(value: number) {
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function StatusPill({ status }: { status: StockStatus }) {
  return (
    <span className={`status-pill status-${status}`}>
      <span className="dot" />
      {statusText[status]}
    </span>
  );
}

function Badge({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "up" | "down" | "warn" | "ai" | "accent" }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

function MetricCard({ title, value, meta, tone }: { title: string; value: string; meta: string; tone?: "up" | "down" | "warn" }) {
  return (
    <section className="card">
      <div className="card-title">
        <h3>{title}</h3>
        {tone ? <Badge tone={tone}>{meta}</Badge> : <span className="meta">{meta}</span>}
      </div>
      <div className={`big-num ${tone ?? ""}`}>{value}</div>
    </section>
  );
}

function StockRow({ quote, onOpen }: { quote: CockpitQuote; onOpen?: () => void }) {
  return (
    <button className="stock-row" type="button" onClick={onOpen}>
      <span className="row-name">
        <strong>{quote.name}</strong>
        <span>{quote.symbol} / {quote.group}</span>
      </span>
      <span className="num">{quote.price.toFixed(2)}</span>
      <span className={`num ${quote.changePercent >= 0 ? "up" : "down"}`}>{formatPercent(quote.changePercent)}</span>
      <StatusPill status={quote.status} />
      <span className="badge-list">{quote.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</span>
      <span className="num muted">{quote.amountText}</span>
    </button>
  );
}

function EventCard({ event, onOpen }: { event: RuntimeWatchEvent; onOpen?: (symbol: string) => void }) {
  return (
    <button className="event-card" type="button" onClick={() => onOpen?.(event.symbol)}>
      <span className="event-icon">{event.status === "risk" ? "!" : event.status === "strong" ? "↑" : "•"}</span>
      <div>
        <strong>
          {event.name} <span className={`num ${event.changePercent >= 0 ? "up" : "down"}`}>{formatPercent(event.changePercent)}</span>
        </strong>
        <p>{event.summary}</p>
        <div className="badge-list">{event.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div>
      </div>
      <StatusPill status={event.status} />
    </button>
  );
}

function SourceBadge({ source }: { source: string }) {
  const tone = source === "real" ? "up" : source === "mock" ? "default" : "warn";
  return <Badge tone={tone}>source: {source}</Badge>;
}

function DashboardPage({ data, openDetail }: { data: CockpitDataState; openDetail: (symbol?: string) => void }) {
  const { dashboardMetrics, events } = data;
  return (
    <>
      <PageHead title="Dashboard 首页驾驶舱" lead="先看结论，再进入证据。异常、风险和观察重点被放在行情数字之前。" action={<SourceBadge source={data.source} />} />
      <section className="grid cols-3">
        <MetricCard title="市场温度" value={`${dashboardMetrics.marketTemperature} / 100`} meta={`${dashboardMetrics.marketState} · ${dashboardMetrics.upCount}涨/${dashboardMetrics.downCount}跌`} tone="warn" />
        <MetricCard title="今日主线" value={`${dashboardMetrics.activeThemes.length} active`} meta={dashboardMetrics.activeThemes.join(" / ") || "暂无"} />
        <MetricCard title="持仓风险" value={String(dashboardMetrics.holdingRiskCount)} meta="计划偏离" tone={dashboardMetrics.holdingRiskCount > 0 ? "down" : undefined} />
      </section>
      <section className="grid main-right">
        <div className="card">
          <div className="card-title">
            <h2>正在异动</h2>
            <span className="meta">Event cards</span>
          </div>
          {events.map((event) => <EventCard key={event.id} event={event} onOpen={openDetail} />)}
        </div>
        <div className="card ai">
          <div className="card-title">
            <h2>今日观察重点</h2>
            <Badge tone="ai">Template Brief</Badge>
          </div>
          <div className="stack">
            {dashboardMetrics.focusItems.map((item, index) => (
              <button className="metric-row as-button" type="button" key={item} onClick={() => openDetail(events[index]?.symbol)}>
                <span>{item}</span>
              </button>
            ))}
          </div>
          <button className="primary-action" type="button" onClick={() => openDetail()}>查看单股证据</button>
        </div>
      </section>
    </>
  );
}

function WatchlistPage({ data, openDetail, actions }: { data: CockpitDataState; openDetail: (symbol: string) => void; actions: CockpitActions }) {
  const [activeGroup, setActiveGroup] = useState("全部");
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [groupName, setGroupName] = useState("");
  const [message, setMessage] = useState("");
  const { quotes } = data;
  const groups = useMemo(() => Array.from(new Set([...data.watchGroups.map((group) => group.name), ...quotes.map((quote) => quote.group)])), [data.watchGroups, quotes]);
  const selectedGroup = data.watchGroups.find((group) => group.name === activeGroup) ?? data.watchGroups[0];
  const visibleQuotes = activeGroup === "全部" ? quotes : quotes.filter((quote) => quote.group === activeGroup);
  const itemBySymbol = useMemo(() => new Map(data.watchlistItems.map((item) => [item.symbol, item])), [data.watchlistItems]);

  async function addItem() {
    if (!symbol.trim()) return;
    await actions.addWatchItem({ symbol: symbol.trim(), name: name.trim() || symbol.trim(), groupId: selectedGroup?.id });
    setSymbol("");
    setName("");
    setMessage("已加入自选股");
  }

  async function addGroup() {
    if (!groupName.trim()) return;
    await actions.saveWatchGroup({ name: groupName.trim() });
    setActiveGroup(groupName.trim());
    setGroupName("");
    setMessage("已新增分组");
  }

  return (
    <>
      <PageHead title="Watchlist 自选股" lead="按分组查看状态灯、事件标签和成交活跃度。" action={<button className="secondary-action" type="button" onClick={actions.refresh}>{actions.loading ? "刷新中" : "刷新行情"}</button>} />
      <div className="state-strip"><SourceBadge source={data.quotesSource} />{data.stale && <Badge tone="warn">stale</Badge>}{data.lastUpdated && <span className="meta">Updated {new Date(data.lastUpdated).toLocaleTimeString()}</span>}</div>
      <section className="card compact-form">
        <div className="form-grid watch-form">
          <label>代码<input value={symbol} placeholder="sz002463" onChange={(event) => setSymbol(event.currentTarget.value)} /></label>
          <label>名称<input value={name} placeholder="可选" onChange={(event) => setName(event.currentTarget.value)} /></label>
          <button className="primary-action" type="button" onClick={addItem}>加入当前分组</button>
          <label>新分组<input value={groupName} placeholder="例如 半导体" onChange={(event) => setGroupName(event.currentTarget.value)} /></label>
          <button className="secondary-action" type="button" onClick={addGroup}>新增分组</button>
        </div>
        {message && <span className="meta">{message}</span>}
      </section>
      <div className="tabs">
        {["全部", ...groups].map((group) => (
          <button className={`tab-button ${activeGroup === group ? "active" : ""}`} type="button" key={group} onClick={() => setActiveGroup(group)}>{group}</button>
        ))}
      </div>
      <section className="card table-card">
        <div className="stock-row table-head">
          <span>股票</span><span>现价</span><span>涨跌幅</span><span>状态</span><span>标签</span><span>操作</span>
        </div>
        {visibleQuotes.map((quote) => (
          <div className="row-with-action" key={quote.symbol}>
            <StockRow quote={quote} onOpen={() => openDetail(quote.symbol)} />
            <button className="secondary-action tiny" type="button" onClick={() => {
              const item = itemBySymbol.get(quote.symbol);
              if (item) void actions.removeWatchItem(item.id);
            }}>移除</button>
          </div>
        ))}
        {visibleQuotes.length === 0 && <p className="empty-state">当前分组没有自选股，可用上方表单添加。</p>}
      </section>
    </>
  );
}

function StockDetailPage({ data }: { data: CockpitDataState }) {
  const quote = data.selectedQuote ?? data.quotes[0];
  if (!quote) {
    return (
      <>
        <PageHead title="Stock Detail 个股详情" lead="当前没有选中的自选股。" action={<SourceBadge source={data.quotesSource} />} />
        <section className="card"><p className="empty-state">自选股列表为空，请先在 Watchlist 添加股票。</p></section>
      </>
    );
  }
  const events = data.events.filter((event) => event.symbol === quote.symbol);
  const intradayEvidence = data.intradayEvidence;
  const [expandedEvidence, setExpandedEvidence] = useState(false);

  return (
    <>
      <PageHead title={`${quote.name} ${quote.symbol}`} lead="当前状态、关键依据、今日时间轴与计划对照集中在一页。" action={<SourceBadge source={data.quotesSource} />} />
      <section className="detail-hero card">
        <div>
          <span className="meta">Quote source: {data.quotesSource}</span>
          <div className="price-line">
            <span className="num">{quote.price.toFixed(2)}</span>
            <span className="up num">{formatPercent(quote.changePercent)}</span>
            <StatusPill status={quote.status} />
          </div>
          <p>{events[0]?.summary ?? "当前暂无异动事件。"} {events[0]?.risk ?? ""}</p>
        </div>
        <div className="badge-list">{quote.tags.map((tag) => <Badge key={tag} tone="accent">{tag}</Badge>)}</div>
      </section>
      <section className="grid detail-grid">
        <div className="card">
          <div className="card-title"><h2>今日关键数据</h2></div>
          {[
            `开盘 ${quote.sourceQuote.open.toFixed(2)}`,
            `昨收 ${quote.sourceQuote.prevClose.toFixed(2)}`,
            `最高 ${quote.sourceQuote.high.toFixed(2)}`,
            `最低 ${quote.sourceQuote.low.toFixed(2)}`,
            `成交额 ${quote.amountText}`,
          ].map((item) => <div className="metric-row" key={item}>{item}</div>)}
        </div>
        <div className="card chart-card">
          <div className="card-title"><h2>K 线 / 分时图</h2><Badge>{data.klines.length ? `${data.klines.length} bars` : "占位"}</Badge></div>
          {data.klines.length > 0 && <p className="meta">最近收盘 {data.klines[data.klines.length - 1]?.close.toFixed(2)}，区间 {Math.min(...data.klines.map((line) => line.low)).toFixed(2)} - {Math.max(...data.klines.map((line) => line.high)).toFixed(2)}</p>}
          <div className="sparkline"><span /><span /><span /><span /><span /></div>
        </div>
      </section>
      <section className="card">
        <div className="card-title">
          <h2>盘中明细与资金行为</h2>
          <div className="action-row inline"><SourceBadge source={data.intradayEvidenceSource} /><button className="secondary-action tiny" type="button" onClick={() => setExpandedEvidence((value) => !value)}>{expandedEvidence ? "收起详情" : "展开详情"}</button></div>
        </div>
        <div className="plan-grid">
          <span>成交分页 <b className="num">{intradayEvidence.pageCount}</b></span>
          <span>明细估算 <b className="num">{intradayEvidence.estimatedTradeRows}</b></span>
          <span>大单数量 <b className="num">{intradayEvidence.largeBillCount}</b></span>
          <span>大单金额 <b className="num">{intradayEvidence.largeBillAmountText}</b></span>
          <span>分价峰值 <b className="num">{intradayEvidence.priceDistributionPeak}</b></span>
          <span>{intradayEvidence.basicVariableNote}</span>
        </div>
        {expandedEvidence && <IntradayEvidenceDetails data={intradayEvidence} />}
      </section>
      <TimelineCard events={events} />
    </>
  );
}

function IntradayEvidenceDetails({ data }: { data: CockpitDataState["intradayEvidence"] }) {
  const distribution = data.priceDistribution.slice(0, 8);
  return (
    <div className="evidence-grid">
      <div>
        <h3>分价统计</h3>
        {distribution.length > 0 ? distribution.map((row) => (
          <div className="metric-row dense" key={`${row.trade}-${row.volume}`}>
            <span>{row.trade.toFixed(2)}</span><span>{row.volume.toLocaleString()} / {(row.percent * 100).toFixed(1)}%</span>
          </div>
        )) : <p className="meta">分价统计暂无明细。</p>}
      </div>
      <div>
        <h3>大单与成交</h3>
        <div className="metric-row dense"><span>买入额</span><span>{data.largeBillSummary ? formatAmountText(data.largeBillSummary.buyAmount) : "暂无"}</span></div>
        <div className="metric-row dense"><span>卖出额</span><span>{data.largeBillSummary ? formatAmountText(data.largeBillSummary.sellAmount) : "暂无"}</span></div>
        <div className="metric-row dense"><span>成交页数</span><span>{data.intradayPageSummary?.pageCount ?? data.pageCount}</span></div>
        <div className="metric-row dense"><span>HTML 行估算</span><span>{data.transactionHtmlSummary?.estimatedRowCount ?? data.estimatedTradeRows}</span></div>
      </div>
      <div>
        <h3>基础变量</h3>
        <div className="metric-row dense"><span>股票类型</span><span>{data.basicVariables?.stockType ?? "暂无"}</span></div>
        <div className="metric-row dense"><span>总股本</span><span>{data.basicVariables?.totalCapital?.toLocaleString() ?? "暂无"}</span></div>
        <div className="metric-row dense"><span>流通股本</span><span>{data.basicVariables?.currentCapital?.toLocaleString() ?? "暂无"}</span></div>
        <div className="metric-row dense"><span>每股净资产</span><span>{data.basicVariables?.netAssetPerShare ?? "暂无"}</span></div>
      </div>
    </div>
  );
}

function formatAmountText(value: number) {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(2)} 亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(2)} 万`;
  return value.toFixed(0);
}

function ZonePage({ data, saveTradePlan, refresh, selectSymbol }: { data: CockpitDataState; saveTradePlan: (input: { symbol: string; title: string; thesis: string; observeZone?: string; riskZone?: string; pressureZone?: string }) => Promise<void>; refresh: () => void; selectSymbol: (symbol: string) => void }) {
  const { zoneAnalysis } = data;
  const selectedQuote = data.selectedQuote ?? data.quotes[0];
  const [message, setMessage] = useState("");

  async function saveAsPlan() {
    await saveTradePlan({
      symbol: zoneAnalysis.symbol,
      title: `${selectedQuote?.name ?? zoneAnalysis.symbol} 区间观察计划`,
      thesis: zoneAnalysis.reasons.join("；"),
      observeZone: zoneAnalysis.observeZone,
      riskZone: zoneAnalysis.riskZone,
      pressureZone: zoneAnalysis.pressureZone,
    });
    setMessage("已保存为交易计划");
  }

  return (
    <>
      <PageHead title="AI 区间观察" lead="以观察区、压力区、风险区和无优势区描述价格位置地图。" action={<SourceBadge source={data.intradayEvidenceSource} />} />
      <section className="card ai">
        <div className="card-title">
          <h2>{selectedQuote?.name ?? zoneAnalysis.symbol} 区间带</h2>
          <Badge tone="ai">TemplateProvider</Badge>
        </div>
        <div className="selector-row">
          <label>
            分析标的
            <select
              value={data.selectedSymbol}
              onChange={(event) => {
                setMessage("");
                selectSymbol(event.currentTarget.value);
              }}
            >
              {data.quotes.map((quote) => (
                <option key={quote.symbol} value={quote.symbol}>{quote.name} / {quote.symbol}</option>
              ))}
            </select>
          </label>
          <span className="meta">当前价 <b className="num">{zoneAnalysis.currentPrice.toFixed(2)}</b></span>
        </div>
        <div className="zone-band">
          <span className="zone risk">风险区 {zoneAnalysis.riskZone}</span>
          <span className="zone observe">观察区 {zoneAnalysis.observeZone}</span>
          <span className="zone neutral">无优势区 {zoneAnalysis.noAdvantageZone}</span>
          <span className="zone pressure">压力区 {zoneAnalysis.pressureZone}</span>
        </div>
        <p>{zoneAnalysis.reasons.join("、")}。</p>
        <div className="action-row">
          <button className="primary-action" type="button" onClick={saveAsPlan}>保存为交易计划</button>
          <button className="secondary-action" type="button" onClick={refresh}>刷新分析</button>
          {message && <span className="meta">{message}</span>}
        </div>
        <div className="disclaimer">{zoneAnalysis.disclaimer}</div>
      </section>
    </>
  );
}

function HoldingsPage({ data, actions }: { data: CockpitDataState; actions: CockpitActions }) {
  const [draftSymbol, setDraftSymbol] = useState("sz002463");
  const [draftName, setDraftName] = useState("沪电股份");
  const [draftQuantity, setDraftQuantity] = useState("100");
  const [draftCost, setDraftCost] = useState("68.20");
  const [draftPrice, setDraftPrice] = useState("74.10");
  const [conditionThreshold, setConditionThreshold] = useState("3");
  const [editingHoldingId, setEditingHoldingId] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  async function addHolding() {
    const cost = Number(draftCost);
    const price = Number(draftPrice);
    const quantity = Number(draftQuantity);
    if (!draftSymbol || !draftName || !Number.isFinite(cost) || !Number.isFinite(price) || !Number.isFinite(quantity)) return;
    setSaving(true);
    await actions.saveHolding({
      id: editingHoldingId,
      symbol: draftSymbol,
      name: draftName,
      quantity,
      costPrice: cost,
      riskLine: cost * 0.94,
      targetPrice: price * 1.05,
      note: "本地录入持仓，后续由持仓计划和事件引擎持续跟踪。",
    });
    setEditingHoldingId(undefined);
    setSaving(false);
  }

  return (
    <>
      <PageHead title="Holdings & Plans" lead="把行情状态和个人交易计划放在同一个风险视图里。" action={<SourceBadge source={data.holdingsSource} />} />
      <section className="card form-card">
        <div className="card-title"><h2>录入持仓</h2><Badge>Local draft</Badge></div>
        <div className="form-grid">
          <label>代码<input value={draftSymbol} onChange={(event) => setDraftSymbol(event.currentTarget.value)} /></label>
          <label>名称<input value={draftName} onChange={(event) => setDraftName(event.currentTarget.value)} /></label>
          <label>数量<input value={draftQuantity} onChange={(event) => setDraftQuantity(event.currentTarget.value)} /></label>
          <label>成本<input value={draftCost} onChange={(event) => setDraftCost(event.currentTarget.value)} /></label>
          <label>现价<input value={draftPrice} onChange={(event) => setDraftPrice(event.currentTarget.value)} /></label>
          <button className="primary-action" type="button" onClick={addHolding}>{saving ? "保存中" : editingHoldingId ? "更新持仓" : "保存到 SQLite"}</button>
        </div>
      </section>
      <section className="grid cols-2">
        {data.holdings.map((holding) => {
          const metrics = calculateHoldingMetrics(holding);
          return (
            <article className="card" key={holding.symbol}>
              <div className="card-title"><h2>{holding.name}</h2><StatusPill status={holding.status} /></div>
              <div className="plan-grid">
                <span>成本 <b className="num">{holding.cost.toFixed(2)}</b></span>
                <span>现价 <b className="num">{holding.price.toFixed(2)}</b></span>
                <span>浮盈亏 <b className={`num ${metrics.pnlPercent >= 0 ? "up" : "down"}`}>{formatPercent(metrics.pnlPercent)}</b></span>
                <span>风险线 <b className="num">{holding.riskLine.toFixed(2)}</b></span>
              </div>
              <p>{metrics.statusText}：{metrics.planDeviation}</p>
              <p>{holding.plan}</p>
              <div className="action-row">
                <button className="secondary-action" type="button" onClick={() => {
                  setEditingHoldingId(holding.id);
                  setDraftSymbol(holding.symbol);
                  setDraftName(holding.name);
                  setDraftQuantity(String(holding.quantity ?? 100));
                  setDraftCost(String(holding.cost));
                  setDraftPrice(String(holding.price));
                }}>载入编辑</button>
                {holding.id && <button className="secondary-action" type="button" onClick={() => actions.deleteHolding(holding.id!)}>删除持仓</button>}
                <button className="secondary-action" type="button" onClick={() => actions.saveWatchCondition({
                  symbol: holding.symbol,
                  conditionType: "distance_to_risk",
                  operator: "<=",
                  threshold: Number(conditionThreshold) || 3,
                })}>保存观察条件</button>
              </div>
              <div className="disclaimer">{data.dailyReview.disclaimer}</div>
            </article>
          );
        })}
      </section>
      <section className="grid cols-2">
        <div className="card">
          <div className="card-title"><h2>交易计划</h2><Badge>{data.tradePlans.filter((plan) => plan.status === "active").length} active</Badge></div>
          {data.tradePlans.map((plan) => <PlanRow key={plan.id} plan={plan} archiveTradePlan={actions.archiveTradePlan} />)}
        </div>
        <div className="card">
          <div className="card-title"><h2>观察条件</h2><Badge>{data.watchConditions.length}</Badge></div>
          <div className="selector-row">
            <label>风险距离阈值<input value={conditionThreshold} onChange={(event) => setConditionThreshold(event.currentTarget.value)} /></label>
          </div>
          {data.watchConditions.map((condition) => (
            <div className="metric-row" key={condition.id}>
              <span>{condition.symbol} / {condition.conditionType} {condition.operator} {condition.threshold}</span>
              <button className="secondary-action tiny" type="button" onClick={() => actions.removeWatchCondition(condition.id)}>删除</button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function PlanRow({ plan, archiveTradePlan }: { plan: TradePlan; archiveTradePlan: (id: string) => Promise<void> }) {
  return (
    <div className="metric-row plan-row">
      <span><b>{plan.title}</b><br /><small>{plan.symbol} / {plan.status}</small></span>
      <span>{plan.observeZone ?? "观察区待补充"}</span>
      {plan.status === "active" && <button className="secondary-action tiny" type="button" onClick={() => archiveTradePlan(plan.id)}>归档</button>}
    </div>
  );
}

function ReviewPage({ data, refresh }: { data: CockpitDataState; refresh: () => void }) {
  const { dailyReview } = data;
  const [message, setMessage] = useState("");

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(dailyReview.markdown);
      setMessage("复盘 Markdown 已复制");
    } catch {
      setMessage("当前环境无法访问剪贴板，Markdown 已在下方展示");
    }
  }

  return (
    <>
      <PageHead title="Review Timeline" lead="把盘中事件、风险提醒和计划偏离沉淀为复盘资产。" action={<SourceBadge source={data.reviewSource} />} />
      <section className="card ai">
        <div className="card-title"><h2>今日摘要</h2><Badge tone="ai">Review</Badge></div>
        <p>{dailyReview.summary}</p>
        <div className="plan-grid">
          <span>今日最强 <b>{dailyReview.strongest}</b></span>
          <span>最大风险 <b>{dailyReview.largestRisk}</b></span>
        </div>
        <div className="action-row">
          <button className="primary-action" type="button" onClick={copyMarkdown}>复制 Markdown</button>
          <button className="secondary-action" type="button" onClick={refresh}>重新生成</button>
          {message && <span className="meta">{message}</span>}
        </div>
        <pre className="markdown-preview">{dailyReview.markdown}</pre>
        <div className="disclaimer">{dailyReview.disclaimer}</div>
      </section>
      <section className="card">
        <div className="card-title"><h2>历史复盘</h2><Badge>{data.dailyReviews.length}</Badge></div>
        {data.dailyReviews.map((review) => (
          <div className="metric-row" key={review.id}>
            <span><b>{review.tradeDate}</b><br /><small>{review.summary}</small></span>
            <span className="meta">{new Date(review.createdAt).toLocaleString()}</span>
          </div>
        ))}
        {data.dailyReviews.length === 0 && <p className="meta">暂无已保存复盘，重新生成后会写入本地。</p>}
      </section>
      <TimelineCard events={data.events} />
    </>
  );
}

function SettingsPage({ data, actions }: { data: CockpitDataState; actions: CockpitActions }) {
  const providers = data.providerHealth;
  const marketSettings = data.providerSettings.filter((setting) => setting.kind === "market-data");
  const aiSettings = data.providerSettings.filter((setting) => setting.kind === "ai");
  async function toggleSetting(id: string) {
    const setting = data.providerSettings.find((item) => item.id === id);
    if (setting) await actions.updateProviderSettings({ ...setting, enabled: !setting.enabled });
  }
  return (
    <>
      <PageHead title="Settings 设置" lead="清楚展示数据源、AI Provider、隐私学习和本地存储控制权。" action={<button className="secondary-action" type="button" onClick={actions.refresh}>测试 Provider</button>} />
      <section className="grid cols-2">
        <div className="card">
          <div className="card-title"><h2>Market Data Providers</h2></div>
          {marketSettings.map((setting) => (
            <div className="provider-row" key={setting.id}>
              <span>{setting.id}</span>
              <Badge tone={setting.enabled ? "up" : "default"}>{setting.enabled ? "已启用" : "未启用"}</Badge>
              <button className="secondary-action tiny" type="button" onClick={() => toggleSetting(setting.id)}>{setting.enabled ? "停用" : "启用"}</button>
            </div>
          ))}
          <div className="section-divider" />
          {providers.map((provider) => (
            <div className="provider-row" key={provider.providerId}>
              <span>{provider.providerId}</span>
              <Badge tone={provider.ok ? "up" : "warn"}>{provider.ok ? "可用" : "不可用"}</Badge>
              <span className="meta">{provider.latencyMs ? `${provider.latencyMs}ms` : provider.lastError ?? "capabilities ready"}</span>
            </div>
          ))}
          {providers.length === 0 && <p className="meta">Provider health 当前不可用，使用 fallback 状态。</p>}
        </div>
        <div className="card">
          <div className="card-title"><h2>AI Providers</h2></div>
          <p className="meta">API Key 当前保存在本机 SQLite；生产版本应迁移到 macOS Keychain。</p>
          {aiSettings.map((setting) => <AiProviderSettingsRow key={setting.id} setting={setting} actions={actions} />)}
        </div>
      </section>
      <section className="grid cols-2">
        <div className="card">
          <div className="card-title"><h2>Data Sources</h2><SourceBadge source={data.source} /></div>
          <div className="plan-grid">
            <span>Quotes <b>{data.quotesSource}</b></span>
            <span>Events <b>{data.eventsSource}</b></span>
            <span>Holdings <b>{data.holdingsSource}</b></span>
            <span>Intraday <b>{data.intradayEvidenceSource}</b></span>
            <span>Provider health <b>{data.providerHealthSource}</b></span>
            <span>Review <b>{data.reviewSource}</b></span>
          </div>
        </div>
        <div className="card">
          <div className="card-title"><h2>Warnings</h2><Badge tone={data.persistenceErrors.length ? "warn" : "up"}>{data.persistenceErrors.length} persistence</Badge></div>
          {[...data.warnings, ...data.persistenceErrors].slice(0, 6).map((warning) => <p className="meta" key={warning}>{warning}</p>)}
          {data.warnings.length + data.persistenceErrors.length === 0 && <p className="meta">当前没有运行时 warning。</p>}
        </div>
      </section>
    </>
  );
}

function AiProviderSettingsRow({ setting, actions }: { setting: ProviderSettings; actions: CockpitActions }) {
  const config = getAiConfig(setting);
  const [mode, setMode] = useState(config.mode);
  const [model, setModel] = useState(config.model ?? "");
  const [timeoutMs, setTimeoutMs] = useState(String(config.timeoutMs ?? 20_000));
  const [apiKey, setApiKey] = useState("");
  const [message, setMessage] = useState("");
  const supportsMode = setting.id === "codex" || setting.id === "claude-code";
  const isTemplate = setting.id === "template";
  const isCli = mode === "cli";

  async function save() {
    const nextConfig = {
      ...setting.configJson,
      mode,
      model,
      timeoutMs: Number(timeoutMs) || 20_000,
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    };
    await actions.updateProviderSettings({ ...setting, configJson: nextConfig });
    setApiKey("");
    setMessage("已保存");
  }

  async function test() {
    const result = await actions.testAiProvider({
      ...setting,
      configJson: {
        ...setting.configJson,
        mode,
        model,
        timeoutMs: Number(timeoutMs) || 20_000,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      },
    });
    setMessage(result.message);
  }

  return (
    <div className="ai-provider-card">
      <div className="provider-row">
        <span>{setting.id}</span>
        <Badge tone={setting.enabled ? "ai" : "default"}>{setting.enabled ? "已启用" : "未启用"}</Badge>
        <button className="secondary-action tiny" type="button" onClick={() => actions.updateProviderSettings({ ...setting, enabled: !setting.enabled })}>{setting.enabled ? "停用" : "启用"}</button>
      </div>
      {!isTemplate && (
        <div className="ai-config-grid">
          <label>Mode
            <select value={mode} onChange={(event) => setMode(event.currentTarget.value as "api-key" | "cli" | "template")}>
              <option value="api-key">API Key</option>
              {supportsMode && <option value="cli">CLI placeholder</option>}
            </select>
          </label>
          <label>Model<input value={model} onChange={(event) => setModel(event.currentTarget.value)} /></label>
          <label>Timeout<input value={timeoutMs} onChange={(event) => setTimeoutMs(event.currentTarget.value)} /></label>
          <label>API Key<input type="password" value={apiKey} placeholder={maskApiKey(setting.configJson.apiKey)} disabled={isCli} onChange={(event) => setApiKey(event.currentTarget.value)} /></label>
          <div className="action-row inline">
            <button className="secondary-action tiny" type="button" onClick={save}>保存配置</button>
            <button className="secondary-action tiny" type="button" onClick={test}>测试连接</button>
          </div>
        </div>
      )}
      {isCli && <p className="meta">CLI mode 是安全占位：不会启动进程、读取文件、扫描仓库或执行命令。</p>}
      {isTemplate && <p className="meta">TemplateProvider 本地生成，不发送外部请求。</p>}
      {message && <p className="meta">{message}</p>}
    </div>
  );
}

function TimelineCard({ events }: { events: RuntimeWatchEvent[] }) {
  return (
    <section className="card">
      <div className="card-title"><h2>今日时间轴</h2><span className="meta">watch_events</span></div>
      <div className="timeline">
        {events.map((event) => (
          <div className="timeline-item" key={event.id}>
            <span className="num">{event.time}</span>
            <span><b>{event.name}</b> {event.title}<br /><small>{event.summary}</small></span>
          </div>
        ))}
      </div>
    </section>
  );
}

function PageHead({ title, lead, action }: { title: string; lead: string; action?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1><p className="lead">{lead}</p></div>
      {typeof action === "string" ? <button className="secondary-action" type="button">{action}</button> : action ?? <Badge>Updated</Badge>}
    </div>
  );
}

function InsightPanel({ data, openDetail, actions }: { data: CockpitDataState; openDetail: (symbol?: string) => void; actions: CockpitActions }) {
  const insight = data.insight;
  const [message, setMessage] = useState("");
  async function sendFeedback(feedbackType: string) {
    await actions.saveFeedback(insight.targetType, insight.targetId, feedbackType);
    setMessage("反馈已记录到本地");
  }
  return (
    <aside className="insight">
      <h2>AI Insight Panel</h2>
      <section className="insight-section"><Badge tone="ai">{insight.title}</Badge><p>{insight.summary}</p></section>
      <section className="insight-section"><Badge tone="warn">风险提醒</Badge><p>{insight.risks[0] ?? "当前没有主要风险提醒。"}</p></section>
      <section className="insight-section"><Badge tone="accent">观察点</Badge><p>{insight.watchPoints[0] ?? "继续观察数据源状态和事件变化。"}</p></section>
      <div className="action-row vertical">
        <button className="primary-action" type="button" onClick={() => openDetail(data.selectedSymbol)}>查看当前股票</button>
        <button className="secondary-action" type="button" onClick={actions.refresh}>刷新洞察</button>
        <div className="action-row">
          <button className="secondary-action tiny" type="button" onClick={() => sendFeedback("useful")}>有帮助</button>
          <button className="secondary-action tiny" type="button" onClick={() => sendFeedback("needs_review")}>需复核</button>
        </div>
        {message && <span className="meta">{message}</span>}
      </div>
      <div className="disclaimer">{insight.disclaimer}</div>
    </aside>
  );
}

function App() {
  const [page, setPage] = useState<Page>("dashboard");
  const [searchText, setSearchText] = useState("");
  const actions = useCockpitData();
  const { data, loading, refresh, selectSymbol, saveTradePlan } = actions;
  const searchMatches = useMemo(() => {
    if (!data || !searchText.trim()) return [];
    const query = searchText.trim().toLowerCase();
    return data.quotes.filter((quote) => `${quote.symbol} ${quote.name} ${quote.group}`.toLowerCase().includes(query)).slice(0, 5);
  }, [data, searchText]);

  function openDetail(symbol?: string) {
    if (symbol) selectSymbol(symbol);
    setPage("detail");
  }

  if (!data) {
    return (
      <div className="app-shell loading-shell">
        <main className="main">
          <section className="card"><h1>Stock Watch Copilot</h1><p>{loading ? "正在加载真实数据流..." : "数据暂不可用。"}</p></section>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">SW</span><span><b>Stock Watch</b><small>AI 盯盘驾驶舱</small></span></div>
        <nav className="nav">
          {pages.map((item) => (
            <button className={page === item.id ? "active" : ""} key={item.id} type="button" onClick={() => setPage(item.id)}>
              <span>{item.glyph}</span>{item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="micro-title">Data source status</div>
          <div className="health-row"><span>Sina realtime</span><span className={data.quotesSource === "real" ? "up" : "warn"}>{data.quotesSource}</span></div>
          <div className="health-row"><span>AI Provider</span><span className="warn">Template</span></div>
        </div>
      </aside>
      <header className="topbar">
        <div className="search-box">
          <input className="search" value={searchText} placeholder="Search stock / theme / event" onChange={(event) => setSearchText(event.currentTarget.value)} />
          {searchMatches.length > 0 && (
            <div className="search-menu">
              {searchMatches.map((quote) => (
                <button key={quote.symbol} type="button" onClick={() => {
                  selectSymbol(quote.symbol);
                  setPage("detail");
                  setSearchText("");
                }}>{quote.name} / {quote.symbol}</button>
              ))}
            </div>
          )}
        </div>
        <div className="source-strip"><SourceBadge source={data.source} />{data.warnings.slice(0, 1).map((warning) => <Badge tone="warn" key={warning}>{warning}</Badge>)}<Badge tone="ai">TemplateProvider</Badge></div>
      </header>
      <main className="main">
        {page === "dashboard" && <DashboardPage data={data} openDetail={openDetail} />}
        {page === "watchlist" && <WatchlistPage data={data} actions={actions} openDetail={openDetail} />}
        {page === "detail" && <StockDetailPage data={data} />}
        {page === "zone" && <ZonePage data={data} saveTradePlan={saveTradePlan} refresh={refresh} selectSymbol={selectSymbol} />}
        {page === "holdings" && <HoldingsPage data={data} actions={actions} />}
        {page === "review" && <ReviewPage data={data} refresh={refresh} />}
        {page === "settings" && <SettingsPage data={data} actions={actions} />}
      </main>
      <InsightPanel data={data} openDetail={openDetail} actions={actions} />
    </div>
  );
}

export default App;
