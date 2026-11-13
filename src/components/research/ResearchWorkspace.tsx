import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { StockCard } from "../../types/domain";
import type { SupportedLanguage } from "../../services/i18n/I18nService";
import "./research.css";

type Task = {
  id: string;
  instrument: string;
  name: string;
  goal: string;
  scope: string;
  hours: number;
  nextDue: number | null;
};
type Run = {
  id: string;
  question: string;
  status: string;
  report: string;
  model: string;
  error: string;
  created: number;
  snapshot: string;
  reason: string;
  sources: string;
};
export type WorkspaceMode = "board" | "split" | "agent";
export type ResearchTarget = {
  market: string;
  symbol: string;
  sequence: number;
  task?: string;
  run?: string;
};
export function ResearchWorkspace({
  cards,
  language,
  mode,
  onMode,
  target,
}: {
  cards: StockCard[];
  language: SupportedLanguage;
  mode: WorkspaceMode;
  onMode: (v: WorkspaceMode) => void;
  target: ResearchTarget | null;
}) {
  const zh = language === "zh-CN";
  const l = (cn: string, en: string) => (zh ? cn : en);
  const stocks = cards.filter((c) => ["SH", "SZ", "BJ"].includes(c.market));
  const [archives, setArchives] = useState<
    { id: string; name: string; removed: number; trades: number }[]
  >([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [selected, setSelected] = useState("");
  const [instrument, setInstrument] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [plans, setPlans] = useState(false),
    [position, setPosition] = useState(false);
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [filter, setFilter] = useState("");
  const native = isTauri();
  const current = tasks.find((t) => t.id === selected);
  const stock =
    stocks.find((c) => `CN:${c.market}:${c.symbol}` === instrument) ??
    stocks[0];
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
  const key = selected || `new:${stock?.market}:${stock?.symbol}`;
  const draft = drafts[key] ?? "";
  useEffect(() => {
    if (target) {
      const id = `CN:${target.market}:${target.symbol}`;
      setInstrument(id);
      setFilter(id);
      setSelected(target.task ?? "");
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
        const [items, history] = await Promise.all([
          invoke<Task[]>("research_list"),
          selected
            ? invoke<Run[]>("research_history", { task: selected })
            : Promise.resolve([]),
        ]);
        if (active) {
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
  async function submit() {
    if (
      busy ||
      !draft.trim() ||
      !native ||
      (selected && !current) ||
      (!current && !stock)
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (current)
        await invoke("research_ask", { task: current.id, prompt: draft });
      else if (stock) {
        const id = await invoke<string>("research_create", {
          request: {
            market: stock.market,
            symbol: stock.symbol,
            name: stock.name,
            goal: draft,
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
        setSelected(id);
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
    : plans || position || !!from;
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
  return (
    <section
      className={"research-workspace " + mode}
      aria-label={l("Agent 工作台", "Agent workspace")}
    >
      <header className="research-header">
        <strong>{l("研究工作台", "Research workspace")}</strong>
        <div>
          <button onClick={() => onMode(mode === "split" ? "agent" : "split")}>
            {mode === "split"
              ? l("展开工作台", "Expand")
              : l("与看板并排", "Split view")}
          </button>
          <button
            aria-label={l("返回看板", "Back to board")}
            onClick={() => onMode("board")}
          >
            ×
          </button>
        </div>
      </header>
      <div className="research-layout">
        <nav
          className="research-nav"
          aria-label={l("研究任务", "Research tasks")}
        >
          <button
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
          {tasks
            .filter((t) => !filter || t.instrument === filter)
            .map((t) => (
              <button
                key={t.id}
                aria-current={selected === t.id ? "page" : undefined}
                onClick={() => {
                  setRuns([]);
                  setSelected(t.id);
                  setError("");
                }}
              >
                <small>
                  {t.name} · {t.instrument.split(":").pop()}
                </small>
                {t.goal}
              </button>
            ))}
        </nav>
        <div className="research-main">
          <div className="research-scroll">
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
                <h2>{current.goal}</h2>
                <div className="research-meta">
                  {current.name} · {current.instrument}
                </div>
                <label className="research-schedule">
                  {l("持续跟踪", "Tracking")}{" "}
                  <select
                    value={current.hours}
                    onChange={async (e) => {
                      const hours = Number(e.target.value);
                      try {
                        await invoke("research_schedule", {
                          task: current.id,
                          hours,
                        });
                        refresh((n) => n + 1);
                      } catch (exc) {
                        setError(String(exc));
                      }
                    }}
                  >
                    <option value={0}>{l("关闭", "Off")}</option>
                    <option value={24}>
                      {l("每 24 小时", "Every 24 hours")}
                    </option>
                    <option value={168}>{l("每 7 天", "Every 7 days")}</option>
                  </select>
                </label>
                {current.nextDue && (
                  <small>
                    {l("下次运行", "Next run")}{" "}
                    {new Date(current.nextDue * 1000).toLocaleString(language)}
                  </small>
                )}
                {runs.map((r) => (
                  <article id={"research-run-" + r.id} key={r.id}>
                    <div className="research-meta">
                      {statuses[r.status] ?? r.status} ·{" "}
                      {new Date(r.created * 1000).toLocaleString(language)}{" "}
                      {r.model}
                    </div>
                    <h3>{r.question}</h3>
                    {r.snapshot !== "{}" && (
                      <details>
                        <summary>{l("本次输入快照", "Input snapshot")}</summary>
                        <pre className="research-report">
                          {JSON.stringify(JSON.parse(r.snapshot), null, 2)}
                        </pre>
                      </details>
                    )}
                    {r.reason && (
                      <p>
                        <strong>{r.reason}</strong>
                      </p>
                    )}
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
                          }[]
                        ).map((s, i) => (
                          <blockquote key={i}>
                            <small>
                              {s.verified
                                ? l("原文片段已匹配", "Excerpt matched")
                                : l("待核实线索", "Unverified lead")}{" "}
                              · {s.published} {s.period}
                            </small>
                            <p>{s.excerpt}</p>
                            <code>{s.url}</code>
                          </blockquote>
                        ))}
                      </details>
                    )}
                    {r.report && (
                      <div className="research-report">{r.report}</div>
                    )}
                    {r.error && <p role="alert">{r.error}</p>}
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
                  </article>
                ))}
              </>
            ) : (
              <>
                <h2>{l("新建个股研究", "New stock research")}</h2>
                <label>
                  {l("研究对象", "Security")}{" "}
                  <select
                    value={stock ? `CN:${stock.market}:${stock.symbol}` : ""}
                    onChange={(e) => {
                      setInstrument(e.target.value);
                      setFilter("");
                    }}
                  >
                    {!stocks.length && (
                      <option>
                        {l("先向看板添加 A 股", "Add an A-share stock first")}
                      </option>
                    )}
                    {stocks.map((c) => (
                      <option key={c.id} value={`CN:${c.market}:${c.symbol}`}>
                        {c.name} · {c.symbol}
                      </option>
                    ))}
                  </select>
                </label>
                <details className="research-scope">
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
                </details>
              </>
            )}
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
              value={draft}
              onChange={(e) =>
                setDrafts((d) => ({ ...d, [key]: e.target.value }))
              }
              placeholder={
                current
                  ? l("继续追问这项研究…", "Ask a follow-up…")
                  : l(
                      "你想了解这只股票的什么？",
                      "What would you like to research?",
                    )
              }
            />
            <footer>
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
              <button
                disabled={
                  (!current && (Boolean(from) !== Boolean(to) || from > to)) ||
                  !native ||
                  busy ||
                  open ||
                  (!!selected && !current) ||
                  !draft.trim() ||
                  (!stock && !current)
                }
              >
                {current ? l("追问", "Ask") : l("开始研究", "Start research")}
              </button>
            </footer>
          </form>
        </div>
      </div>
    </section>
  );
}
