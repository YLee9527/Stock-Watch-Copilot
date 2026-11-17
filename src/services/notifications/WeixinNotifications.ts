import { invoke, isTauri } from "@tauri-apps/api/core";
import type { NormalizedQuote, StockCard, StockPositionSummary } from "../../types/domain";
import { getPlanPriceSignals, type PlanSignalKind } from "../alerts/AlertService";
import { effectivePlanQuantity } from "../plans/planQuantity";
import { identityKey } from "../market/MarketDataService";
export interface WeixinNotificationSettings {
  enabled: boolean; nearBuy: boolean; nearSell: boolean; buyReached: boolean; sellReached: boolean;
  technical: boolean; allowPlanPrices: boolean; threshold: number; cooldownMinutes: number;
  scope: "all" | "stocks" | "lane"; laneId: string | null; stockIds: string[];
  includeChange: boolean; includeDistance: boolean; includeSource: boolean; includeTime: boolean;
  startTime: string; endTime: string; dailyLimit: number; eventTtlSeconds: number;
  defaultTaskSuccess: boolean; defaultTaskFailure: boolean; defaultTaskContent: "summary" | "full";
}
export type PriceState = { key: string; inRange: boolean; lastQueuedAt: string | null; enteredAt: string };
export type PriceEvent = { key: string; id: string; cardId: string; kind: PlanSignalKind; targetPrice: number; quoteUpdatedAt: string; body: string };
export interface NotificationContext { lanes?: Array<{ id: string; name: string }>; stocks?: Array<{ id: string; name: string }>; settings: WeixinNotificationSettings; revision: number; stateRevision: number; states: PriceState[] }
export const weixinNotifications = {
  load: () => invoke<NotificationContext>("weixin_notification_settings"),
  save: (settings: WeixinNotificationSettings, revision: number) => invoke<void>("weixin_notification_save", { settings, revision }),
};
export function evaluateWeixinPrices(cards: StockCard[], quotes: Map<string, NormalizedQuote>, context: NotificationContext, now = new Date(), positionSummaries?: ReadonlyMap<string, StockPositionSummary>) {
  const c = context.settings, time = now.toISOString();
  const states = new Map(context.states.map(s => [s.key, { ...s }])), events: PriceEvent[] = [];
  if (!c.enabled || !c.allowPlanPrices) return { states: [...states.values()], events };
  const enabled = (kind: PlanSignalKind) => ({ near_buy: c.nearBuy, near_sell: c.nearSell, buy_reached: c.buyReached, sell_reached: c.sellReached })[kind];
  const validKeys = new Set<string>();
  for (const card of cards) {
    if (!["SH", "SZ", "BJ"].includes(card.market) || (c.scope === "stocks" && !c.stockIds.includes(card.id)) || (c.scope === "lane" && card.laneId !== c.laneId)) continue;
    const quote = quotes.get(identityKey(card));
    // An unavailable quote never re-arms a previously matched condition.
    const fresh = quote?.status === "ok" && quote.price !== null && Number.isFinite(quote.price)
      && now.getTime() - Date.parse(quote.updatedAt) >= -5000 && now.getTime() - Date.parse(quote.updatedAt) <= c.eventTtlSeconds * 1000;
    let exchangeFresh = true;
    if (quote?.tradingDate && quote.tradingTime) {
      const stamp = Date.parse(`${quote.tradingDate}T${quote.tradingTime}+08:00`);
      if (Number.isFinite(stamp)) exchangeFresh = now.getTime() - stamp <= c.eventTtlSeconds * 1000 && now.getTime() - stamp >= -5000;
    }
    const signals = fresh && exchangeFresh ? getPlanPriceSignals(card, quote, c.threshold) : [];
    const holding = fresh && exchangeFresh ? getPlanPriceSignals(card, quote, c.threshold * 1.25) : [];
    for (const [kind, target] of [["near_buy", card.plannedBuyPrice], ["buy_reached", card.plannedBuyPrice], ["near_sell", card.plannedSellPrice], ["sell_reached", card.plannedSellPrice]] as const) {
      if (target === null || !enabled(kind)) continue;
      if ((kind === "near_sell" || kind === "sell_reached") && card.plannedSellQuantity && effectivePlanQuantity(card, true, positionSummaries?.get(card.id)) === null) continue;
      const key = `${card.id}:${kind}:${target}`; validKeys.add(key);
      const previous = states.get(key);
      if (!fresh || !exchangeFresh || !quote || quote.price === null) continue;
      const matched = signals.some(s => s.kind === kind);
      const inRange = matched || (!!previous?.inRange && holding.some(s => s.kind === kind));
      const next: PriceState = { key, inRange, enteredAt: inRange ? previous?.inRange ? previous.enteredAt : time : previous?.enteredAt ?? time, lastQueuedAt: previous?.lastQueuedAt ?? null };
      if (matched && !previous?.inRange && (!previous?.lastQueuedAt || now.getTime() - Date.parse(previous.lastQueuedAt) >= c.cooldownMinutes * 60000)) {
        // When the first quote is already at the target, send the more specific reached alert once.
        const reached = kind === "near_buy" ? "buy_reached" : kind === "near_sell" ? "sell_reached" : null;
        if (!reached || !enabled(reached) || !signals.some(s => s.kind === reached)) {
          const buy = kind === "near_buy" || kind === "buy_reached";
          const label = ({ near_buy: "接近计划买入价", near_sell: "接近计划卖出价", buy_reached: "已达到／穿过计划买入价", sell_reached: "已达到／穿过计划卖出价" })[kind];
          const delta = quote.price - target, distance = Math.abs(delta) / target * 100;
          const lines = [label, `${quote.name || card.name} · ${card.market} ${card.symbol}`, `现价：${quote.price.toFixed(2)}`, `计划${buy ? "买入" : "卖出"}价：${target.toFixed(2)}`];
          if (c.includeChange) lines.push(`涨跌幅：${quote.changePercent === null ? "未知" : `${quote.changePercent.toFixed(2)}%`}`);
          if (c.includeDistance) lines.push(`与目标价差：${delta >= 0 ? "+" : ""}${delta.toFixed(2)}（距离 ${distance.toFixed(2)}%）`);
          lines.push(kind.startsWith("near") ? `触发原因：进入目标价 ±${(c.threshold * 100).toFixed(2)}% 区间。` : `触发原因：现价已${buy ? "不高于" : "不低于"}计划价。`);
          if (c.includeTime) lines.push(`行情时间：${quote.tradingDate && quote.tradingTime ? `${quote.tradingDate} ${quote.tradingTime} 北京时间` : `${quote.updatedAt}（更新时间）`}`);
          if (c.includeSource) lines.push(`行情来源：${quote.quoteProviderId} · 状态正常`);
          lines.push(`可回复“研究 ${card.symbol} 核查当前情况”生成研究草案。`);
          events.push({ key, id: `price-${key}-${time}`, cardId: card.id, kind, targetPrice: target, quoteUpdatedAt: quote.updatedAt, body: lines.join("\n") });
          next.lastQueuedAt = time;
        }
      }
      states.set(key, next);
    }
  }
  return { states: [...states.values()].filter(s => validKeys.has(s.key)), events };
}
export class WeixinPriceNotifications {
  private pending: Promise<void> = Promise.resolve();
  evaluate(cards: StockCard[], quotes: Map<string, NormalizedQuote>, positionSummaries?: ReadonlyMap<string, StockPositionSummary>): Promise<void> {
    if (!isTauri()) return Promise.resolve();
    const work = this.pending.catch(() => {}).then(async () => {
      const context = await weixinNotifications.load();
      if (!context.settings.enabled || !context.settings.allowPlanPrices) return;
      const { states, events } = evaluateWeixinPrices(cards, quotes, context, new Date(), positionSummaries);
      await invoke("weixin_price_commit", { request: { revision: context.revision, stateRevision: context.stateRevision, states, events } });
    });
    this.pending = work; return work;
  }
}
