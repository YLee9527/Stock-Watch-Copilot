import { useMemo, useState } from "react";
import { useCockpitData } from "./hooks/useCockpitData";
import type { StockStatus } from "./domain/types";
import { calculateHoldingMetrics } from "./services/portfolioService";
import type { CockpitDataState, CockpitQuote } from "./services/cockpitServiceTypes";
import type { RuntimeWatchEvent } from "./engine/watchEventEngine";
import "./App.css";

type Page = "dashboard" | "watchlist" | "detail" | "zone" | "holdings" | "review" | "settings";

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

function EventCard({ event }: { event: RuntimeWatchEvent }) {
  return (
    <article className="event-card">
      <span className="event-icon">{event.status === "risk" ? "!" : event.status === "strong" ? "↑" : "•"}</span>
      <div>
        <strong>
          {event.name} <span className={`num ${event.changePercent >= 0 ? "up" : "down"}`}>{formatPercent(event.changePercent)}</span>
        </strong>
        <p>{event.summary}</p>
        <div className="badge-list">{event.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div>
      </div>
      <StatusPill status={event.status} />
    </article>
  );
}

function SourceBadge({ source }: { source: string }) {
  const tone = source === "real" ? "up" : source === "mock" ? "default" : "warn";
  return <Badge tone={tone}>source: {source}</Badge>;
}

function DashboardPage({ data, openDetail }: { data: CockpitDataState; openDetail: () => void }) {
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
          {events.map((event) => <EventCard key={event.id} event={event} />)}
        </div>
        <div className="card ai">
          <div className="card-title">
            <h2>今日观察重点</h2>
            <Badge tone="ai">Template Brief</Badge>
          </div>
          <div className="stack">
            {dashboardMetrics.focusItems.map((item) => <div className="metric-row" key={item}><span>{item}</span></div>)}
          </div>
          <button className="primary-action" type="button" onClick={openDetail}>查看单股证据</button>
        </div>
      </section>
    </>
  );
}

function WatchlistPage({ data, openDetail, refresh, loading }: { data: CockpitDataState; openDetail: (symbol: string) => void; refresh: () => void; loading: boolean }) {
  const { quotes } = data;
  const groups = useMemo(() => Array.from(new Set(quotes.map((quote) => quote.group))), []);

  return (
    <>
      <PageHead title="Watchlist 自选股" lead="按分组查看状态灯、事件标签和成交活跃度。" action={<button className="secondary-action" type="button" onClick={refresh}>{loading ? "刷新中" : "刷新行情"}</button>} />
      <div className="state-strip"><SourceBadge source={data.quotesSource} />{data.stale && <Badge tone="warn">stale</Badge>}{data.lastUpdated && <span className="meta">Updated {new Date(data.lastUpdated).toLocaleTimeString()}</span>}</div>
      <div className="tabs"><Badge tone="accent">全部</Badge>{groups.map((group) => <Badge key={group}>{group}</Badge>)}</div>
      <section className="card table-card">
        <div className="stock-row table-head">
          <span>股票</span><span>现价</span><span>涨跌幅</span><span>状态</span><span>标签</span><span>成交额</span>
        </div>
        {quotes.map((quote) => <StockRow key={quote.symbol} quote={quote} onOpen={() => openDetail(quote.symbol)} />)}
      </section>
    </>
  );
}

function StockDetailPage({ data }: { data: CockpitDataState }) {
  const quote = data.selectedQuote ?? data.quotes[0];
  const events = data.events.filter((event) => event.symbol === quote.symbol);
  const intradayEvidence = data.intradayEvidence;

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
        <div className="card-title"><h2>盘中明细与资金行为</h2><SourceBadge source={data.intradayEvidenceSource} /></div>
        <div className="plan-grid">
          <span>成交分页 <b className="num">{intradayEvidence.pageCount}</b></span>
          <span>明细估算 <b className="num">{intradayEvidence.estimatedTradeRows}</b></span>
          <span>大单数量 <b className="num">{intradayEvidence.largeBillCount}</b></span>
          <span>大单金额 <b className="num">{intradayEvidence.largeBillAmountText}</b></span>
          <span>分价峰值 <b className="num">{intradayEvidence.priceDistributionPeak}</b></span>
          <span>{intradayEvidence.basicVariableNote}</span>
        </div>
      </section>
      <TimelineCard events={events} />
    </>
  );
}

function ZonePage({ data }: { data: CockpitDataState }) {
  const { zoneAnalysis } = data;
  return (
    <>
      <PageHead title="AI 区间观察" lead="以观察区、压力区、风险区和无优势区描述价格位置地图。" />
      <section className="card ai">
        <div className="card-title"><h2>沪电股份 区间带</h2><Badge tone="ai">TemplateProvider</Badge></div>
        <div className="zone-band">
          <span className="zone risk">风险区 {zoneAnalysis.riskZone}</span>
          <span className="zone observe">观察区 {zoneAnalysis.observeZone}</span>
          <span className="zone neutral">无优势区 {zoneAnalysis.noAdvantageZone}</span>
          <span className="zone pressure">压力区 {zoneAnalysis.pressureZone}</span>
        </div>
        <p>当前价 <b className="num">{zoneAnalysis.currentPrice.toFixed(2)}</b>。{zoneAnalysis.reasons.join("、")}。</p>
        <div className="disclaimer">{zoneAnalysis.disclaimer}</div>
      </section>
    </>
  );
}

