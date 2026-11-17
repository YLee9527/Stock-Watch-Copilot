import type {
  AlertEvent,
  AlertKind,
  AlertState,
  MarketProviderSettings,
  NormalizedQuote,
  QuoteRefreshResult,
  StockCard,
  StockPositionSummary,
  TraySummary
} from "../../types/domain";
import { translate, type SupportedLanguage } from "../i18n/I18nService";
import { effectivePlanQuantity } from "../plans/planQuantity";
import { identityKey } from "../market/MarketDataService";

export type PriceAlertMatch = {
  alertKind: AlertKind;
  targetPrice: number;
};

export type AlertNotificationCandidate = {
  quantity?: string | null;
  stockCardId: string;
  market: StockCard["market"];
  symbol: string;
  name: string;
  alertKind: AlertKind;
  targetPrice: number;
  currentPrice: number;
  title: string;
  body: string;
  message: string;
};

export type AlertEvaluationResult = {
  states: AlertState[];
  candidates: AlertNotificationCandidate[];
  summary: TraySummary;
};

export type AlertStateEvaluationResult = {
  states: AlertState[];
  summary: TraySummary;
};

type EvaluateInput = {
  cards: StockCard[];
  quotes: Map<string, NormalizedQuote>;
  settings: MarketProviderSettings;
  alertStates: AlertState[];
  refreshResult: QuoteRefreshResult;
  language?: SupportedLanguage;
  now?: Date;
  positionSummaries?: ReadonlyMap<string, StockPositionSummary>;
};

export class AlertService {
  evaluate(input: EvaluateInput): AlertEvaluationResult {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const stateByKey = new Map(input.alertStates.map((state) => [alertStateKey(state), state]));
    const nextStates: AlertState[] = [...input.alertStates];
    const nextStateIndexes = new Map(nextStates.map((state, index) => [alertStateKey(state), index]));
    const candidates: AlertNotificationCandidate[] = [];
    let nearBuyCount = 0;
    let nearSellCount = 0;
    let errorCount = 0;

    for (const card of input.cards) {
      const quote = input.quotes.get(identityKey(card));
      if (!quote || quote.status !== "ok" || quote.price === null) {
        errorCount += 1;
      }

      const position = input.positionSummaries?.get(card.id);
      const matches = getPriceAlertMatches(card, quote, input.settings.nearPriceThreshold).filter(
        match => match.alertKind !== "near_sell" || !card.plannedSellQuantity || effectivePlanQuantity(card, true, position) !== null
      );
      if (matches.some((match) => match.alertKind === "near_buy")) {
        nearBuyCount += 1;
      }
      if (matches.some((match) => match.alertKind === "near_sell")) {
        nearSellCount += 1;
      }

      for (const target of getConfiguredTargets(card)) {
        const isNear = matches.some(
          (match) => match.alertKind === target.alertKind && match.targetPrice === target.targetPrice
        );
        const previous = stateByKey.get(alertStateKey({ stockCardId: card.id, ...target }));
        const wasNear = previous?.lastState === "near";
        const nextState: AlertState = {
          stockCardId: card.id,
          alertKind: target.alertKind,
          targetPrice: target.targetPrice,
          lastState: isNear ? "near" : "not_near",
          lastNotifiedAt: previous?.lastNotifiedAt ?? null,
          lastEnteredAt: isNear ? (wasNear ? previous?.lastEnteredAt ?? nowIso : nowIso) : previous?.lastEnteredAt ?? null,
          updatedAt: nowIso
        };

        upsertState(nextStates, nextStateIndexes, nextState);

        if (
          isNear &&
          !wasNear &&
          quote?.price !== null &&
          quote?.price !== undefined &&
          shouldCreateNotificationCandidate(target.alertKind, input.settings, previous, now)
        ) {
          const quantity = effectivePlanQuantity(card, target.alertKind === "near_sell", position);
          candidates.push(createNotificationCandidate(card, quote, target.alertKind, target.targetPrice, input.language ?? "zh-CN", quantity));
        }
      }
    }

    return {
      states: nextStates,
      candidates,
      summary: {
        requestedQuoteProviderId: input.settings.quoteProviderId,
        effectiveQuoteProviderId: input.refreshResult.effectiveQuoteProviderId,
        autoRefreshEnabled: input.settings.autoRefreshEnabled,
        notificationsEnabled: input.settings.notificationsEnabled,
        nearBuyCount,
        nearSellCount,
        errorCount,
        lastUpdatedAt: input.refreshResult.finishedAt,
        floatingPinnedCount: 0
      }
    };
  }

  evaluateStateOnly(input: EvaluateInput): AlertStateEvaluationResult {
    const evaluation = this.evaluate(input);
    return {
      states: evaluation.states,
      summary: evaluation.summary
    };
  }

  markNotificationsSent(states: AlertState[], candidates: AlertNotificationCandidate[], notifiedAt: string): AlertState[] {
    if (candidates.length === 0) {
      return states;
    }

    const notifiedKeys = new Set(
      candidates.map((candidate) =>
        alertStateKey({
          stockCardId: candidate.stockCardId,
          alertKind: candidate.alertKind,
          targetPrice: candidate.targetPrice
        })
      )
    );

    return states.map((state) =>
      notifiedKeys.has(alertStateKey(state)) ? { ...state, lastNotifiedAt: notifiedAt, updatedAt: notifiedAt } : state
    );
  }

