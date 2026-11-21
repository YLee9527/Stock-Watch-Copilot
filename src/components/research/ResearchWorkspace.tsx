import { ConfirmDialog } from "../Popover";
import { Select } from "../Select";
import { researchPlugins, type ResearchPluginStatus, type ResearchPluginId } from "../../services/analysis/ResearchPluginService";
import { ResearchUsage, capabilityNames, type ResearchUsageData } from "./ResearchUsage";
import { hasScheduleIntent, type ScheduleContext, type TaskTarget } from "./taskSchedules";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { NormalizedQuote, StockCard, StockLane } from "../../types/domain";
import { identityKey } from "../../services/market/MarketDataService";
import { researchStockName } from "./researchStockName";
import type { SupportedLanguage } from "../../services/i18n/I18nService";
import { ResearchLink, ResearchMarkdown } from "./ResearchMarkdown";
import { researchElapsed, researchErrorMessage } from "./researchProgress";
import { HeaderIconButton } from "../HeaderIconButton";
import { ResearchOutline } from "./ResearchOutline";
import { TaskTree } from "./TaskTree";
import { taskTitle, useTaskOrganization } from "./taskOrganization";
import "./research.css";

type Task = {
  id: string;
  target?: TaskTarget | null;
  publicOnly?: boolean;
  selectionReferenceAvailable?: boolean;
  instrument: string;
  name: string;
  goal: string;
  scope: string;
  nextDue: number | null;
  capabilities: string | null;
  scheduled: boolean; taskMode?: "research" | "snapshot";
  scheduleEnabled: boolean;
};
type Run = {
  deliveryDecision?: boolean; wechatDelivery?: string | null;
  usage?: ResearchUsageData;
  id: string;
  question: string;
  status: string;
  report: string;
  model: string;
  error: string;
  created: number;
  started?: number | null;
  timeoutSeconds?: number;
  snapshot: string;
  reason: string;
  sources: string;
};
export type WorkspaceMode = "board" | "split" | "agent";
export type ResearchTarget = {
  instrument?: string;
  market: string;
  symbol: string;
  sequence: number;
  draft?: string;
  task?: string;
  run?: string;
};
export function ResearchWorkspace({
  cards,
  lanes,
  quotes,
  language,
  mode,
  onMode,
  target,
  onManageTasks,
}: {
  cards: StockCard[];
  lanes: StockLane[];
  quotes: ReadonlyMap<string, NormalizedQuote>;
  language: SupportedLanguage;
  mode: WorkspaceMode;
  onMode: (v: WorkspaceMode) => void;
  target: ResearchTarget | null;
  onManageTasks: (context?: ScheduleContext) => void;
}) {
  const zh = language === "zh-CN";
  const l = (cn: string, en: string) => (zh ? cn : en);
  const stocks = cards.filter((c) => ["SH", "SZ", "BJ"].includes(c.market));
  const [archives, setArchives] = useState<
    { id: string; name: string; removed: number; trades: number }[]
  >([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const capabilityMenu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const menu = capabilityMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  const [pluginStatus, setPluginStatus] = useState<ResearchPluginStatus | null>(null);
  const [capabilityChoices, setCapabilityChoices] = useState<Record<string, ResearchPluginId[]>>({});
  const [tasks, setTasks] = useState<Task[]>([]);
  const organization = useTaskOrganization();
  const pendingTitles = useRef(new Set<string>());
  const [runs, setRuns] = useState<Run[]>([]);
  const [selected, setSelected] = useState("");
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [selected]);
  const [instrument, setInstrument] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [plans, setPlans] = useState(false),
    [position, setPosition] = useState(false);
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [revision, refresh] = useState(0);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const native = isTauri();
  const current = tasks.find((t) => t.id === selected);
  const laneSelected = instrument.startsWith("LANE:");
  const lane = laneSelected ? lanes.find(item => `LANE:${item.id}` === instrument) : undefined;
  const laneMembers = new Set(stocks.map(card => card.laneId));
  const stock = laneSelected ? undefined :
    stocks.find((c) => `CN:${c.market}:${c.symbol}` === instrument) ?? stocks[0];
  const hasResearchObject = Boolean(stock || (lane && laneMembers.has(lane.id)));
  const stockName = (card: StockCard) => researchStockName(quotes.get(identityKey(card))?.name, card.name);
  useEffect(() => {
    if (!native || !stock || selected) {
      setArchives([]);
      return;
    }
    let active = true;
    void invoke<
      { id: string; name: string; removed: number; trades: number }[]
    >("research_archives", { market: stock.market, symbol: stock.symbol })
      .then((rows) => {
        if (active) setArchives(rows);
      })
      .catch((exc) => {
        if (active) setError(String(exc));
      });
    return () => {
      active = false;
    };
  }, [native, stock?.id, selected, revision]);
  const key = selected || (laneSelected ? `new:${instrument}` : `new:${stock?.market}:${stock?.symbol}`);
  const draft = drafts[key] ?? "";
  const savedCapabilities = (() => { try { return current?.capabilities ? JSON.parse(current.capabilities) as ResearchPluginId[] | null : null; } catch { return null; } })();
  const allowedCapabilities = capabilityChoices[key] ?? savedCapabilities ?? pluginStatus?.plugins.filter(p=>p.enabled).map(p=>p.id) ?? [];

  useEffect(() => {
    if (target) {
      const id = target.instrument ?? `CN:${target.market}:${target.symbol}`;
      setInstrument(id);
      setFilter(id);
      setSelected(target.task ?? "");
      if (target.task && target.draft) setDrafts(previous => ({ ...previous, [target.task!]: previous[target.task!] ?? target.draft! }));
      setRuns([]);
      setError("");
    }
  }, [target]);
  useEffect(() => {
    if (!native || mode === "board") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const [items, history, plugins] = await Promise.all([
          invoke<Task[]>("research_list"),
          selected
            ? invoke<Run[]>("research_history", { task: selected })
            : Promise.resolve([]),
          researchPlugins.status(),
        ]);
        if (active) {
          setPluginStatus(plugins);
          setTasks(items);
          setRuns(history);
        }
      } catch (e) {
        if (active) setError(String(e));
      } finally {
        if (active) timer = setTimeout(load, 2500);
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selected, revision, native, mode]);
  async function confirmDeleteTask() {
    if (!deleteTask || deleting) return;
    const { id } = deleteTask;
    setDeleting(true);
    setError("");
    try {
      await invoke("research_delete_task", { task: id });
      setTasks(previous => previous.filter(task => task.id !== id));
      if (selected === id) {
        setSelected("");
        setRuns([]);
      }
      setDrafts(previous => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      setCapabilityChoices(previous => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      pendingTitles.current.delete(id);
      organization.removeTask(id);
      refresh(previous => previous + 1);
    } catch (error) {
      const message = String(error);
      setError(message === "research_delete_running"
        ? l("任务正在执行。请取消本次运行或等它结束后再删除。", "Cancel the active run or wait for it to finish before deleting the task.")
        : message === "research_delete_batch_linked"
          ? l("此任务关联选股核查批次，已保留以维护该批次的记录。", "This task is linked to a stock-selection review batch and is needed for its history.")
          : message);
    } finally {
      setDeleteTask(null);
      setDeleting(false);
    }
  }

  function selectNewResearch(id: string) {
    setSelected(id);
    pendingTitles.current.add(id);
    void invoke<string | null>("research_generate_title", { task: id })
      .then(title => {
        if (pendingTitles.current.has(id) && title) organization.updateTask(id, { generatedTitle: title });
      })
      .catch(() => {})
      .finally(() => pendingTitles.current.delete(id));
  }

  async function submit() {
    if (
      busy ||
      open ||
      !draft.trim() ||
      !native ||
      (selected && !current) ||
      (!current && !hasResearchObject)
    )
      return;
    if (hasScheduleIntent(draft)) {
      const targetCard = current ? stocks.find(c => `CN:${c.market}:${c.symbol}` === current.instrument) : stock;
      onManageTasks({ task: current?.id, card: targetCard?.id, goal: current?.goal, prompt: draft, target: current ? current.target : lane ? { kind: "lane", lane: lane.id } : undefined });
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (current)
        await invoke("research_ask", { task: current.id, prompt: draft, capabilities: allowedCapabilities });
      else if (lane) {
        const id = await invoke<string>("research_create", {
          request: { lane: lane.id, goal: draft, capabilities: allowedCapabilities, language },
        });
        selectNewResearch(id);
      }
      else if (stock) {
        const id = await invoke<string>("research_create", {
          request: {
            market: stock.market,
            symbol: stock.symbol,
            name: stockName(stock),
            goal: draft,
            capabilities: allowedCapabilities,
            language,
            card: stock.id,
            scope: {
              plans,
              position,
              tradesFrom: from || null,
              tradesTo: to || null,
            },
          },
        });
        selectNewResearch(id);
      }
      setDrafts((d) => ({ ...d, [key]: "" }));
      refresh((n) => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    setPlans(false);
    setPosition(false);
    setFrom("");
    setTo("");
  }, [stock?.id, selected]);
  const privateScope = current
    ? /true|"tradesFrom":"[0-9]/.test(current.scope)
    : !laneSelected && (plans || position || !!from);
  useEffect(() => {
    if (target?.run && runs.some((r) => r.id === target.run)) {
      document
        .getElementById("research-run-" + target.run)
        ?.scrollIntoView({ block: "nearest" });
      void invoke("research_mark_seen", { run: target.run }).catch((e) =>
        setError(String(e)),
      );
    }
  }, [target?.run, runs.length, selected]);
  const open = runs.some(
    (r) => r.status === "queued" || r.status === "running",
  );
  const statuses: Record<string, string> = {
    queued: l("排队中", "Queued"),
    running: l("研究中", "Researching"),
    completed: l("已完成", "Completed"),
    failed: l("失败", "Failed"),
    cancelled: l("已取消", "Cancelled"),
    interrupted: l("已中断", "Interrupted"),
  };
  const taskName = (task: Task) => researchStockName(
    quotes.get(task.instrument.replace(/^CN:/, ""))?.name,
    stocks.find(c => `CN:${c.market}:${c.symbol}` === task.instrument)?.name,
    task.name,
  );
  const visibleTasks = tasks.filter(t => !filter || t.instrument === filter);
  return (
    <section
      className={"research-workspace " + mode}
      aria-label={l("Agent 工作台", "Agent workspace")}
    >
      <header className="research-header">
        <div className="research-brand"><span className="app-logo research-brand-icon" aria-hidden="true" />
          <strong>{l("研究工作台", "Research workspace")}</strong>
          <span className="research-header-hint">{l("发现 · 核验 · 跟踪", "Explore · Verify · Track")}</span>
        </div>
        <div>
          <HeaderIconButton icon="tasks" label={l("任务管理", "Task manager")} onClick={() => onManageTasks()} />
          <HeaderIconButton
            icon={mode === "split" ? "expand" : "split"}
            label={mode === "split" ? l("展开工作台", "Expand workspace") : l("与看板并排", "Split view")}
            onClick={() => onMode(mode === "split" ? "agent" : "split")}
          />
        </div>
      </header>
      <div className="research-layout">
        <nav
          className="research-nav"
          aria-label={l("研究任务", "Research tasks")}
        >
          <div className="research-nav-heading"><strong>{l("我的研究", "My research")}</strong><span>{tasks.length}</span></div>
          <button
            className="research-new-button"
            onClick={() => {
              setSelected("");
              setRuns([]);
              setError("");
            }}
          >
            {l("＋ 新建研究", "+ New research")}
          </button>
          {filter && (
            <button onClick={() => setFilter("")}>
              {l("显示全部任务", "Show all tasks")}
            </button>
          )}
          <input className="research-search" type="search" value={search} onChange={e => setSearch(e.target.value)}
            aria-label={l("搜索研究任务", "Search research tasks")} placeholder={l("搜索股票或研究问题", "Search stocks or questions")} />
          <div className="research-task-list">
            <TaskTree tasks={visibleTasks} lanes={lanes} zh={zh} selected={selected}
              name={taskName} organization={organization} search={search}
              status={task => task.scheduleEnabled ? l("持续跟踪中", "Tracking enabled") : ""}
              onSelect={task => { setRuns([]); setSelected(task.id); setError(""); }}
              onDelete={native ? setDeleteTask : undefined} />
          </div>
        </nav>
        <div className="research-main">
          <div className="research-reading-area">
          <div ref={scrollRef} className="research-scroll">
            {!current && archives.length > 0 && (
              <details className="research-scope">
                <summary>
                  {l("恢复已移除卡片的交易档案", "Restore removed-card trades")}
                </summary>
                {archives.map((archive) => (
                  <div key={archive.id}>
                    {new Date(archive.removed * 1000).toLocaleString(language)}{" "}
                    · {archive.trades} {l("笔交易", "trades")}
                    <button
                      disabled={busy}
                      onClick={async () => {
                        if (!stock) return;
                        setBusy(true);
                        try {
                          await invoke("research_restore_archive", {
                            archive: archive.id,
                            card: stock.id,
                          });
                          refresh((n) => n + 1);
                        } catch (exc) {
                          setError(String(exc));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {l(
                        "恢复交易并关联原任务",
                        "Restore trades and link previous tasks",
                      )}
                    </button>
                  </div>
                ))}
              </details>
            )}
            {current ? (
              <>
                <div className="research-task-header">
                <div className="research-eyebrow">{current.target?.kind === "lane" && !current.scheduled ? l("栏目研究", "LANE RESEARCH") : current.instrument.startsWith("TASK:") ? l("定时任务", "SCHEDULED TASK") : l("个股研究", "STOCK RESEARCH")} · {taskName(current)}{current.instrument.startsWith("TASK:") ? "" : ` · ${current.instrument.split(":").slice(1).join(" ")}`}</div>
                <h2>{taskTitle(current, organization.organization)}</h2>
                <div className="research-task-toolbar">
                {current.publicOnly && <p className="research-meta">{l("来自选股的公开研究：保留原始规则和资料上下文，不读取计划价、持仓或交易。", "Public selection research retains original rules and source context; plans, positions and trades are not read.")}{current.selectionReferenceAvailable === false && l(" 原选股链接已不可用，任务仍保留独立冻结上下文。", " The original selection link is unavailable; this task retains its independent frozen context.")}</p>}
                <span className="research-meta">{runs.length} {current.instrument.startsWith("TASK:") || current.taskMode === "snapshot" ? l("次执行记录", "runs") : l("次研究记录", "research runs")}</span>
                <button className="ghost-btn research-schedule" disabled={current.publicOnly} title={current.publicOnly ? l("公开候选研究暂不设定时任务", "Public candidate research is not scheduled") : undefined} onClick={() => onManageTasks({ task: current.id, card: stocks.find(c => `CN:${c.market}:${c.symbol}` === current.instrument)?.id, goal: current.goal, target: current.target })}>
                  {current.scheduled ? current.scheduleEnabled ? l("定时计划已启用 · 管理", "Schedule enabled · Manage") : l("定时计划已暂停 · 管理", "Schedule paused · Manage") : l("设置定时任务", "Schedule this research")}
                </button>
                {current.nextDue && (
                  <small>
                    {l("下次运行（北京时间）", "Next run (Asia/Shanghai)")}{" "}
                    {new Date(current.nextDue * 1000).toLocaleString(language, { timeZone: "Asia/Shanghai" })}
                  </small>
                )}
                </div>
                </div>
                {runs.map((r) => (
                  <article className="research-run" id={"research-run-" + r.id} key={r.id}>
                    <div className="research-run-toolbar">
                    <div className="research-run-meta">
                      <span className={"research-status " + r.status}>{statuses[r.status] ?? r.status}</span>
                      <time dateTime={new Date(r.created * 1000).toISOString()}>{new Date(r.created * 1000).toLocaleString(language)}</time>
                      <span>{r.model === "local-data-snapshot" ? l("行情快照", "Quote snapshot") : r.model}</span>
                      {r.wechatDelivery && <span>{l("微信：", "WeChat: ")}{r.wechatDelivery === "suppressed" && r.deliveryDecision === false ? l("未满足发送条件", "Delivery condition not met") : ({ sent: l("已发送", "Sent"), pending: l("待发送", "Pending"), sending: l("发送中", "Sending"), unknown: l("投递结果未知", "Delivery unknown"), failed: l("投递失败", "Failed"), cancelled: l("已取消发送", "Cancelled"), suppressed: l("未发送", "Not sent") } as Record<string, string>)[r.wechatDelivery] ?? r.wechatDelivery}</span>}
                    </div>
                    {r.report && <button type="button" className="research-copy" onClick={async () => {
                      try { await navigator.clipboard.writeText(r.report); setCopied(r.id); }
                      catch { setError(l("复制失败，请选择报告文字复制", "Copy failed. Select and copy the report text.")); }
                    }}>{copied === r.id ? l("已复制 Markdown", "Markdown copied") : l("复制报告", "Copy report")}</button>}
                    </div>
                    {r.reason && (
                      <p>
                        <strong>{r.reason}</strong>
                      </p>
                    )}
                    {r.report && (
                      <ResearchMarkdown text={r.report} />
                    )}
                    <div className="research-run-details">
                    {r.sources !== "[]" && (
                      <details>
                        <summary>{l("查看证据", "View evidence")}</summary>
                        {(
                          JSON.parse(r.sources) as {
                            url: string;
                            excerpt: string;
                            published: string;
                            period: string;
                            verified: boolean;
                            sourceCheckVersion?: string;
                          }[]
                        ).map((s, i) => (
                          <blockquote key={i}>
                            <small>
                              {s.verified
                                ? s.sourceCheckVersion === "document-text-1"
                                  ? l("原文片段已匹配", "Excerpt matched")
                                  : l("旧版片段匹配，尚未按当前规则复核", "Earlier excerpt check; not rechecked under current rules")
                                : l("待核实线索", "Unverified lead")}{" "}
                              · {s.published} {s.period}
                            </small>
                            <p>{s.excerpt}</p>
                            <ResearchLink url={s.url}>{s.url}</ResearchLink>
                          </blockquote>
                        ))}
                      </details>
                    )}
                    {r.snapshot !== "{}" && (
                      <details>
                        <summary>{l("本次输入快照", "Input snapshot")}</summary>
                        <pre className="research-snapshot">
                          {JSON.stringify(JSON.parse(r.snapshot), null, 2)}
                        </pre>
                      </details>
                    )}
                    </div>
                    {open && ["running", "queued"].includes(r.status) && <p className="research-run-progress" role="status">{r.status === "queued" ? l("任务已排队，等待研究组件就绪…", "Queued, waiting for the research runtime…") : l("正在分析资料并整理报告，可展开下方查看实际工具调用…", "Analyzing information and preparing your report; expand activity below for actual tool calls…")}</p>}
                    {r.status === "running" && r.started && <p className="research-meta" role="status">
                      {l("已运行", "Elapsed")} {researchElapsed(r.started)}
                      {r.timeoutSeconds && <> · {l("最长", "Limit")} {r.timeoutSeconds / 60} {l("分钟", "minutes")}</>}
                    </p>}
                    {r.error && <p role="alert">{researchErrorMessage(r.error, zh)}</p>}
                    {["running", "queued"].includes(r.status) && (
                      <button
                        onClick={async () => {
                          try {
                            await invoke("research_cancel", { run: r.id });
                            refresh((n) => n + 1);
                          } catch (exc) {
                            setError(String(exc));
                          }
                        }}
                      >
                        {l("取消本次运行", "Cancel run")}
                      </button>
                    )}
                    {["failed", "interrupted"].includes(r.status) && (
                      <button
                        disabled={busy || open}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await invoke("research_retry", { run: r.id });
                            refresh((n) => n + 1);
                          } catch (exc) {
                            setError(String(exc));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {l(
                          "以当前资料重试（计入额度）",
                          "Retry with current data (counts toward budget)",
                        )}
                      </button>
                    )}
                    <ResearchUsage usage={r.usage} running={r.status === "running"} zh={zh} />
                    <details className="research-run-prompt">
                      <summary>{l("本次提示词", "Prompt for this run")}</summary>
                      <p>{r.question}</p>
                    </details>
                  </article>
                ))}
              </>
            ) : (
              <>
                <div className="research-welcome">
                <span className="app-logo research-welcome-icon" aria-hidden="true" />
                <div className="research-eyebrow">{l("从问题到有依据的判断", "FROM QUESTIONS TO EVIDENCE")}</div>
                <h2>{l("新建研究", "New research")}</h2>
                <p>{l("选择单只股票或一个看板栏目，提出问题，并在同一任务中继续追问或持续跟踪。", "Choose a stock or a watchboard lane, ask a question, and follow up or track changes in the same task.")}</p>
                </div>
                <div className="research-new-form">
                <label className="research-security">
                  {l("研究对象", "Research target")}{" "}
                  <Select
                    value={laneSelected ? instrument : stock ? `CN:${stock.market}:${stock.symbol}` : ""}
                    onChange={(e) => {
                      setInstrument(e.target.value);
                      setFilter("");
                    }}
                  >
                    {!stocks.length && (
                      <option value="" disabled>
                        {l("先向看板添加 A 股", "Add an A-share stock first")}
                      </option>
                    )}
                    {stocks.length > 0 && <optgroup label={l("单只股票", "Individual stocks")}>{stocks.map((c) => (
                      <option key={c.id} value={`CN:${c.market}:${c.symbol}`}>
                        {stockName(c)} · {c.symbol}
                      </option>
                    ))}</optgroup>}
                    {lanes.length > 0 && <optgroup label={l("看板栏目", "Watchboard lanes")}>{lanes.map(item => (
                      <option key={item.id} value={`LANE:${item.id}`} disabled={!laneMembers.has(item.id)}>
                        {item.name}{!laneMembers.has(item.id) && l(" · 无 A 股", " · No A-shares")}
                      </option>
                    ))}</optgroup>}
                    {laneSelected && !lane && <option value={instrument} disabled>{l("栏目已移除", "Lane removed")}</option>}
                  </Select>
                </label>
                {laneSelected ? <p className="research-meta">{l("按每次执行时栏目内的 A 股成员研究，仅使用公开数据。", "Uses public data for the lane’s A-share members at the time of each run.")}</p> : <details className="research-scope">
                  <summary>
                    {l("本任务允许使用的数据", "Data shared for this task")}
                  </summary>
                  <label>
                    <input
                      type="checkbox"
                      checked={plans}
                      onChange={(e) => setPlans(e.target.checked)}
                    />
                    {l("计划价", "Planned prices")}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={position}
                      onChange={(e) => setPosition(e.target.checked)}
                    />
                    {l("持仓与收益摘要", "Position and returns")}
                  </label>
                  <label>
                    {l("成交记录日期范围", "Trade date range")}{" "}
                    <input
                      type="date"
                      value={from}
                      onChange={(e) => setFrom(e.target.value)}
                    />{" "}
                    –{" "}
                    <input
                      type="date"
                      value={to}
                      min={from}
                      onChange={(e) => setTo(e.target.value)}
                    />
                  </label>
                </details>}
                <div className="research-suggestions">
                  <span>{l("试试这些研究方向", "Explore a question")}</span>
                  {(laneSelected
                    ? [l("对比栏目内股票近期表现，核查差异背后的公开信息", "Compare recent performance across the lane and verify what explains the differences"), l("汇总栏目内公司的近期重要公告与主要风险", "Summarize recent material announcements and key risks across the lane")]
                    : [l("分析未来半年业务增长的驱动因素与主要风险", "Analyze growth drivers and key risks over the next six months"), l("近期股价变化有哪些可核实的原因？", "What verified factors explain recent price changes?"), l("结合最新财报，分析盈利能力与现金流质量", "Assess profitability and cash flow using the latest financial report")]).map(question => <button type="button" key={question} onClick={() => setDrafts(d => ({ ...d, [key]: question }))}>{question}<span aria-hidden="true">↗</span></button>)}
                </div>
                </div>
              </>
            )}
          </div>
          {current && runs.length > 0 && <ResearchOutline key={current.id} runs={runs} scrollRef={scrollRef}
            label={l("对话索引", "Conversation outline")} untitled={l("未命名记录", "Untitled entry")}
            language={language} statuses={statuses} />}
          </div>
          <form
            className="research-compose"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {error && <p role="alert">{error}</p>}
            <textarea
              aria-label={l("研究问题", "Research question")}
              maxLength={4000}
              onKeyDown={e => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!open && !(Boolean(from) !== Boolean(to) || from > to)) void submit();
                }
              }}
              value={draft}
              onChange={(e) =>
                setDrafts((d) => ({ ...d, [key]: e.target.value }))
              }
              placeholder={
                current
                  ? current.taskMode === "snapshot" ? l("输入新标题可重新生成行情快照；分析请在任务管理切换为模型报告。", "Enter a title to regenerate quotes; switch to model reporting in Task manager for analysis.") : l("继续追问这项研究…", "Ask a follow-up…")
                  : l(
                      "你想了解这只股票的什么？",
                      "What would you like to research?",
                    )
              }
            />
            <footer>
              <div className="research-compose-options">
              <small>
                {native
                  ? privateScope
                    ? l("含已选择的个人数据", "Selected personal data")
                    : l("公开资料", "Public data")
                  : l(
                      "研究执行需要桌面应用",
                      "Run research in the desktop app",
                    )}
              </small>
              <details ref={capabilityMenu} className="research-capability-menu" onKeyDown={e=>{if(e.key === "Escape") e.currentTarget.open=false;}}>
                <summary><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 7h16M4 17h16M8 4v6M16 14v6" /></svg>{l("研究能力", "Capabilities")}<span>{allowedCapabilities.filter(id=>pluginStatus?.runtime.ready && pluginStatus.plugins.some(p=>p.id===id && p.enabled) && (id!=="mcp" || !!pluginStatus.mcp) && !(privateScope && (id==="web" || id==="mcp"))).length}</span><span aria-hidden="true" className="research-capability-chevron">⌃</span></summary>
                <div className="research-capability-panel">
            <fieldset className="research-capabilities" disabled={busy || open || !pluginStatus}>
              <legend className="sr-only">{l("本次允许使用", "Allowed for this run")}</legend>
              {Object.entries(capabilityNames).map(([raw,names])=>{
                const id=raw as ResearchPluginId;
                const installed=pluginStatus?.plugins.find(p=>p.id===id);
                const privateBlocked=privateScope && (id==="web" || id==="mcp");
                const available=installed?.enabled && pluginStatus?.runtime.ready && (id!=="mcp" || !!pluginStatus?.mcp);
                return <label key={id} className={!available || privateBlocked ? "research-capability-unavailable" : undefined}><input type="checkbox" checked={Boolean(available && !privateBlocked && allowedCapabilities.includes(id))} disabled={!available || privateBlocked} onChange={e=>setCapabilityChoices(c=>({...c,[key]:e.target.checked?[...allowedCapabilities,id]:allowedCapabilities.filter(v=>v!==id)}))}/>{names[zh?0:1]}{(!available || privateBlocked) && <small> · {privateBlocked?l("私有资料限制","Private data"):!installed?.installedVersion?l("未安装","Not installed"):l("未就绪","Not ready")}</small>}</label>;
              })}
              <small>{l("按需调用，选择随任务保存。更多配置见设置 → 插件。", "Used as needed; choices are saved with the task. Configure in Settings → Plugins.")}</small>
            </fieldset>
                </div>
              </details>
              </div>
              <small className="research-compose-shortcut">{l("⌘ / Ctrl + Enter 发送", "⌘ / Ctrl + Enter to send")}</small>
              <button
                disabled={
                  (!current && !laneSelected && (Boolean(from) !== Boolean(to) || from > to)) ||
                  !native ||
                  busy ||
                  open ||
                  (!!selected && !current) ||
                  !draft.trim() ||
                  (!hasResearchObject && !current)
                }
              >
                {current ? current.taskMode === "snapshot" ? l("生成快照", "Generate snapshot") : l("追问", "Ask") : l("开始研究", "Start research")}
              </button>
            </footer>
          </form>
        </div>
      </div>
      <ConfirmDialog open={Boolean(deleteTask)} title={l("删除任务", "Delete task")}
        message={deleteTask ? l(
          `将永久删除「${taskTitle(deleteTask, organization.organization)}」及其对话、报告、执行记录和定时计划。`,
          `Permanently delete “${taskTitle(deleteTask, organization.organization)}” and its conversation, reports, run history, and schedule.`
        ) : ""}
        confirmText={l("确认删除", "Confirm deletion")} disabled={deleting}
        onCancel={() => { if (!deleting) setDeleteTask(null); }}
        onConfirm={() => void confirmDeleteTask()} />
    </section>
  );
}