function HoldingsPage({ data, saveHolding }: { data: CockpitDataState; saveHolding: (input: { symbol: string; name: string; quantity: number; costPrice: number; riskLine?: number; targetPrice?: number; note?: string }) => Promise<void> }) {
  const [draftSymbol, setDraftSymbol] = useState("sz002463");
  const [draftName, setDraftName] = useState("沪电股份");
  const [draftCost, setDraftCost] = useState("68.20");
  const [draftPrice, setDraftPrice] = useState("74.10");
  const [saving, setSaving] = useState(false);

  async function addHolding() {
    const cost = Number(draftCost);
    const price = Number(draftPrice);
    if (!draftSymbol || !draftName || !Number.isFinite(cost) || !Number.isFinite(price)) return;
    setSaving(true);
    await saveHolding({
      symbol: draftSymbol,
      name: draftName,
      quantity: 100,
      costPrice: cost,
      riskLine: cost * 0.94,
      targetPrice: price * 1.05,
      note: "本地录入持仓，后续由持仓计划和事件引擎持续跟踪。",
    });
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
          <label>成本<input value={draftCost} onChange={(event) => setDraftCost(event.currentTarget.value)} /></label>
          <label>现价<input value={draftPrice} onChange={(event) => setDraftPrice(event.currentTarget.value)} /></label>
          <button className="primary-action" type="button" onClick={addHolding}>{saving ? "保存中" : "保存到 SQLite"}</button>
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
              <div className="disclaimer">{data.dailyReview.disclaimer}</div>
            </article>
          );
        })}
      </section>
    </>
  );
}

function ReviewPage({ data }: { data: CockpitDataState }) {
  const { dailyReview } = data;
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
        <pre className="markdown-preview">{dailyReview.markdown}</pre>
        <div className="disclaimer">{dailyReview.disclaimer}</div>
      </section>
      <TimelineCard events={data.events} />
    </>
  );
}

function SettingsPage({ data }: { data: CockpitDataState }) {
  const providers = data.providerHealth;
  return (
    <>
      <PageHead title="Settings 设置" lead="清楚展示数据源、AI Provider、隐私学习和本地存储控制权。" />
      <section className="grid cols-2">
        <div className="card">
          <div className="card-title"><h2>Market Data Providers</h2></div>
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
          {["TemplateProvider", "OpenAIProvider", "AnthropicProvider", "CodexCliProvider", "ClaudeCodeCliProvider"].map((provider, index) => (
            <div className="provider-row" key={provider}>
              <span>{provider}</span>
              <Badge tone={index === 0 ? "ai" : "default"}>{index === 0 ? "默认本地" : "未启用"}</Badge>
              <span className="meta">no external call</span>
            </div>
          ))}
        </div>
      </section>
    </>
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

function InsightPanel({ data }: { data: CockpitDataState }) {
  const insight = data.insight;
  return (
    <aside className="insight">
      <h2>AI Insight Panel</h2>
      <section className="insight-section"><Badge tone="ai">{insight.title}</Badge><p>{insight.summary}</p></section>
      <section className="insight-section"><Badge tone="warn">风险提醒</Badge><p>{insight.risks[0] ?? "当前没有主要风险提醒。"}</p></section>
      <section className="insight-section"><Badge tone="accent">观察点</Badge><p>{insight.watchPoints[0] ?? "继续观察数据源状态和事件变化。"}</p></section>
      <div className="disclaimer">{insight.disclaimer}</div>
    </aside>
  );
}

function App() {
  const [page, setPage] = useState<Page>("dashboard");
  const { data, loading, refresh, selectSymbol, saveHolding } = useCockpitData();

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
        <div className="search">Search stock / theme / event</div>
        <div className="source-strip"><SourceBadge source={data.source} />{data.warnings.slice(0, 1).map((warning) => <Badge tone="warn" key={warning}>{warning}</Badge>)}<Badge tone="ai">TemplateProvider</Badge></div>
      </header>
      <main className="main">
        {page === "dashboard" && <DashboardPage data={data} openDetail={() => setPage("detail")} />}
        {page === "watchlist" && <WatchlistPage data={data} loading={loading} refresh={refresh} openDetail={(symbol) => { selectSymbol(symbol); setPage("detail"); }} />}
        {page === "detail" && <StockDetailPage data={data} />}
        {page === "zone" && <ZonePage data={data} />}
        {page === "holdings" && <HoldingsPage data={data} saveHolding={saveHolding} />}
        {page === "review" && <ReviewPage data={data} />}
        {page === "settings" && <SettingsPage data={data} />}
      </main>
      <InsightPanel data={data} />
    </div>
  );
}

export default App;
