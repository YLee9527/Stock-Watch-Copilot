import type { StockStatus } from "../domain/types";
import { saveWatchEvent } from "../persistence/repositories";

type EventRule = "rapid_rise" | "rapid_drop" | "volume_spike" | "amount_spike" | "high_fallback" | "near_day_high" | "holding_risk";

interface RuleHit {
  type: EventRule;
  status: StockStatus;
  title: string;
  summary: string;
  risk: string;
  tags: string[];
}

export interface EventQuoteInput {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  amountText: string;
  updatedAt: string;
  status: StockStatus;
  tags: string[];
}

export interface EventHoldingInput {
  symbol: string;
  name: string;
  cost: number;
  price: number;
  target: number;
  riskLine: number;
  plan: string;
  status: StockStatus;
}

export interface RuntimeWatchEvent {
  id: string;
  symbol: string;
  name: string;
  time: string;
  title: string;
  summary: string;
  risk: string;
  status: StockStatus;
  changePercent: number;
  tags: string[];
}

export function calculateStatus(quote: Pick<EventQuoteInput, "changePercent" | "tags">): StockStatus {
  if (quote.tags.some((tag) => tag.includes("计划偏离") || tag.includes("冲高回落"))) return "risk";
  if (quote.changePercent >= 3 || quote.tags.some((tag) => tag.includes("放量") || tag.includes("日内高点"))) return "strong";
  if (Math.abs(quote.changePercent) >= 1 || quote.tags.some((tag) => tag.includes("观察") || tag.includes("回流"))) return "watch";
  return "calm";
}

export function detectCockpitEvents(quotes: EventQuoteInput[], holdings: EventHoldingInput[]): RuntimeWatchEvent[] {
  const holdingBySymbol = new Map(holdings.map((holding) => [holding.symbol, holding]));
  const events = quotes.flatMap((quote) => {
    const hits = evaluateQuoteRules(quote, holdingBySymbol.get(quote.symbol));
    return hits.map((hit) => toEvent(quote, hit));
  });

  return dedupeEvents(events).slice(0, 8);
}

export async function persistCockpitEvents(events: RuntimeWatchEvent[]) {
  for (const event of events) {
    await saveWatchEvent({
      id: event.id,
      symbol: event.symbol,
      type: event.tags[0] ?? "watch_event",
      title: event.title,
      summary: event.summary,
      severity: event.status === "risk" ? "risk" : event.status === "watch" ? "watch" : "info",
      status: event.status,
      occurredAt: `2026-05-22T${event.time}:00+08:00`,
      metadata: { tags: event.tags, risk: event.risk },
    });
  }
}

function evaluateQuoteRules(quote: EventQuoteInput, holding?: EventHoldingInput): RuleHit[] {
  const hits: RuleHit[] = [];
  if (quote.changePercent >= 3) {
    hits.push({
      type: "rapid_rise",
      status: "strong",
      title: "快速拉升 / 接近日内高点",
      summary: `${quote.name} 涨幅扩大至 ${quote.changePercent.toFixed(1)}%，成交活跃度提升。`,
      risk: "快速拉升后需要观察量能是否持续，避免冲高回落。",
      tags: ["快速拉升", "接近日内高点"],
    });
  }
  if (quote.changePercent <= -2) {
    hits.push({
      type: "rapid_drop",
      status: "risk",
      title: "快速跳水 / 风险提醒",
      summary: `${quote.name} 短线跌幅扩大，价格弱于自选池平均状态。`,
      risk: "若与原计划支撑条件不一致，需要记录计划偏离。",
      tags: ["快速跳水", "风险提醒"],
    });
  }
  if (quote.tags.some((tag) => tag.includes("放量"))) {
    hits.push({
      type: "volume_spike",
      status: "strong",
      title: "放量拉升 / 成交额放大",
      summary: `${quote.name} 出现放量标签，当前成交额 ${quote.amountText}。`,
      risk: "放量后如果价格无法维持高位，事件状态应降为观察。",
      tags: ["放量", "成交额放大"],
    });
  }
  if (quote.tags.some((tag) => tag.includes("冲高回落"))) {
    hits.push({
      type: "high_fallback",
      status: "risk",
      title: "冲高回落 / 计划偏离",
      summary: `${quote.name} 从较强状态转弱，需复核原计划条件。`,
      risk: "关注是否跌破计划中的观察区或风险线。",
      tags: ["冲高回落", "计划偏离"],
    });
  }
  if (holding && quote.price <= holding.riskLine * 1.03) {
    hits.push({
      type: "holding_risk",
      status: "risk",
      title: "持仓接近风险线",
      summary: `${quote.name} 当前价接近持仓计划风险线 ${holding.riskLine.toFixed(2)}。`,
      risk: "优先复核计划偏离原因，并记录到复盘时间轴。",
      tags: ["持仓风险", "计划偏离"],
    });
  }
  if (hits.length === 0 && quote.status === "watch") {
    hits.push({
      type: "amount_spike",
      status: "watch",
      title: "量能观察 / 等待确认",
      summary: `${quote.name} 出现观察标签，但强度仍需后续数据确认。`,
      risk: "单次脉冲不作为结论，继续观察成交延续性。",
      tags: ["量能观察", "复盘参考"],
    });
  }

  return hits;
}

function toEvent(quote: EventQuoteInput, hit: RuleHit): RuntimeWatchEvent {
  return {
    id: `${quote.symbol}-${hit.type}`,
    symbol: quote.symbol,
    name: quote.name,
    time: quote.updatedAt.slice(0, 5),
    title: hit.title,
    summary: hit.summary,
    risk: hit.risk,
    status: hit.status,
    changePercent: quote.changePercent,
    tags: hit.tags,
  };
}

function dedupeEvents(events: RuntimeWatchEvent[]) {
  const seen = new Set<string>();
  return events.filter((event) => {
    const key = `${event.symbol}:${event.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
