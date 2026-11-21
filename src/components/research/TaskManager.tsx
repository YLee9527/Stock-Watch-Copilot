import { Select } from "../Select";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { StockCard, StockLane } from "../../types/domain";
import type { SupportedLanguage } from "../../services/i18n/I18nService";
import { defaultSchedule, scheduleDescription, type ManagedTask, type ResearchSchedule, type ScheduleContext, type TaskTarget, type TaskDelivery } from "./taskSchedules";
import { ConfirmDialog } from "../Popover";
import type { EffectiveModels } from "../../services/analysis/ModelProviderService";
import { useTaskOrganization } from "./taskOrganization";
import "./taskManager.css";
import { weixinNotifications } from "../../services/notifications/WeixinNotifications";

export function TaskManager({ cards, lanes, language, context, notificationsEnabled, onEnableNotifications, onClose, onOpenResearch, model }: {
  cards: StockCard[]; lanes: StockLane[]; language: SupportedLanguage; context: ScheduleContext;
  notificationsEnabled: boolean; onEnableNotifications: () => Promise<boolean>;
  model?: EffectiveModels["agent"];
  onClose: () => void; onOpenResearch: (task: ManagedTask) => void;
}) {
  const zh = language === "zh-CN", l = (cn: string, en: string) => zh ? cn : en;
  const stocks = cards.filter(c => ["SH", "SZ", "BJ"].includes(c.market));
  const [tasks, setTasks] = useState<ManagedTask[]>([]), [error, setError] = useState("");
  const organization = useTaskOrganization();
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false), [revision, refresh] = useState(0);
  const [filter, setFilter] = useState("all"), [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ScheduleContext | null>(context.task || context.prompt ? context : null);
  const [card, setCard] = useState(context.target?.kind === "stock" ? context.target.card : context.target ? "" : context.card ?? stocks[0]?.id ?? "");
  const [goal, setGoal] = useState(context.goal ?? ""), [prompt, setPrompt] = useState(context.prompt ?? "");
  const [schedule, setSchedule] = useState<ResearchSchedule>({ ...defaultSchedule });
  const [enabled, setEnabled] = useState(true), [confirmRemove, setConfirmRemove] = useState("");
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<TaskTarget>(context.target ?? { kind: "stock", card });
  const [delivery, setDelivery] = useState<TaskDelivery>({ success: false, failure: false, content: "summary" });
  const [taskMode, setTaskMode] = useState<"snapshot" | "research">("research");
  const deliveryModified = useRef(Boolean(context.task));
  const defaults = useRef<TaskDelivery>({ success: false, failure: false, content: "summary" });
  useEffect(() => { if (isTauri()) void weixinNotifications.load().then(({ settings: s }) => {
    defaults.current = { success: s.defaultTaskSuccess, failure: s.defaultTaskFailure, content: s.defaultTaskContent };
    if (!deliveryModified.current) setDelivery(defaults.current);
  }).catch(() => {}); }, [context.task]);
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
    if (task) { deliveryModified.current = true; initialHydrated.current = true; setGoal(task.goal); setSchedule(task.schedule); setEnabled(task.enabled); setCard(task.card); setTarget(task.target ?? { kind: "stock", card: task.card }); setDelivery(task.delivery ?? defaults.current); setTaskMode(task.taskMode ?? "research"); }
  }, [context.task, tasks]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || busy) return;
      if (menu) { setMenu(null); menuTrigger.current?.focus(); }
      else if (confirmRemove) setConfirmRemove("");
      else onClose();
    };
    window.addEventListener("keydown", listener); return () => window.removeEventListener("keydown", listener);
  }, [busy, confirmRemove, menu, onClose]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => { if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !menuTrigger.current?.contains(event.target)) setMenu(null); };
    menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);
  const date = (stamp: number | null) => stamp ? new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" }).format(stamp * 1000) : "—";
  async function action(task: ManagedTask, action: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      await invoke("research_schedule_action", { task: task.id, action });
      setConfirmRemove(""); refresh(n => n + 1);
      setNotice(action === "run" ? task.taskMode === "snapshot" ? l("已加入快照执行队列，不调用模型。", "Snapshot queued; no model call.") : l("已加入执行队列，将使用模型额度。", "Queued; model usage applies.") : l("任务计划已更新。", "Schedule updated."));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  function edit(task?: ManagedTask) {
    deliveryModified.current = Boolean(task);
    setEditing(task ? { task: task.id, card: task.card } : {});
    setCard(task?.card ?? stocks[0]?.id ?? ""); setGoal(task?.goal ?? "");
    setSchedule(task?.schedule ?? { ...defaultSchedule }); setEnabled(task?.enabled ?? true);
    setTarget(task?.target ?? (stocks.length ? { kind: "stock", card: task?.card ?? stocks[0].id } : { kind: "watchlist" })); setDelivery(task?.delivery ?? defaults.current); setTaskMode(task?.taskMode ?? "research");
    setPrompt(""); setError(""); setNotice("");
  }
  async function draft() {
    if (!prompt.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const proposal = await invoke<{ card?: string; goal: string; schedule: ResearchSchedule; delivery?: TaskDelivery | null; taskMode?: "snapshot" | "research" | null; processing?: "local" | "cloud" }>("research_schedule_draft", { text: prompt, card, target });
      if (proposal.card && editing?.task && proposal.card !== card) throw new Error(l("已有研究不能切换股票，请新建任务。", "Create a new task to research a different stock."));
      if (proposal.card) { setCard(proposal.card); setTarget({ kind: "stock", card: proposal.card }); }
      setGoal(proposal.goal); setSchedule(proposal.schedule);
      if (proposal.delivery) { deliveryModified.current = true; setDelivery(proposal.delivery); }
      if (proposal.taskMode) setTaskMode(proposal.taskMode);
      setNotice(proposal.processing === "local"
        ? l("本机已生成草案，请核对时间和研究要求，再保存。", "Draft created on this device. Review it before saving.")
        : l("云端已生成草案，请核对时间和研究要求，再保存。", "Cloud draft ready. Review it before saving."));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function save() {
    if (!goal.trim()) return;
    setBusy(true); setError("");
    try {
      await invoke("research_schedule_save", { request: { task: editing?.task ?? null, card, goal: goal.trim(), language, schedule, enabled, target, delivery, taskMode } });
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
  function scopeName(task: ManagedTask) {
    if (task.target?.kind === "watchlist") return l("全部 A 股自选", "All watched A-shares");
    if (task.target?.kind === "lane") {
      const id = task.target.lane;
      return `${l("栏目", "Lane")} · ${lanes.find(lane => lane.id === id)?.name ?? task.name}`;
    }
    const stock = stocks.find(stock => stock.id === task.card);
    return `${l("股票", "Stock")} · ${stock?.name ?? task.name} ${task.instrument.split(":").slice(1).join(" ")}`;
  }
  const presentation = organization.organization.tasks;
  const visible = tasks.filter(task => {
    const matching = filter === "all" || (filter === "active" ? task.enabled : filter === "paused" ? !task.enabled : !!task.error || task.lastStatus === "failed" || task.lastStatus === "interrupted");
    return matching && `${presentation[task.id]?.title ?? ""} ${task.goal} ${scopeName(task)}`.toLowerCase().includes(search.trim().toLowerCase());
  }).sort((left, right) => Number(!!presentation[right.id]?.pinned) - Number(!!presentation[left.id]?.pinned));
  const menuTask = visible.find(task => task.id === menu?.id);
  const removeTask = tasks.find(task => task.id === confirmRemove);
  function openMenu(id: string, x: number, y: number, trigger: HTMLButtonElement | null) {
    if (busy || confirmRemove) return;
    menuTrigger.current = trigger;
    setMenu({ id, x: Math.max(8, Math.min(x, window.innerWidth - 208)), y: Math.max(8, Math.min(y, window.innerHeight - 183)) });
  }
  function menuAction(callback: () => void) {
    setMenu(null);
    menuTrigger.current?.focus();
    callback();
  }
  const statuses: Record<string, string> = { queued: l("排队中", "Queued"), running: l("执行中", "Running"), completed: l("已完成", "Completed"), failed: l("失败", "Failed"), interrupted: l("已中断", "Interrupted"), cancelled: l("已取消", "Cancelled") };
  return <div className="dialog-backdrop task-manager-backdrop" onClick={() => { if (!busy) onClose(); }}>
    <section ref={dialog} className="task-manager" onKeyDown={event => {
      if (event.key !== "Tab") return;
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)") ?? []).filter(el => el.offsetParent !== null);
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }} role="dialog" aria-modal="true" aria-label={l("任务管理", "Task manager")} onClick={e => e.stopPropagation()}>
      <header className="task-manager-header"><div><h2>{l("任务管理", "Task manager")}</h2><p>{l("统一管理定时任务、执行记录与结果发送", "Scheduled tasks, execution history and delivery")}</p></div><button className="ghost-btn" disabled={busy} onClick={onClose} aria-label={l("关闭任务管理", "Close task manager")}>×</button></header>
      <div className="task-manager-notes">{l("北京时间 · 应用运行时执行；当天错过的任务恢复后补跑一次，更早的周期跳过。暂停或删除计划会取消排队中的自动执行，正在运行的研究会继续完成。", "Asia/Shanghai · Runs while the app is running. Missed recurring tasks catch up only on the same day. Pausing/removing cancels queued automatic runs; running research finishes.")}</div>
      {native && <div className="task-manager-notes">
        <span>{notificationsEnabled ? l("执行结束后发送系统通知（完成或失败）；请在 macOS 系统设置中允许本应用通知。", "System notifications are enabled for completed or failed runs. Allow this app in macOS notification settings.") : l("系统任务通知未开启；微信结果按每个任务的配置发送。", "System task notifications are off; WeChat delivery follows each task’s settings.")}</span>
        {!notificationsEnabled && <button className="ghost-btn" disabled={busy} onClick={() => void enableNotifications()}>{l("开启系统通知", "Enable system notifications")}</button>}
      </div>}
      <details className="task-manager-notes"><summary>{l("定时任务还可以怎么用？", "What else can scheduled tasks do?")}</summary><p>{l("例如每天18点汇总某个自选栏目、每周比较关注公司的变化，或定期核查一个风险问题。可以自由编写任务要求、选择范围与时间，并决定是否发送到微信；示例不限制任务类型。模型任务还可在要求中说明“仅有重要变化时发送”，未发送的报告仍在应用中保存。", "Summarize a lane at 18:00, compare watched companies weekly, or revisit a risk. Write your own instructions and choose scope, time and delivery. Examples do not define fixed task types. Model tasks can request conditional delivery; reports remain saved even when not sent.")}</p></details>
      {!native && <p className="task-manager-error">{l("请在桌面应用中管理定时任务。", "Manage schedules in the desktop app.")}</p>}
      {error && <p className="task-manager-error" role="alert">{error}</p>}
      {notice && <p className="task-manager-notice" role="status">{notice}</p>}
      <div className="task-manager-body">
        <div className="task-manager-list"><div className="task-manager-tools"><input type="search" aria-label={l("搜索定时任务", "Search scheduled tasks")} placeholder={l("搜索股票或任务", "Search stocks or tasks")} value={search} onChange={e => setSearch(e.target.value)} /><button className="solid-btn" disabled={!native || busy} onClick={() => edit()}>{l("＋ 新建任务", "+ New task")}</button></div>
          <nav className="task-manager-filters" aria-label={l("任务筛选", "Task filters")}>{[["all", l("全部", "All")], ["active", l("已启用", "Enabled")], ["paused", l("已暂停", "Paused")], ["issues", l("异常", "Issues")]].map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</nav>
          <div className="managed-task-grid">{visible.map(task => {
            const title = presentation[task.id]?.title || task.goal.trim().split(/\r?\n/)[0].replace(/^#+\s*/, "") || task.name;
            const modelName = task.taskMode === "snapshot" ? l("不调用模型", "No model") : model ? `${model.provider === "chatgpt" ? "ChatGPT" : "DeepSeek"} · ${model.model}` : l("未读取到工作台模型", "No workspace model available");
            const delivery = task.delivery;
            const deliveryLabel = delivery?.success ? (delivery.content === "full" ? l("完整结果", "Full result") : l("结果摘要", "Summary")) + (delivery.failure ? l(" · 失败也通知", " · Notify on failure") : "") : delivery?.failure ? l("仅失败时通知", "Failures only") : l("关闭", "Off");
            const status = task.error || !task.cardExists ? "attention" : task.enabled ? "enabled" : "paused";
            return <article className="managed-task" key={task.id} onContextMenu={event => {
              event.preventDefault();
              openMenu(task.id, event.clientX, event.clientY, event.currentTarget.querySelector("button"));
            }}>
              <div className="managed-task-heading">
                <h3 title={title}>{title}</h3>
                <span className={`managed-task-status ${status}`}>{status === "attention" ? l("需处理", "Needs attention") : status === "enabled" ? l("已启用", "Enabled") : l("已暂停", "Paused")}</span>
                <button type="button" className="ghost-btn managed-task-more" aria-label={l("任务操作", "Task actions")} aria-haspopup="menu" aria-expanded={menu?.id === task.id} disabled={busy} onClick={event => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  if (menu?.id === task.id) setMenu(null);
                  else openMenu(task.id, rect.left, rect.bottom, event.currentTarget);
                }}>···</button>
              </div>
              <dl>
                <div><dt>{l("计划", "Schedule")}</dt><dd>{scheduleDescription(task.schedule, zh)}</dd></div>
                <div><dt>{l("范围", "Scope")}</dt><dd>{scopeName(task)}</dd></div>
                <div><dt>{l("微信通知", "WeChat")}</dt><dd>{deliveryLabel}</dd></div>
                <div><dt>{l("执行方式", "Mode")}</dt><dd>{task.taskMode === "snapshot" ? l("行情快照", "Quote snapshot") : l("自由报告", "Free-form report")}</dd></div>
                <div><dt>{l("使用模型", "Model")}</dt><dd>{modelName}</dd></div>
                <div><dt>{l("最近执行", "Last run")}</dt><dd>{date(task.lastRun)}</dd></div>
                {task.lastStatus && <div><dt>{l("最近状态", "Latest status")}</dt><dd>{statuses[task.lastStatus] ?? task.lastStatus}</dd></div>}
                <div><dt>{l("下次执行", "Next run")}</dt><dd>{task.enabled ? date(task.nextDue) : "—"}</dd></div>
              </dl>
              {(task.error || task.lastError) && <p className="task-manager-error">{task.error || task.lastError}</p>}
            </article>;
          })}</div>
          {!visible.length && <p className="task-manager-empty">{l("没有匹配的定时任务", "No matching scheduled tasks")}</p>}
          {menu && menuTask && <div ref={menuRef} className="context-menu managed-task-menu" role="menu" aria-label={l("任务操作", "Task actions")} style={{ left: menu.x, top: menu.y }}
            onKeyDown={event => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
              const index = items.indexOf(document.activeElement as HTMLButtonElement);
              items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
            }}>
            <button className="menu-item" role="menuitem" disabled={busy || !menuTask.cardExists} onClick={() => menuAction(() => edit(menuTask))}>{l("编辑", "Edit")}</button>
            <button className="menu-item" role="menuitem" disabled={busy || (!menuTask.enabled && !menuTask.cardExists)} onClick={() => menuAction(() => void action(menuTask, menuTask.enabled ? "pause" : "resume"))}>{menuTask.enabled ? l("暂停", "Pause") : l("恢复", "Resume")}</button>
            <button className="menu-item" role="menuitem" disabled={busy || !menuTask.cardExists || ["running", "queued"].includes(menuTask.lastStatus ?? "")} onClick={() => menuAction(() => void action(menuTask, "run"))}>{l("立即执行", "Run now")}</button>
            <button className="menu-item" role="menuitem" disabled={busy} onClick={() => menuAction(() => onOpenResearch(menuTask))}>{l("查看研究", "Open research")}</button>
            <div className="menu-separator" role="separator" />
            <button className="menu-item destructive" role="menuitem" disabled={busy} onClick={() => menuAction(() => setConfirmRemove(menuTask.id))}>{l("删除计划", "Remove schedule")}</button>
          </div>}
          <ConfirmDialog open={!!removeTask} title={l("删除计划", "Remove schedule")} message={l("仅删除计划，保留研究和历史报告。", "Only the schedule is removed. Research and reports are kept.")} confirmText={l("确认删除计划（保留报告）", "Confirm removal (keep reports)")} disabled={busy} onCancel={() => { if (!busy) setConfirmRemove(""); }} onConfirm={() => { if (removeTask) void action(removeTask, "remove"); }} />
        </div>
        {editing && <form className="task-schedule-editor" onSubmit={e => { e.preventDefault(); void save(); }}><h3>{editing.task ? l("编辑计划", "Edit schedule") : l("新建定时任务", "New scheduled task")}</h3>
          <label>{l("数据范围", "Data scope")}<Select value={target.kind} disabled={!!editing.task || busy} onChange={e => setTarget(e.target.value === "watchlist" ? { kind: "watchlist" } : e.target.value === "lane" ? { kind: "lane", lane: lanes[0]?.id ?? "" } : { kind: "stock", card })}><option value="stock">{l("指定股票", "One stock")}</option><option value="lane">{l("指定栏目（执行时的成员）", "Lane (members at execution)")}</option><option value="watchlist">{l("全部自选（执行时的成员）", "Watchlist (members at execution)")}</option></Select></label>
          {target.kind === "stock" && <label>{l("股票", "Stock")}<Select value={target.card} disabled={!!editing.task || busy} onChange={e => { setCard(e.target.value); setTarget({ kind: "stock", card: e.target.value }); }}>{stocks.map(c => <option key={c.id} value={c.id}>{c.name} · {c.market} {c.symbol}</option>)}</Select></label>}
          {target.kind === "lane" && <label>{l("栏目", "Lane")}<Select value={target.lane} disabled={!!editing.task || busy} onChange={e => setTarget({ kind: "lane", lane: e.target.value })}>{lanes.map(lane => <option key={lane.id} value={lane.id}>{lane.name}</option>)}</Select></label>}
          <details><summary>{l("还可以这样使用", "Ideas for your own tasks")}</summary><p>{l("例如：每天18点汇总自选栏目表现；每周比较栏目中的公司；定期核查某个风险或研究问题。示例只是提示，可自由描述任务要求。只读执行，使用当前研究能力和模型额度；不支持的要求会显示限制。", "Examples: summarize a lane at 18:00, compare its companies weekly, or revisit a risk or research question. These are suggestions, not fixed task types. Describe your own read-only task; current research capabilities and model usage apply.")}</p></details>
          <label>{l("用自然语言描述任务", "Describe the task")}<textarea disabled={busy} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={l("例如：每个交易日下午4点整理当天复盘", "E.g. recap this stock at 16:00 each trading day")} /></label><small>{l("内置模型 可用时在本机生成；否则使用云端 Agent 模型。也可直接填写下方表单。", "Uses the local model when available, otherwise the cloud Agent model. You can also fill out the form directly.")}</small><button type="button" className="ghost-btn" disabled={!native || busy || !prompt.trim()} onClick={() => void draft()}>{busy ? l("处理中…", "Working…") : l("生成计划草案", "Generate schedule draft")}</button>
          <label>{l("执行方式", "Execution mode")}<Select value={taskMode} disabled={busy} onChange={e => setTaskMode(e.target.value as typeof taskMode)}><option value="research">{l("按自由要求生成报告（使用模型）", "Follow instructions (uses model)")}</option><option value="snapshot">{l("行情数据快照（不调用模型）", "Quote data snapshot (no model)")}</option></Select></label>
          {taskMode === "snapshot" && <small>{l("快照直接列出股票、价格、涨跌幅、来源和时间；任务要求作为标题，不解释分析性要求。需要比较、核查等自由处理时请选择模型报告。", "A snapshot lists quotes, changes, sources and times, using the instructions as its title. Select model reporting for free-form analysis or comparisons.")}</small>}
          <label>{l("任务要求（自由描述）", "Task instructions (free text)")}<textarea value={goal} required maxLength={4000} disabled={busy} onChange={e => setGoal(e.target.value)} /></label>
          <label>{l("重复规则", "Repeat")}<Select value={schedule.kind} disabled={busy} onChange={e => setSchedule(s => ({ ...s, kind: e.target.value as ResearchSchedule["kind"] }))}><option value="trading_days">{l("每个 A 股交易日", "A-share trading days")}</option><option value="daily">{l("每天", "Daily")}</option><option value="weekdays">{l("每周一至周五（非交易日历）", "Mon–Fri (not an exchange calendar)")}</option><option value="weekly">{l("每周指定日期", "Selected weekdays")}</option><option value="once">{l("仅一次", "Once")}</option></Select></label>
          {schedule.kind === "once" && <label>{l("执行日期", "Date")}<input type="date" required disabled={busy} value={schedule.date ?? ""} onChange={e => setSchedule(s => ({ ...s, date: e.target.value }))} /></label>}
          {schedule.kind === "weekly" && <fieldset disabled={busy}><legend>{l("执行星期", "Days")}</legend>{[1, 2, 3, 4, 5, 6, 7].map(d => <label key={d}><input type="checkbox" checked={schedule.weekdays.includes(d)} onChange={e => setSchedule(s => ({ ...s, weekdays: e.target.checked ? [...s.weekdays, d].sort() : s.weekdays.filter(v => v !== d) }))} />{zh ? ["", "一", "二", "三", "四", "五", "六", "日"][d] : ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]}</label>)}</fieldset>}
          <label>{l("执行时间（北京时间）", "Time (Asia/Shanghai)")}<input type="time" required value={schedule.time} disabled={busy} onChange={e => setSchedule(s => ({ ...s, time: e.target.value }))} /></label>
          <p className="schedule-preview">{scheduleDescription(schedule, zh)}</p>{schedule.kind === "trading_days" && <small>{l("交易日日历当前覆盖 2026 年；超出覆盖范围会阻止执行并提示更新，不按工作日猜测。", "Exchange calendar covers 2026. Tasks block outside its coverage until updated.")}</small>}
          <fieldset className="task-delivery-options" disabled={busy}><legend>{l("发送结果到微信", "Send results to WeChat")}</legend>
            <label><input type="checkbox" checked={delivery.success} onChange={e => { deliveryModified.current = true; setDelivery(d => ({ ...d, success: e.target.checked })); }} />{l("完成后发送结果", "Send completed results")}</label>
            <label><input type="checkbox" checked={delivery.failure} onChange={e => { deliveryModified.current = true; setDelivery(d => ({ ...d, failure: e.target.checked })); }} />{l("失败时通知", "Notify on failure")}</label>
            <Select value={delivery.content} onChange={e => { deliveryModified.current = true; setDelivery(d => ({ ...d, content: e.target.value as TaskDelivery["content"] })); }}><option value="summary">{l("结果摘要", "Summary")}</option><option value="full">{l("完整结果（分条发送）", "Full result (split messages)")}</option></Select>
          </fieldset><small>{l("需先连接微信；此任务的发送配置独立保存。栏目与全部自选仅使用公开资料；仅有重要变化时发送等条件可写入模型任务要求，判定会在报告中说明。", "Connect WeChat first. Delivery settings belong to this task. Lane/watchlist tasks use public data only. Describe how unchanged results should be reported in the instructions.")}</small>
          <label className="schedule-enable"><input type="checkbox" checked={enabled} disabled={busy} onChange={e => setEnabled(e.target.checked)} />{l("启用计划", "Enable schedule")}</label><div className="popover-actions"><button type="button" className="ghost-btn" disabled={busy} onClick={() => setEditing(null)}>{l("取消", "Cancel")}</button><button className="solid-btn" type="submit" disabled={!native || busy || !goal.trim() || (target.kind === "stock" ? !target.card : target.kind === "lane" ? !target.lane : false)}>{l("保存计划", "Save schedule")}</button></div>
        </form>}
      </div>
    </section>
  </div>;
}
