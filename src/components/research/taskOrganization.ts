import { useEffect, useState } from "react";
import type { TaskTarget } from "./taskSchedules";

export type OrganizableTask = { id: string; instrument: string; name: string; goal: string; target?: TaskTarget | null };
export type TaskPresentation = { title?: string; generatedTitle?: string; pinned?: boolean; archived?: boolean };
export type TaskOrganization = { tasks: Record<string, TaskPresentation>; collapsed: Record<string, boolean> };
export const TASK_ORGANIZATION_KEY = "stock-watch-copilot-pro-task-organization-v1";
const changedEvent = "task-organization-updated";
export function readTaskOrganization(): TaskOrganization {
  try {
    const raw = JSON.parse(localStorage.getItem(TASK_ORGANIZATION_KEY) ?? "null");
    const tasks: TaskOrganization["tasks"] = {}, collapsed: TaskOrganization["collapsed"] = {};
    if (raw && typeof raw === "object") {
      for (const [id, value] of Object.entries(raw.tasks ?? {})) {
        if (!value || typeof value !== "object") continue;
        const item = value as TaskPresentation;
        tasks[id] = { title: typeof item.title === "string" ? item.title.slice(0, 160) : undefined, generatedTitle: typeof item.generatedTitle === "string" ? item.generatedTitle.slice(0, 160) : undefined, pinned: item.pinned === true, archived: item.archived === true };
      }
      for (const [id, value] of Object.entries(raw.collapsed ?? {})) if (value === true) collapsed[id] = true;
    }
    return { tasks, collapsed };
  } catch { return { tasks: {}, collapsed: {} }; }
}
export function useTaskOrganization() {
  const [organization, setOrganization] = useState(readTaskOrganization);
  const [error, setError] = useState(false);
  useEffect(() => {
    const sync = () => setOrganization(readTaskOrganization());
    window.addEventListener(changedEvent, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(changedEvent, sync); window.removeEventListener("storage", sync); };
  }, []);
  function save(update: (current: TaskOrganization) => TaskOrganization) {
    try {
      const next = update(readTaskOrganization());
      localStorage.setItem(TASK_ORGANIZATION_KEY, JSON.stringify(next));
      setOrganization(next); setError(false);
      window.dispatchEvent(new Event(changedEvent));
      return true;
    } catch { setError(true); return false; }
  }
  return { organization, error,
    updateTask: (id: string, patch: TaskPresentation) => save(current => ({ ...current, tasks: { ...current.tasks, [id]: { ...current.tasks[id], ...patch } } })),
    removeTask: (id: string) => save(current => {
      delete current.tasks[id];
      return current;
    }),
    toggleGroup: (id: string) => save(current => ({ ...current, collapsed: { ...current.collapsed, [id]: !current.collapsed[id] } })),
  };
}
export function taskTitle(task: OrganizableTask, organization: TaskOrganization): string {
  const presentation = organization.tasks[task.id];
  return presentation?.title || presentation?.generatedTitle || task.goal;
}
export function taskGroupKey(task: OrganizableTask): string {
  if (task.target?.kind === "lane") return `lane:${task.target.lane}`;
  if (task.target?.kind === "watchlist" || task.instrument === "TASK:WATCHLIST") return "watchlist";
  if (task.instrument.startsWith("CN:")) return `stock:${task.instrument}`;
  // Legacy lane tasks have no stable lane ID; never combine them by name.
  return `other:${task.id}`;
}
export function groupTasks<T extends OrganizableTask>(tasks: T[], organization: TaskOrganization, archived: boolean) {
  const groups = new Map<string, T[]>();
  for (const task of tasks) {
    if (Boolean(organization.tasks[task.id]?.archived) !== archived) continue;
    const key = taskGroupKey(task);
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  const pinned = (task: T) => organization.tasks[task.id]?.pinned ? 1 : 0;
  return [...groups].map(([key, items]) => ({ key, tasks: items.sort((a, b) => pinned(b) - pinned(a)) }))
    .sort((a, b) => Number(b.tasks.some(pinned)) - Number(a.tasks.some(pinned)));
}
