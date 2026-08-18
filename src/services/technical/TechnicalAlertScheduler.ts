import type {
  MarketProviderSettings,
  ProviderError,
  StockCard,
  TechnicalAlertEvent,
  TechnicalAlertSubscription
} from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";
import { MarketDataService } from "../market/MarketDataService";
import { NotificationService } from "../notifications/NotificationService";
import { StorageService } from "../storage/StorageService";
import { CompletedBarResolver, isExpectedBarEnd } from "./CompletedBarResolver";
import { AlertEvaluatorRegistry, selectFreshestEventsBySubscription } from "./TechnicalAlertEvaluator";
import { TechnicalRuleSetRegistry } from "./TechnicalAnalysisConfig";

export class TechnicalAlertScheduler {
  private running = false;
  private readonly resolver = new CompletedBarResolver();

  constructor(
    private readonly storage: StorageService,
    private readonly notifications: NotificationService
  ) {}

  async run(input: {
    subscriptions: TechnicalAlertSubscription[];
    cards: StockCard[];
    marketData: MarketDataService;
    settings: MarketProviderSettings;
    language: SupportedLanguage;
    force?: boolean;
    now?: Date;
  }): Promise<TechnicalAlertSubscription[]> {
    if (this.running) return input.subscriptions;
    this.running = true;
    const now = input.now ?? new Date();
    try {
      const groups = groupSubscriptions(input.subscriptions.filter((item) => item.enabled));
      const work = groups.filter((group) => input.force || group.some((item) => isEvaluationDue(item, now)));
      await runWithConcurrency(work, 3, async (group) => {
        const first = group[0];
        const card = input.cards.find((item) => item.id === first.stockCardId);
        if (!card) return;
        const result = await input.marketData.loadChart(card, {
          kind: "kline",
          interval: first.currentRevision.interval,
          limit: 240
        });
        if (result.series?.kind !== "kline") {
          const error = result.error ?? { operation: "chart", providerId: result.effectiveChartProviderId, market: card.market, symbol: card.symbol, code: "unknown", message: "chart data unavailable" } as ProviderError;
          await Promise.all(group.map((subscription) => this.recordFailure(subscription, error.code, error.message, now, technicalAlertRetryDelayMs(subscription.id, subscription.consecutiveFailures + 1, error))));
          return;
        }
        const completedResolution = this.resolver.resolveWithStatus(result.series, now);
        if (completedResolution.status === "calendar_unavailable") {
          await Promise.all(group.map((subscription) => this.recordFailure(subscription, "calendar_unavailable", "Trading session calendar does not cover this bar", now, 6 * 60 * 60_000, "calendar_unavailable")));
          return;
        }
        const completed = completedResolution.points;
        if (completed.length === 0) return;
        for (const subscription of group) {
          const rules = TechnicalRuleSetRegistry.resolve(subscription.currentRevision.technicalRulesVersion);
          const evaluator = AlertEvaluatorRegistry.resolve(subscription.currentRevision.alertEvaluatorContractVersion);
          if (!rules || !evaluator) continue;
          const newBarCount = subscription.lastEvaluatedBarTime
            ? completed.filter((point) => point.time > subscription.lastEvaluatedBarTime!).length
            : completed.length;
          const batch = evaluator.evaluate({
            subscription,
            completedPoints: completed,
            rules,
            mode: newBarCount > 1 ? "catch_up" : "live",
            now
          });
          const inserted = await this.storage.applyTechnicalAlertEvaluation({
            subscriptionId: subscription.id,
            expectedRevisionId: subscription.currentRevisionId,
            matchState: batch.matchState,
            lastEvaluatedBarTime: batch.lastEvaluatedBarTime,
            lastTriggeredAt: batch.lastTriggeredAt,
            recoveryGapFrom: batch.recoveryGapFrom,
            recoveryGapTo: batch.recoveryGapTo,
            recoveryGapReason: batch.recoveryGapFrom ? "provider_limit" : null,
            recoveryGapProviderId: batch.recoveryGapFrom ? result.effectiveChartProviderId : null,
            recoveryGapFirstDetectedAt: batch.recoveryGapFrom ? subscription.recoveryGapFirstDetectedAt ?? now.toISOString() : null,
            recoveryGapLastAttemptedAt: batch.recoveryGapFrom ? now.toISOString() : null,
            marketCalendarVersion: completedResolution.calendarVersion,
            events: batch.events.map((event) => ({ ...event, marketCalendarVersion: completedResolution.calendarVersion })),
            updatedAt: now.toISOString()
          });
          void inserted;
        }
      });
      await this.drainNotificationOutbox(input.subscriptions, input.cards, input.settings, input.language, now);
      return this.storage.loadTechnicalAlertSubscriptions(undefined, false);
    } finally {
      this.running = false;
    }
  }

  private async drainNotificationOutbox(
    subscriptions: TechnicalAlertSubscription[],
    cards: StockCard[],
    settings: MarketProviderSettings,
    language: SupportedLanguage,
    now: Date
  ): Promise<void> {
    const events = await this.storage.claimDueTechnicalNotifications(now);
    for (const event of events) {
      const subscription = subscriptions.find((item) => item.id === event.subscriptionId);
      const card = cards.find((item) => item.id === event.stockCardId);
      if (!subscription || !card) {
        await this.storage.updateTechnicalAlertNotification(event.id, event.subscriptionId, "suppressed", "subscription or stock card unavailable", null);
        continue;
      }
      await this.notifyLatestForSubscription([event], subscription, card, settings, language, now);
    }
  }

