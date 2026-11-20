import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { StockLane } from "../../types/domain";
import { groupTasks, taskGroupKey, taskTitle, type OrganizableTask, type TaskOrganization, type TaskPresentation } from "./taskOrganization";
import "./taskTree.css";

type OrganizationControls = {
  organization: TaskOrganization; error: boolean;
  updateTask: (id: string, patch: TaskPresentation) => boolean;
  toggleGroup: (id: string) => boolean;
};
export function TaskTree<T extends OrganizableTask>({ tasks, lanes, zh, selected, onSelect, name, organization: controls, search = "", status, renderDetails, onDelete, showActions = true }: {
  tasks: T[]; lanes: StockLane[]; zh: boolean; selected?: string; onSelect: (task: T) => void;
  name: (task: T) => string; organization: OrganizationControls; search?: string;
  status?: (task: T) => string; renderDetails?: (task: T) => ReactNode; onDelete?: (task: T) => void; showActions?: boolean;
}) {
  const l = (cn: string, en: string) => zh ? cn : en;
  const { organization, updateTask, toggleGroup } = controls;
  const [archived, setArchived] = useState(false);
  const [menu, setMenu] = useState("");
  const [renaming, setRenaming] = useState("");
  const [title, setTitle] = useState("");
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const panel = menuRef.current;
    const anchor = trigger.current;
    if (!menu || !panel || !anchor) return;

    const locate = (event?: Event) => {
      if (event?.target instanceof Node && panel.contains(event.target)) return;
      const rect = anchor.getBoundingClientRect();
      const list = anchor.closest(".research-task-list")?.getBoundingClientRect();
      if (!rect.height || (list && (rect.bottom <= list.top || rect.top >= list.bottom))) {
        setMenu("");
        return;
      }
      const margin = 8, gap = 4;
      const below = window.innerHeight - rect.bottom - gap - margin;
      const above = rect.top - gap - margin;
      const desiredHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      const opensAbove = desiredHeight > below && above > below;
      const available = opensAbove ? above : below;
      panel.style.maxHeight = `${Math.max(0, available)}px`;
      panel.style.top = `${opensAbove ? rect.top - gap - panel.offsetHeight : rect.bottom + gap}px`;
      panel.style.left = `${Math.max(margin, Math.min(rect.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - margin))}px`;
    };
    locate();
    panel.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });

    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !anchor.contains(event.target)) setMenu("");
    };
    document.addEventListener("pointerdown", dismissOutside);
    window.addEventListener("scroll", locate, true);
    window.addEventListener("resize", locate);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      window.removeEventListener("scroll", locate, true);
      window.removeEventListener("resize", locate);
    };
  }, [menu]);
  useEffect(() => {
    if (selected) setArchived(Boolean(organization.tasks[selected]?.archived));
  }, [selected]);
  const query = search.trim().toLowerCase();
  const groups = groupTasks(tasks, organization, archived);
  const groupLabel = (task: T) => task.target?.kind === "lane"
    ? lanes.find(lane => task.target?.kind === "lane" && lane.id === task.target.lane)?.name ?? name(task)
    : taskGroupKey(task) === "watchlist" ? l("全部自选", "Watchlist") : name(task);
  const filtered = groups.map(group => ({ ...group, tasks: group.tasks.filter(task =>
    `${groupLabel(task)} ${task.instrument} ${task.goal} ${taskTitle(task, organization)}`.toLowerCase().includes(query)) })).filter(group => group.tasks.length);
  const archivedCount = tasks.filter(task => organization.tasks[task.id]?.archived).length;
  function closeMenu() { setMenu(""); trigger.current?.focus({ preventScroll: true }); }
  return <div className="task-tree">
    <div className="task-tree-views" aria-label={l("研究归档筛选", "Research archive filter")}>
      <button type="button" aria-pressed={!archived} onClick={() => { setArchived(false); setMenu(""); }}>{l("未归档", "Current")}</button>
      <button type="button" aria-pressed={archived} onClick={() => { setArchived(true); setMenu(""); }}>{l("已归档", "Archived")} {archivedCount > 0 && <span>{archivedCount}</span>}</button>
    </div>
    {controls.error && <p className="task-tree-note" role="alert">{l("未能保存列表设置，请重试。", "Could not save list settings. Try again.")}</p>}
    {archived && <p className="task-tree-note">{l("归档仅整理列表，定时计划仍按原设置执行。", "Archiving organizes the list; schedules continue unchanged.")}</p>}
    {filtered.map(group => {
      const first = group.tasks[0];
      const isStock = group.key.startsWith("stock:");
      const collapsed = !query && organization.collapsed[group.key];
      return <section className="task-tree-group" key={group.key} aria-label={groupLabel(first)}>
        <button type="button" className="task-tree-folder" aria-expanded={!collapsed} onClick={() => toggleGroup(group.key)}>
          <svg className={collapsed ? "task-tree-chevron" : "task-tree-chevron expanded"} viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
          <svg className="task-tree-folder-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6V4.5h6l2 2h8v9H2Z" /><path d="M2 8h16" /></svg>
          <span className="task-tree-group-name">{groupLabel(first)}{isStock && <small>{first.instrument.split(":").slice(1).join(" ")}</small>}</span>
          <span className="task-tree-count">{group.tasks.length}</span>
        </button>
        {!collapsed && <div className="task-tree-children">{group.tasks.map(task => {
          const presentation = organization.tasks[task.id] ?? {};
          const label = taskTitle(task, organization);
          return <div className="task-tree-item" key={task.id}>
            <div className="task-tree-row" data-current={selected === task.id || undefined}>
              {renaming === task.id ? <form className="task-tree-rename" onSubmit={event => { event.preventDefault(); if (title.trim() && updateTask(task.id, { title: title.trim() })) setRenaming(""); }}>
                <input autoFocus aria-label={l("任务名称", "Task name")} maxLength={160} value={title} onChange={event => setTitle(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setRenaming(""); } }} />
                <button type="submit" disabled={!title.trim()}>{l("保存", "Save")}</button><button type="button" onClick={() => setRenaming("")}>{l("取消", "Cancel")}</button>
              </form> : <>
                <button type="button" className="task-tree-select" title={label} aria-current={selected === task.id ? "page" : undefined} onClick={() => onSelect(task)}>
                  <span className="task-tree-title">{label}</span>
                  {status?.(task) && <span className="task-tree-status">{status(task)}</span>}
                </button>
                {presentation.pinned && <svg className="task-tree-pin" viewBox="0 0 16 16" aria-label={l("已置顶", "Pinned")} role="img"><path d="m6 2 6 4-2 1-1 4-2-1-4 4m1-6 2-1Z" /></svg>}
                {showActions && <button type="button" className="task-tree-more" aria-label={`${l("任务操作", "Task actions")}: ${label}`} aria-expanded={menu === task.id} aria-controls={menu === task.id ? menuId : undefined} onClick={event => { trigger.current = event.currentTarget; setMenu(menu === task.id ? "" : task.id); }}><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="13" cy="8" r="1.25" /></svg></button>}
              </>}
            </div>
            {menu === task.id && createPortal(<div ref={menuRef} id={menuId} role="group" className="task-tree-menu" aria-label={l("任务操作", "Task actions")} onKeyDown={event => {
              if (event.key === "Escape") { event.stopPropagation(); closeMenu(); }
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const buttons = [...event.currentTarget.querySelectorAll("button")];
                const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
                buttons[next]?.focus();
              }
            }}>
              <button type="button" onClick={() => { updateTask(task.id, { pinned: !presentation.pinned }); closeMenu(); }}>{presentation.pinned ? l("取消置顶", "Unpin") : l("置顶", "Pin")}</button>
              <button type="button" onClick={() => { setTitle(label); setRenaming(task.id); setMenu(""); }}>{l("重命名", "Rename")}</button>
              {presentation.title && <button type="button" onClick={() => { updateTask(task.id, { title: undefined }); closeMenu(); }}>{l("恢复原始名称", "Restore original name")}</button>}
              <button type="button" onClick={() => { updateTask(task.id, { archived: !presentation.archived }); closeMenu(); }}>{presentation.archived ? l("恢复到列表", "Restore to list") : l("归档", "Archive")}</button>
              {onDelete && <button className="destructive" type="button" onClick={() => { closeMenu(); onDelete(task); }}>{l("删除", "Delete")}</button>}
            </div>, document.body)}
            {selected === task.id && renderDetails?.(task)}
          </div>;
        })}</div>}
      </section>;
    })}
    {!filtered.length && <p className="task-tree-note">{query ? l("没有匹配的任务", "No matching tasks") : archived ? l("暂无归档任务", "No archived tasks") : l("暂无任务", "No tasks yet")}</p>}
  </div>;
}
