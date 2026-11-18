export type ResearchSchedule = {
  kind: "once" | "daily" | "weekdays" | "weekly" | "trading_days";
  time: string;
  date: string | null;
  weekdays: number[];
  timeZone: "Asia/Shanghai";
};
export type TaskTarget = { kind: "stock"; card: string } | { kind: "lane"; lane: string } | { kind: "watchlist" };
export type TaskDelivery = { success: boolean; failure: boolean; content: "summary" | "full" };
export type ManagedTask = {
  taskMode?: "snapshot" | "research"; target?: TaskTarget | null; delivery?: TaskDelivery | null;
  id: string; card: string; instrument: string; name: string; goal: string;
  schedule: ResearchSchedule; enabled: boolean; nextDue: number | null; error: string;
  cardExists: boolean; lastStatus: string | null; lastRun: number | null; lastError: string | null;
};
export type ScheduleContext = { task?: string; card?: string; goal?: string; prompt?: string; target?: TaskTarget | null };
export const defaultSchedule: ResearchSchedule = { kind: "trading_days", time: "16:00", date: null, weekdays: [1], timeZone: "Asia/Shanghai" };
export function scheduleDescription(schedule: ResearchSchedule, zh = true): string {
  const labels = zh ? { once: schedule.date ?? "选择日期", daily: "每天", weekdays: "每周一至周五", weekly: "每周", trading_days: "每个 A 股交易日" }
    : { once: schedule.date ?? "Choose date", daily: "Daily", weekdays: "Mon–Fri", weekly: "Weekly", trading_days: "Each A-share trading day" };
  const days = zh ? ["", "一", "二", "三", "四", "五", "六", "日"] : ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return `${labels[schedule.kind]}${schedule.kind === "weekly" ? ` ${schedule.weekdays.map(d => days[d]).join("、")}` : ""} ${schedule.time} · ${zh ? "北京时间" : "Asia/Shanghai"}`;
}
export function hasScheduleIntent(text: string): boolean {
  return /定时|每天|每日|每个交易日|每交易日|每周|每月|每个.*交易日|明天.*点|后天.*点|daily|every\s|schedule|tomorrow.*\d/i.test(text);
}
