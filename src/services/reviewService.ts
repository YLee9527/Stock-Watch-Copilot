import { templateProvider } from "../ai/templateProvider";
import type { TradePlan } from "../domain/types";
import type { RuntimeWatchEvent } from "../engine/watchEventEngine";
import type { CockpitHolding } from "./cockpitServiceTypes";

export interface DailyReview {
  title: string;
  summary: string;
  strongest: string;
  largestRisk: string;
  watchPoints: string[];
  markdown: string;
  disclaimer: string;
}

export function generateDailyReview(events: RuntimeWatchEvent[], holdings: CockpitHolding[], tradePlans: TradePlan[] = []): DailyReview {
  const strongest = events.find((event) => event.status === "strong")?.name ?? "暂无强势事件";
  const largestRisk = events.find((event) => event.status === "risk")?.name ?? holdings.find((holding) => holding.status === "risk")?.name ?? "暂无主要风险";
  const watchPoints = events.slice(0, 3).map((event) => `${event.name}：${event.title}`);
  const planCount = tradePlans.filter((plan) => plan.status === "active").length;
  const insight = templateProvider.interpret({
    targetType: "review",
    targetId: "daily-2026-05-22",
    title: "今日复盘摘要",
    summary: `最强关注 ${strongest}，主要风险来自 ${largestRisk}，当前有效计划 ${planCount} 个。`,
    severity: largestRisk === "暂无主要风险" ? "info" : "watch",
    reasons: events.map((event) => event.summary).slice(0, 3),
    risks: events.filter((event) => event.status === "risk").map((event) => event.risk),
    watchPoints,
  });

  return {
    title: insight.title,
    summary: insight.summary,
    strongest,
    largestRisk,
    watchPoints,
    markdown: [
      `# ${insight.title}`,
      "",
      `- 今日最强：${strongest}`,
      `- 今日最大风险：${largestRisk}`,
      `- 有效计划：${planCount} 个`,
      ...watchPoints.map((point) => `- 明日观察：${point}`),
      "",
      insight.disclaimer,
    ].join("\n"),
    disclaimer: insight.disclaimer,
  };
}
