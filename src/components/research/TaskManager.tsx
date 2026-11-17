import { Select } from "../Select";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { StockCard } from "../../types/domain";
import type { SupportedLanguage } from "../../services/i18n/I18nService";
import { defaultSchedule, scheduleDescription, type ManagedTask, type ResearchSchedule, type ScheduleContext } from "./taskSchedules";
import "./taskManager.css";

export function TaskManager({ cards, language, context, notificationsEnabled, onEnableNotifications, onClose, onOpenResearch }: {
  cards: StockCard[]; language: SupportedLanguage; context: ScheduleContext;
  notificationsEnabled: boolean; onEnableNotifications: () => Promise<boolean>;
  onClose: () => void; onOpenResearch: (task: ManagedTask) => void;
}) {
  const zh = language === "zh-CN", l = (cn: string, en: string) => zh ? cn : en;
  const stocks = cards.filter(c => ["SH", "SZ", "BJ"].includes(c.market));
  const [tasks, setTasks] = useState<ManagedTask[]>([]), [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [revision, refresh] = useState(0);
  const [filter, setFilter] = useState("all"), [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ScheduleContext | null>(context.task || context.prompt ? context : null);
  const [card, setCard] = useState(context.card ?? stocks[0]?.id ?? "");
  const [goal, setGoal] = useState(context.goal ?? ""), [prompt, setPrompt] = useState(context.prompt ?? "");
  const [schedule, setSchedule] = useState<ResearchSchedule>({ ...defaultSchedule });
  const [enabled, setEnabled] = useState(true), [confirmRemove, setConfirmRemove] = useState("");
  const [notice, setNotice] = useState("");
  const native = isTauri();
  const initialHydrated = useRef(false);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    if (!native) return;
    let active = true, timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const rows = await invoke<ManagedTask[]>("research_schedules");
        if (active) setTasks(rows);
      } catch (e) { if (active) setError(String(e)); }
      finally { if (active) timer = setTimeout(load, 5000); }
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [native, revision]);
  useEffect(() => {
    if (!context.task || initialHydrated.current) return;
    const task = tasks.find(t => t.id === context.task);
    if (task) { initialHydrated.current = true; setGoal(task.goal); setSchedule(task.schedule); setEnabled(task.enabled); setCard(task.card); }
  }, [context.task, tasks]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", listener); return () => window.removeEventListener("keydown", listener);
  }, [busy, onClose]);
  const date = (stamp: number | null) => stamp ? new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" }).format(stamp * 1000) : "—";
  async function action(task: ManagedTask, action: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      await invoke("research_schedule_action", { task: task.id, action });
      setConfirmRemove(""); refresh(n => n + 1);
      setNotice(action === "run" ? l("已加入执行队列，将使用模型额度。", "Queued; model usage applies.") : l("任务计划已更新。", "Schedule updated."));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  function edit(task?: ManagedTask) {
    setEditing(task ? { task: task.id, card: task.card } : {});
    setCard(task?.card ?? stocks[0]?.id ?? ""); setGoal(task?.goal ?? "");
    setSchedule(task?.schedule ?? { ...defaultSchedule }); setEnabled(task?.enabled ?? true);
    setPrompt(""); setError(""); setNotice("");
  }
  async function draft() {
    if (!prompt.trim() || !card) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const proposal = await invoke<{ card?: string; goal: string; schedule: ResearchSchedule }>("research_schedule_draft", { text: prompt, card });
      if (proposal.card && editing?.task && proposal.card !== card) throw new Error(l("已有研究不能切换股票，请新建任务。", "Create a new task to research a different stock."));
      if (proposal.card) setCard(proposal.card);
      setGoal(proposal.goal); setSchedule(proposal.schedule);
      setNotice(l("DSH 已生成草案，请核对时间和研究要求，再保存。", "DSH draft ready. Review the schedule and instructions before saving."));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function save() {
    if (!goal.trim() || !card) return;
    setBusy(true); setError("");
    try {
      await invoke("research_schedule_save", { request: { task: editing?.task ?? null, card, goal: goal.trim(), language, schedule, enabled } });
      setEditing(null); refresh(n => n + 1); setNotice(l("定时任务已保存。", "Scheduled task saved."));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function enableNotifications() {
    setBusy(true); setError(""); setNotice("");
    try {
      const granted = await onEnableNotifications();
      if (granted) setNotice(l("系统通知已开启，定时研究完成或失败时会提醒。", "System notifications enabled for scheduled research results."));
      else setError(l("通知权限未开启，请在 macOS 系统设置 → 通知中允许本应用通知。", "Allow notifications for this app in macOS System Settings → Notifications."));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  const visible = tasks.filter(t => (filter === "all" || (filter === "active" ? t.enabled : filter === "paused" ? !t.enabled : !!t.error || t.lastStatus === "failed" || t.lastStatus === "interrupted")) && `${t.name} ${t.instrument} ${t.goal}`.toLowerCase().includes(search.toLowerCase()));
  const statuses: Record<string, string> = { queued: l("排队中", "Queued"), running: l("执行中", "Running"), completed: l("已完成", "Completed"), failed: l("失败", "Failed"), interrupted: l("已中断", "Interrupted"), cancelled: l("已取消", "Cancelled") };
  return <div className="dialog-backdrop task-manager-backdrop" onClick={() => { if (!busy) onClose(); }}>
    <section ref={dialog} className="task-manager" onKeyDown={event => {
      if (event.key !== "Tab") return;
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)") ?? []).filter(el => el.offsetParent !== null);
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }} role="dialog" aria-modal="true" aria-label={l("任务管理", "Task manager")} onClick={e => e.stopPropagation()}>
      <header className="task-manager-header"><div><h2>{l("任务管理", "Task manager")}</h2><p>{l("统一管理研究计划与运行结果", "Research schedules and execution history")}</p></div><button className="ghost-btn" disabled={busy} onClick={onClose} aria-label={l("关闭任务管理", "Close task manager")}>×</button></header>
      <div className="task-manager-notes">{l("北京时间 · 应用运行时执行；当天错过的任务恢复后补跑一次，更早的周期跳过。暂停或删除计划会取消排队中的自动执行，正在运行的研究会继续完成。", "Asia/Shanghai · Runs while the app is running. Missed recurring tasks catch up only on the same day. Pausing/removing cancels queued automatic runs; running research finishes.")}</div>
      {native && <div className="task-manager-notes">
        <span>{notificationsEnabled ? l("执行结束后发送系统通知（完成或失败）；请在 macOS 系统设置中允许本应用通知。", "System notifications are enabled for completed or failed runs. Allow this app in macOS notification settings.") : l("任务结果通知未开启，任务结束后不会提醒。", "Task result notifications are off; task results will not notify you.")}</span>
        {!notificationsEnabled && <button className="ghost-btn" disabled={busy} onClick={() => void enableNotifications()}>{l("开启系统通知", "Enable system notifications")}</button>}
      </div>}
      {!native && <p className="task-manager-error">{l("请在桌面应用中管理定时任务。", "Manage schedules in the desktop app.")}</p>}
      {error && <p className="task-manager-error" role="alert">{error}</p>}
      {notice && <p className="task-manager-notice" role="status">{notice}</p>}
      <div className="task-manager-body">
        <div className="task-manager-list"><div className="task-manager-tools"><input type="search" aria-label={l("搜索定时任务", "Search scheduled tasks")} placeholder={l("搜索股票或任务", "Search stocks or tasks")} value={search} onChange={e => setSearch(e.target.value)} /><button className="solid-btn" disabled={!native || busy || !stocks.length} onClick={() => edit()}>{l("＋ 新建任务", "+ New task")}</button></div>
          <nav className="task-manager-filters" aria-label={l("任务筛选", "Task filters")}>{[["all", l("全部", "All")], ["active", l("已启用", "Enabled")], ["paused", l("已暂停", "Paused")], ["issues", l("异常", "Issues")]].map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</nav>
          {!visible.length && <p className="task-manager-empty">{l("暂无匹配的定时任务。点击“新建任务”，或在研究中设置定时计划。", "No matching tasks. Create a task or schedule an existing research task.")}</p>}
          {visible.map(task => <article className="managed-task" key={task.id}><div className="managed-task-heading"><strong>{task.name} <small>{task.instrument.split(":").slice(1).join(" ")}</small></strong><span>{task.error ? l("需处理", "Needs attention") : task.enabled ? l("已启用", "Enabled") : l("已暂停", "Paused")}</span></div>
            <h3>{task.goal}</h3><p>{scheduleDescription(task.schedule, zh)}</p><dl><div><dt>{l("下次执行", "Next run")}</dt><dd>{date(task.nextDue)}</dd></div><div><dt>{l("最近执行", "Last run")}</dt><dd>{date(task.lastRun)} {task.lastStatus ? statuses[task.lastStatus] ?? task.lastStatus : ""}</dd></div></dl>
            {(task.error || task.lastError) && <p className="task-manager-error">{task.error || task.lastError}</p>}
            <div className="managed-task-actions"><button disabled={busy || !task.cardExists} onClick={() => edit(task)}>{l("编辑", "Edit")}</button><button disabled={busy || !task.cardExists} onClick={() => void action(task, task.enabled ? "pause" : "resume")}>{task.enabled ? l("暂停", "Pause") : l("恢复", "Resume")}</button><button disabled={busy || !task.cardExists || ["running", "queued"].includes(task.lastStatus ?? "")} onClick={() => void action(task, "run")}>{l("立即执行", "Run now")}</button><button disabled={busy} onClick={() => onOpenResearch(task)}>{l("查看研究", "Open research")}</button><button className="task-remove" disabled={busy} onClick={() => confirmRemove === task.id ? void action(task, "remove") : setConfirmRemove(task.id)}>{confirmRemove === task.id ? l("确认删除计划（保留报告）", "Confirm removal (keep reports)") : l("删除计划", "Remove schedule")}</button>{confirmRemove === task.id && <button onClick={() => setConfirmRemove("")}>{l("取消", "Cancel")}</button>}</div>
          </article>)}
        </div>
        {editing && <form className="task-schedule-editor" onSubmit={e => { e.preventDefault(); void save(); }}><h3>{editing.task ? l("编辑计划", "Edit schedule") : l("新建定时研究", "New scheduled research")}</h3>
          <label>{l("研究股票", "Stock")}<Select value={card} disabled={!!editing.task || busy} onChange={e => setCard(e.target.value)}>{stocks.map(c => <option key={c.id} value={c.id}>{c.name} · {c.market} {c.symbol}</option>)}</Select></label>
          <label>{l("用自然语言描述任务", "Describe the task")}<textarea disabled={busy} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={l("例如：每个交易日下午4点整理当天复盘", "E.g. recap this stock at 16:00 each trading day")} /></label><button type="button" className="ghost-btn" disabled={!native || busy || !card || !prompt.trim()} onClick={() => void draft()}>{busy ? l("处理中…", "Working…") : l("使用 DSH 生成计划草案", "Draft schedule with DSH")}</button>
          <label>{l("研究要求", "Research instructions")}<textarea value={goal} required maxLength={4000} disabled={busy} onChange={e => setGoal(e.target.value)} /></label>
          <label>{l("重复规则", "Repeat")}<Select value={schedule.kind} disabled={busy} onChange={e => setSchedule(s => ({ ...s, kind: e.target.value as ResearchSchedule["kind"] }))}><option value="trading_days">{l("每个 A 股交易日", "A-share trading days")}</option><option value="daily">{l("每天", "Daily")}</option><option value="weekdays">{l("每周一至周五（非交易日历）", "Mon–Fri (not an exchange calendar)")}</option><option value="weekly">{l("每周指定日期", "Selected weekdays")}</option><option value="once">{l("仅一次", "Once")}</option></Select></label>
          {schedule.kind === "once" && <label>{l("执行日期", "Date")}<input type="date" required disabled={busy} value={schedule.date ?? ""} onChange={e => setSchedule(s => ({ ...s, date: e.target.value }))} /></label>}
          {schedule.kind === "weekly" && <fieldset disabled={busy}><legend>{l("执行星期", "Days")}</legend>{[1, 2, 3, 4, 5, 6, 7].map(d => <label key={d}><input type="checkbox" checked={schedule.weekdays.includes(d)} onChange={e => setSchedule(s => ({ ...s, weekdays: e.target.checked ? [...s.weekdays, d].sort() : s.weekdays.filter(v => v !== d) }))} />{zh ? ["", "一", "二", "三", "四", "五", "六", "日"][d] : ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]}</label>)}</fieldset>}
          <label>{l("执行时间（北京时间）", "Time (Asia/Shanghai)")}<input type="time" required value={schedule.time} disabled={busy} onChange={e => setSchedule(s => ({ ...s, time: e.target.value }))} /></label>
          <p className="schedule-preview">{scheduleDescription(schedule, zh)}</p>{schedule.kind === "trading_days" && <small>{l("交易日日历当前覆盖 2026 年；超出覆盖范围会阻止执行并提示更新，不按工作日猜测。", "Exchange calendar covers 2026. Tasks block outside its coverage until updated.")}</small>}
          <label className="schedule-enable"><input type="checkbox" checked={enabled} disabled={busy} onChange={e => setEnabled(e.target.checked)} />{l("启用计划", "Enable schedule")}</label><div className="popover-actions"><button type="button" className="ghost-btn" disabled={busy} onClick={() => setEditing(null)}>{l("取消", "Cancel")}</button><button className="solid-btn" type="submit" disabled={!native || busy || !goal.trim() || !card}>{l("保存计划", "Save schedule")}</button></div>
        </form>}
      </div>
    </section>
  </div>;
}
