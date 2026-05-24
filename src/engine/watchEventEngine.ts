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

export interface EventHistoryInput {
  symbol: string;
  price: number;
  amount: number;
  high: number;
  low: number;
  receivedAt: string;
}

export function calculateStatus(quote: Pick<EventQuoteInput, "changePercent" | "tags">): StockStatus {
  if (quote.tags.some((tag) => tag.includes("计划偏离") || tag.includes("冲高回落"))) return "risk";
  if (quote.changePercent >= 3 || quote.tags.some((tag) => tag.includes("放量") || tag.includes("日内高点"))) return "strong";
  if (Math.abs(quote.changePercent) >= 1 || quote.tags.some((tag) => tag.includes("观察") || tag.includes("回流"))) return "watch";
  return "calm";
}

export function detectCockpitEvents(quotes: EventQuoteInput[], holdings: EventHoldingInput[], history: EventHistoryInput[] = []): RuntimeWatchEvent[] {
  const holdingBySymbol = new Map(holdings.map((holding) => [holding.symbol, holding]));
  const historyBySymbol = history.reduce((map, item) => {
    const items = map.get(item.symbol) ?? [];
    items.push(item);
    map.set(item.symbol, items);
    return map;
  }, new Map<string, EventHistoryInput[]>());
  const events = quotes.flatMap((quote) => {
    const hits = evaluateQuoteRules(quote, holdingBySymbol.get(quote.symbol), historyBySymbol.get(quote.symbol) ?? []);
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
      occurredAt: new Date().toISOString(),
      metadata: { tags: event.tags, risk: event.risk },
    });
  }
}

function evaluateQuoteRules(quote: EventQuoteInput, holding?: EventHoldingInput, history: EventHistoryInput[] = []): RuleHit[] {
  const hits: RuleHit[] = [];
  const first = history[0];
  const latest = history[history.length - 1];
  const priceMove = first && latest && first.price > 0 ? ((latest.price - first.price) / first.price) * 100 : 0;
  const amountRatio = first && latest && first.amount > 0 ? latest.amount / first.amount : 1;
  const nearHigh = latest && latest.high > 0 ? latest.price >= latest.high * 0.995 : false;
  const highFallback = latest && latest.high > 0 ? ((latest.high - latest.price) / latest.high) * 100 : 0;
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
  if (priceMove >= 1.2) {
    hits.push({
      type: "rapid_rise",
      status: "strong",
      title: "窗口拉升 / 需要确认",
      summary: `${quote.name} 最近窗口价格变化约 ${priceMove.toFixed(1)}%，需要结合成交延续性观察。`,
      risk: "窗口拉升可能出现回落，需继续对照计划条件。",
      tags: ["窗口拉升", "复盘参考"],
    });
  }
  if (priceMove <= -1.2) {
    hits.push({
      type: "rapid_drop",
      status: "risk",
      title: "窗口跳水 / 风险提醒",
      summary: `${quote.name} 最近窗口价格变化约 ${priceMove.toFixed(1)}%，短线状态转弱。`,
      risk: "若跌破原观察条件，需要记录计划偏离。",
      tags: ["窗口跳水", "风险提醒"],
    });
  }
  if (amountRatio >= 1.8) {
    hits.push({
      type: "amount_spike",
      status: "watch",
      title: "成交额放大 / 观察延续",
      summary: `${quote.name} 最近窗口成交额约为起点 ${amountRatio.toFixed(1)} 倍。`,
      risk: "成交放大只作为状态依据，仍需观察价格位置和后续持续性。",
      tags: ["成交额放大", "量能观察"],
    });
  }
  if (nearHigh) {
    hits.push({
      type: "near_day_high",
      status: "strong",
      title: "接近日内高点",
      summary: `${quote.name} 当前价接近日内高点，短线强度较高。`,
      risk: "接近日内高点后需留意回落幅度。",
      tags: ["接近日内高点", "状态依据"],
    });
  }
  if (highFallback >= 1.5 && quote.changePercent > 0) {
    hits.push({
      type: "high_fallback",
      status: "risk",
      title: "冲高回落 / 计划偏离",
      summary: `${quote.name} 较日内高点回落约 ${highFallback.toFixed(1)}%，需要复核强度变化。`,
      risk: "冲高回落可能改变原观察条件。",
      tags: ["冲高回落", "计划偏离"],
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
    id: `${quote.symbol}-${hit.type}-${hit.title.replace(/\s+/g, "-")}`,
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