  private async recordFailure(
    subscription: TechnicalAlertSubscription,
    errorCode: string,
    errorMessage: string,
    now: Date,
    delayMs: number | null,
    status: "calendar_unavailable" | "provider_error" | "paused" = delayMs === null ? "paused" : "provider_error"
  ): Promise<void> {
    await this.storage.recordTechnicalAlertEvaluationFailure({
      subscriptionId: subscription.id,
      expectedRevisionId: subscription.currentRevisionId,
      status,
      errorCode,
      errorMessage,
      attemptedAt: now.toISOString(),
      consecutiveFailures: subscription.consecutiveFailures + 1,
      nextEvaluationAt: delayMs === null ? null : new Date(now.getTime() + delayMs).toISOString()
    });
  }

  private async notifyLatestForSubscription(
    events: TechnicalAlertEvent[],
    subscription: TechnicalAlertSubscription,
    card: StockCard,
    settings: MarketProviderSettings,
    language: SupportedLanguage,
    now: Date
  ): Promise<void> {
    const [event] = selectFreshestEventsBySubscription(events, now);
    for (const skipped of events.filter((item) => item.id !== event?.id)) {
      await this.storage.updateTechnicalAlertNotification(skipped.id, subscription.id, "suppressed", null, null);
    }
    if (!event) return;
    const cooldownReady = !subscription.lastNotifiedAt
      || now.getTime() - new Date(subscription.lastNotifiedAt).getTime() >= settings.notificationCooldownMs;
    if (!settings.notificationsEnabled || !cooldownReady) {
      await this.storage.updateTechnicalAlertNotification(event.id, subscription.id, "suppressed", null, null);
      return;
    }
    const title = language === "zh-CN" ? "技术条件提醒" : "Technical alert";
    const body = language === "zh-CN"
      ? `${card.name} · ${event.interval} · ${technicalConditionName(event.condition.kind, language)} · ${event.evidence.close}`
      : `${card.name} · ${event.interval} · ${technicalConditionName(event.condition.kind, language)} · ${event.evidence.close}`;
    const sent = await this.notifications.send(title, body);
    await this.storage.updateTechnicalAlertNotification(
      event.id,
      subscription.id,
      sent ? "sent" : "failed",
      sent ? null : "notification delivery failed",
      sent ? now.toISOString() : null
    );
  }
}

export function technicalConditionName(kind: TechnicalAlertEvent["condition"]["kind"], language: SupportedLanguage): string {
  const names = language === "zh-CN"
    ? { resistance_breakout: "放量突破压力", support_hold: "支撑企稳", support_breakdown: "放量跌破支撑", volume_expansion: "成交量放大", macd_cross: "MACD 交叉", ma_cross: "均线交叉" }
    : { resistance_breakout: "Resistance breakout", support_hold: "Support hold", support_breakdown: "Support breakdown", volume_expansion: "Volume expansion", macd_cross: "MACD cross", ma_cross: "MA cross" };
  return names[kind];
}

function groupSubscriptions(subscriptions: TechnicalAlertSubscription[]): TechnicalAlertSubscription[][] {
  const groups = new Map<string, TechnicalAlertSubscription[]>();
  for (const item of subscriptions) {
    const key = `${item.stockCardId}:${item.currentRevision.interval}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()];
}

function isEvaluationDue(subscription: TechnicalAlertSubscription, now: Date): boolean {
  if (subscription.nextEvaluationAt && new Date(subscription.nextEvaluationAt).getTime() > now.getTime()) return false;
  if (subscription.evaluationStatus === "paused" && !subscription.nextEvaluationAt) return false;
  if (!subscription.lastEvaluatedBarTime) return true;
  const interval = subscription.currentRevision.interval;
  const grace = interval === "1d" ? 120_000 : 30_000;
  const cursor = new Date(now.getTime() - grace);
  cursor.setUTCSeconds(0, 0);
  const step = interval === "1d" ? 60 * 60_000 : 60_000;
  const attempts = interval === "1d" ? 24 * 8 : 60 * 24 * 8;
  for (let index = 0; index < attempts; index += 1) {
    if (isExpectedBarEnd(cursor, subscription.market, interval, subscription.symbol)) {
      return cursor.toISOString() > subscription.lastEvaluatedBarTime;
    }
    cursor.setTime(cursor.getTime() - step);
  }
  return false;
}

export function technicalAlertRetryDelayMs(subscriptionId: string, failureCount: number, error: Pick<ProviderError, "code" | "retryAfterMs">): number | null {
  if (["unsupported_market", "unsupported_capability", "invalid_request", "auth_error", "cancelled"].includes(error.code)) return null;
  if (error.code === "rate_limited") {
    const candidate = error.retryAfterMs;
    return Number.isFinite(candidate) && (candidate ?? 0) > 0
      ? Math.min(30 * 60_000, Math.max(30_000, candidate!))
      : 5 * 60_000;
  }
  const base = Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, failureCount - 1));
  const hash = stableHash(`${subscriptionId}:${failureCount}`);
  const jitter = (hash % 2001) / 10_000 - 0.1;
  return Math.round(base * (1 + jitter));
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

async function runWithConcurrency<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      await work(item);
    }
  }));
}
