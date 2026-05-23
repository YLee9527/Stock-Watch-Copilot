import { useMemo, useState } from "react";
import type { MockQuote, StockStatus } from "./mocks/marketMock";
import { getCockpitSnapshot } from "./services/cockpitService";
import { calculateHoldingMetrics } from "./services/portfolioService";
import "./App.css";

type Page = "dashboard" | "watchlist" | "detail" | "zone" | "holdings" | "review" | "settings";

const cockpit = getCockpitSnapshot();
const { dailyReview, disclaimer, events, focusItems, holdings, intradayEvidence, quotes, zoneAnalysis } = cockpit;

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

function StockRow({ quote, onOpen }: { quote: MockQuote; onOpen?: () => void }) {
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

function EventCard({ eventId }: { eventId: string }) {
  const event = events.find((item) => item.id === eventId) ?? events[0];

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

function DashboardPage({ openDetail }: { openDetail: () => void }) {
  return (
    <>
      <PageHead title="Dashboard 首页驾驶舱" lead="先看结论，再进入证据。异常、风险和观察重点被放在行情数字之前。" />
      <section className="grid cols-3">
        <MetricCard title="市场温度" value="72 / 100" meta="偏热" tone="warn" />
        <MetricCard title="今日主线" value="3 active" meta="AI PCB / 液冷 / 国产算力" />
        <MetricCard title="持仓风险" value="2" meta="计划偏离" tone="down" />
      </section>
      <section className="grid main-right">
        <div className="card">
          <div className="card-title">
            <h2>正在异动</h2>
            <span className="meta">Event cards</span>
          </div>
          {events.map((event) => <EventCard key={event.id} eventId={event.id} />)}
        </div>
        <div className="card ai">
          <div className="card-title">
            <h2>今日观察重点</h2>
            <Badge tone="ai">Template Brief</Badge>
          </div>
          <div className="stack">
            {focusItems.map((item) => <div className="metric-row" key={item}><span>{item}</span></div>)}
          </div>
          <button className="primary-action" type="button" onClick={openDetail}>查看单股证据</button>
        </div>
      </section>
    </>
  );
}

function WatchlistPage({ openDetail }: { openDetail: () => void }) {
  const groups = useMemo(() => Array.from(new Set(quotes.map((quote) => quote.group))), []);

  return (
    <>
      <PageHead title="Watchlist 自选股" lead="按分组查看状态灯、事件标签和成交活跃度。" action="+ 添加股票" />
      <div className="tabs"><Badge tone="accent">全部</Badge>{groups.map((group) => <Badge key={group}>{group}</Badge>)}</div>
      <section className="card table-card">
        <div className="stock-row table-head">
          <span>股票</span><span>现价</span><span>涨跌幅</span><span>状态</span><span>标签</span><span>成交额</span>
        </div>
        {quotes.map((quote) => <StockRow key={quote.symbol} quote={quote} onOpen={openDetail} />)}
      </section>
    </>
  );
}

function StockDetailPage() {
  const quote = quotes[0];

  return (
    <>
      <PageHead title={`${quote.name} ${quote.symbol}`} lead="当前状态、关键依据、今日时间轴与计划对照集中在一页。" />
      <section className="detail-hero card">
        <div>
          <span className="meta">SinaFinanceProvider / Mock snapshot</span>
          <div className="price-line">
            <span className="num">{quote.price.toFixed(2)}</span>
            <span className="up num">{formatPercent(quote.changePercent)}</span>
            <StatusPill status={quote.status} />
          </div>
          <p>{events[0].summary} {events[0].risk}</p>
        </div>
        <div className="badge-list">{quote.tags.map((tag) => <Badge key={tag} tone="accent">{tag}</Badge>)}</div>
      </section>
      <section className="grid detail-grid">
        <div className="card">
          <div className="card-title"><h2>今日关键数据</h2></div>
          {["开盘 70.80", "昨收 70.70", "最高 74.50", "最低 70.10", "成交额 38.2 亿"].map((item) => <div className="metric-row" key={item}>{item}</div>)}
        </div>
        <div className="card chart-card">
          <div className="card-title"><h2>K 线 / 分时图</h2><Badge>占位</Badge></div>
          <div className="sparkline"><span /><span /><span /><span /><span /></div>
        </div>
      </section>
      <section className="card">
        <div className="card-title"><h2>盘中明细与资金行为</h2><Badge tone="accent">Sina capabilities</Badge></div>
        <div className="plan-grid">
          <span>成交分页 <b className="num">{intradayEvidence.pageCount}</b></span>
          <span>明细估算 <b className="num">{intradayEvidence.estimatedTradeRows}</b></span>
          <span>大单数量 <b className="num">{intradayEvidence.largeBillCount}</b></span>
          <span>大单金额 <b className="num">{intradayEvidence.largeBillAmountText}</b></span>
          <span>分价峰值 <b className="num">{intradayEvidence.priceDistributionPeak}</b></span>
          <span>{intradayEvidence.basicVariableNote}</span>
        </div>
      </section>
      <TimelineCard />
    </>
  );
}

function ZonePage() {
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

function HoldingsPage() {
  const [localHoldings, setLocalHoldings] = useState(holdings);
  const [draftSymbol, setDraftSymbol] = useState("sz002463");
  const [draftName, setDraftName] = useState("沪电股份");
  const [draftCost, setDraftCost] = useState("68.20");
  const [draftPrice, setDraftPrice] = useState("74.10");

  function addHolding() {
    const cost = Number(draftCost);
    const price = Number(draftPrice);
    if (!draftSymbol || !draftName || !Number.isFinite(cost) || !Number.isFinite(price)) return;
    setLocalHoldings((items) => [
      {
        symbol: draftSymbol,
        name: draftName,
        cost,
        price,
        target: price * 1.05,
        riskLine: cost * 0.94,
        plan: "本地录入持仓，后续由持仓计划和事件引擎持续跟踪。",
        status: price >= cost ? "watch" : "risk",
      },
      ...items,
    ]);
  }

  return (
    <>
      <PageHead title="Holdings & Plans" lead="把行情状态和个人交易计划放在同一个风险视图里。" action="+ 添加持仓" />
      <section className="card form-card">
        <div className="card-title"><h2>录入持仓</h2><Badge>Local draft</Badge></div>
        <div className="form-grid">
          <label>代码<input value={draftSymbol} onChange={(event) => setDraftSymbol(event.currentTarget.value)} /></label>
          <label>名称<input value={draftName} onChange={(event) => setDraftName(event.currentTarget.value)} /></label>
          <label>成本<input value={draftCost} onChange={(event) => setDraftCost(event.currentTarget.value)} /></label>
          <label>现价<input value={draftPrice} onChange={(event) => setDraftPrice(event.currentTarget.value)} /></label>
          <button className="primary-action" type="button" onClick={addHolding}>保存到当前视图</button>
        </div>
      </section>
      <section className="grid cols-2">
        {localHoldings.map((holding) => {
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
              <div className="disclaimer">{disclaimer}</div>
            </article>
          );
        })}
      </section>
    </>
  );
}

function ReviewPage() {
  return (
    <>
      <PageHead title="Review Timeline" lead="把盘中事件、风险提醒和计划偏离沉淀为复盘资产。" action="生成模板复盘" />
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
      <TimelineCard />
    </>
  );
}

function SettingsPage() {
  const providers = ["SinaFinanceProvider", "LocalCacheProvider", "MockProvider", "CustomProvider"];

  return (
    <>
      <PageHead title="Settings 设置" lead="清楚展示数据源、AI Provider、隐私学习和本地存储控制权。" />
      <section className="grid cols-2">
        <div className="card">
          <div className="card-title"><h2>Market Data Providers</h2></div>
          {providers.map((provider, index) => (
            <div className="provider-row" key={provider}>
              <span>{provider}</span>
              <Badge tone={index === 0 ? "up" : "default"}>{index === 0 ? "主源" : "备用/占位"}</Badge>
              <span className="meta">capabilities ready</span>
            </div>
          ))}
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

function TimelineCard() {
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

function PageHead({ title, lead, action }: { title: string; lead: string; action?: string }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1><p className="lead">{lead}</p></div>
      {action ? <button className="secondary-action" type="button">{action}</button> : <Badge>Updated 10:42:18</Badge>}
    </div>
  );
}

function InsightPanel() {
  return (
    <aside className="insight">
      <h2>AI Insight Panel</h2>
      <section className="insight-section"><Badge tone="ai">当前状态</Badge><p>AI PCB 相关标的仍在资金关注区，但最强标的与跟随标的之间差距扩大。</p></section>
      <section className="insight-section"><Badge tone="warn">风险提醒</Badge><p>热度上升会提高回撤敏感度。对已有计划，应优先看计划偏离。</p></section>
      <section className="insight-section"><Badge tone="accent">观察点</Badge><p>若放量后无法维持高位，状态应从强势降为观察或风险。</p></section>
      <div className="disclaimer">{disclaimer}</div>
    </aside>
  );
}

function App() {
  const [page, setPage] = useState<Page>("dashboard");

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
          <div className="health-row"><span>Sina realtime</span><span className="up">Ready</span></div>
          <div className="health-row"><span>AI Provider</span><span className="warn">Template</span></div>
        </div>
      </aside>
      <header className="topbar">
        <div className="search">Search stock / theme / event</div>
        <div className="source-strip"><Badge tone="up">SinaFinanceProvider</Badge><Badge>LocalCacheProvider</Badge><Badge tone="ai">TemplateProvider</Badge></div>
      </header>
      <main className="main">
        {page === "dashboard" && <DashboardPage openDetail={() => setPage("detail")} />}
        {page === "watchlist" && <WatchlistPage openDetail={() => setPage("detail")} />}
        {page === "detail" && <StockDetailPage />}
        {page === "zone" && <ZonePage />}
        {page === "holdings" && <HoldingsPage />}
        {page === "review" && <ReviewPage />}
        {page === "settings" && <SettingsPage />}
      </main>
      <InsightPanel />
    </div>
  );
}

export default App;