  createEvents(candidates: AlertNotificationCandidate[], notifiedAt: string): AlertEvent[] {
    return candidates.map((candidate) => ({
      id: createId("alert"),
      stockCardId: candidate.stockCardId,
      market: candidate.market,
      symbol: candidate.symbol,
      alertKind: candidate.alertKind,
      targetPrice: candidate.targetPrice,
      currentPrice: candidate.currentPrice,
      message: candidate.message,
      notifiedAt,
      createdAt: notifiedAt
    }));
  }
}

export function getPriceAlertMatches(
  card: StockCard,
  quote: NormalizedQuote | undefined,
  nearPriceThreshold = 0.01
): PriceAlertMatch[] {
  return getPlanPriceSignals(card, quote, nearPriceThreshold).flatMap(signal =>
    signal.kind === "near_buy" || signal.kind === "near_sell" ? [{ alertKind: signal.kind, targetPrice: signal.targetPrice }] : []);
}

export type PlanSignalKind = AlertKind | "buy_reached" | "sell_reached";
export function getPlanPriceSignals(card: StockCard, quote: NormalizedQuote | undefined, threshold = 0.01): Array<{ kind: PlanSignalKind; targetPrice: number }> {
  if (!quote || quote.status !== "ok" || quote.price === null || !Number.isFinite(quote.price) || quote.price <= 0) return [];
  const signals: Array<{ kind: PlanSignalKind; targetPrice: number }> = [];
  for (const [target, near, reached, buy] of [[card.plannedBuyPrice, "near_buy", "buy_reached", true], [card.plannedSellPrice, "near_sell", "sell_reached", false]] as const) {
    if (target === null || !Number.isFinite(target) || target <= 0) continue;
    if (isNearPrice(quote.price, target, threshold)) signals.push({ kind: near, targetPrice: target });
    if (buy ? quote.price <= target : quote.price >= target) signals.push({ kind: reached, targetPrice: target });
  }
  return signals;
}

export function isNearPrice(currentPrice: number, targetPrice: number, threshold = 0.01): boolean {
  if (targetPrice <= 0) {
    return false;
  }

  return Math.abs(currentPrice - targetPrice) / targetPrice <= threshold;
}

export function alertStateKey(input: Pick<AlertState, "stockCardId" | "alertKind" | "targetPrice">): string {
  return `${input.stockCardId}:${input.alertKind}:${input.targetPrice}`;
}

function getConfiguredTargets(card: StockCard): PriceAlertMatch[] {
  const targets: PriceAlertMatch[] = [];
  if (card.plannedSellPrice !== null) {
    targets.push({ alertKind: "near_sell", targetPrice: card.plannedSellPrice });
  }
  if (card.plannedBuyPrice !== null) {
    targets.push({ alertKind: "near_buy", targetPrice: card.plannedBuyPrice });
  }
  return targets;
}

function shouldCreateNotificationCandidate(
  alertKind: AlertKind,
  settings: MarketProviderSettings,
  previous: AlertState | undefined,
  now: Date
): boolean {
  if (!settings.notificationsEnabled) {
    return false;
  }
  if (alertKind === "near_buy" && !settings.notifyNearBuyEnabled) {
    return false;
  }
  if (alertKind === "near_sell" && !settings.notifyNearSellEnabled) {
    return false;
  }
  if (!previous?.lastNotifiedAt) {
    return true;
  }

  return now.getTime() - new Date(previous.lastNotifiedAt).getTime() >= settings.notificationCooldownMs;
}

function createNotificationCandidate(
  card: StockCard,
  quote: NormalizedQuote,
  alertKind: AlertKind,
  targetPrice: number,
  language: SupportedLanguage,
  quantity: string | null
): AlertNotificationCandidate {
  const isBuy = alertKind === "near_buy";
  const label = translate(language, isBuy ? "notification.buyTarget" : "notification.sellTarget");
  const name = quote.name || card.name;
  const title = translate(language, "notification.title", { name, targetLabel: label, targetPrice: formatPrice(targetPrice) });
  const priceMessage = translate(language, "notification.body", {
    currentPrice: formatPrice(quote.price ?? 0),
    name,
    targetLabel: label,
    targetPrice: formatPrice(targetPrice)
  });
  const body = quantity ? `${priceMessage} ${language === "zh-CN" ? `计划${isBuy ? "买入" : "卖出"} ${quantity} 股。` : `Planned ${isBuy ? "buy" : "sell"}: ${quantity} shares.`}` : priceMessage;

  return {
    quantity,
    stockCardId: card.id,
    market: card.market,
    symbol: card.symbol,
    name,
    alertKind,
    targetPrice,
    currentPrice: quote.price ?? 0,
    title,
    body,
    message: body
  };
}

function upsertState(states: AlertState[], indexes: Map<string, number>, state: AlertState): void {
  const key = alertStateKey(state);
  const index = indexes.get(key);
  if (index === undefined) {
    indexes.set(key, states.length);
    states.push(state);
    return;
  }

  states[index] = state;
}

function formatPrice(value: number): string {
  return Number.isInteger(value) ? value.toFixed(2) : value.toFixed(2);
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
