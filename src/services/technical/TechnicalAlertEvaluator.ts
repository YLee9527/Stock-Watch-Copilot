import type {
  ChartInterval,
  KLinePoint,
  TechnicalAlertCondition,
  TechnicalAlertEvent,
  TechnicalAlertEvidence,
  TechnicalAlertMatchState,
  TechnicalAlertSubscription,
  TechnicalIndicatorPoint
} from "../../types/domain";
import type { TechnicalRuleSet } from "./TechnicalAnalysisConfig";
import { DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION } from "./TechnicalAnalysisConfig";
import { buildTechnicalIndicatorSeries } from "./TechnicalIndicatorSeries";

export type AlertEvaluationBatch = {
  matchState: TechnicalAlertMatchState;
  lastEvaluatedBarTime: string | null;
  lastTriggeredAt: string | null;
  recoveryGapFrom: string | null;
  recoveryGapTo: string | null;
  events: TechnicalAlertEvent[];
};

export type AlertEvaluatorContract = {
  version: string;
  evaluate(input: {
    subscription: TechnicalAlertSubscription;
    completedPoints: KLinePoint[];
    rules: Readonly<TechnicalRuleSet>;
    mode: "live" | "catch_up";
    now?: Date;
  }): AlertEvaluationBatch;
};

const v1: AlertEvaluatorContract = {
  version: DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION,
  evaluate: evaluateV1
};

const EVALUATORS = new Map<string, AlertEvaluatorContract>([[v1.version, v1]]);

export class AlertEvaluatorRegistry {
  static resolve(version: string): AlertEvaluatorContract | null {
    return EVALUATORS.get(version) ?? null;
  }

  static versions(): string[] {
    return [...EVALUATORS.keys()];
  }
}

export function selectFreshestEventsBySubscription(
  events: TechnicalAlertEvent[],
  now = new Date()
): TechnicalAlertEvent[] {
  const latest = new Map<string, TechnicalAlertEvent>();
  for (const event of events) {
    if (!isFresh(event, now)) continue;
    const existing = latest.get(event.subscriptionId);
    if (!existing || event.completedBarTime > existing.completedBarTime) latest.set(event.subscriptionId, event);
  }
  return [...latest.values()];
}

function evaluateV1({ subscription, completedPoints, mode, now = new Date() }: Parameters<AlertEvaluatorContract["evaluate"]>[0]): AlertEvaluationBatch {
  const revision = subscription.currentRevision;
  const indicators = buildTechnicalIndicatorSeries(completedPoints).points;
  const lastIndex = subscription.lastEvaluatedBarTime
    ? completedPoints.findIndex((point) => point.time === subscription.lastEvaluatedBarTime)
    : -1;
  const allNewStart = subscription.lastEvaluatedBarTime
    ? (lastIndex >= 0 ? lastIndex + 1 : 0)
    : Math.max(0, completedPoints.length - 1);
  const boundedStart = Math.max(allNewStart, completedPoints.length - 60);
  const recoveryGapFrom = subscription.lastEvaluatedBarTime && lastIndex < 0
    ? subscription.lastEvaluatedBarTime
    : boundedStart > allNewStart ? completedPoints[allNewStart]?.time ?? null : null;
  const recoveryGapTo = subscription.lastEvaluatedBarTime && lastIndex < 0
    ? completedPoints[boundedStart]?.time ?? null
    : boundedStart > allNewStart ? completedPoints[boundedStart - 1]?.time ?? null : null;
  let state = subscription.matchState;
  let lastTriggeredAt = subscription.lastTriggeredAt;
  const events: TechnicalAlertEvent[] = [];

  for (let index = boundedStart; index < completedPoints.length; index += 1) {
    const matched = index > 0 && conditionMatches(revision.condition, completedPoints, indicators, index);
    if (state === "armed" && matched) {
      state = "matched";
      const triggeredAt = now.toISOString();
      lastTriggeredAt = triggeredAt;
      events.push(createEvent(subscription, index, completedPoints, indicators, mode, triggeredAt));
    } else if (state === "matched" && !matched) {
      state = "armed";
    }
  }
  return {
    matchState: state,
    lastEvaluatedBarTime: completedPoints.at(-1)?.time ?? subscription.lastEvaluatedBarTime,
    lastTriggeredAt,
    recoveryGapFrom,
    recoveryGapTo,
    events
  };
}

export function conditionMatches(
  condition: TechnicalAlertCondition,
  points: KLinePoint[],
  indicators: TechnicalIndicatorPoint[],
  index: number
): boolean {
  const current = points[index];
  const previous = points[index - 1];
  const metric = indicators[index];
  const previousMetric = indicators[index - 1];
  if (!current || !previous || !metric || !previousMetric) return false;
  switch (condition.kind) {
    case "resistance_breakout":
      return previous.close <= condition.zone.high
        && current.close > condition.zone.high
        && (metric.volumeRatio ?? -Infinity) >= condition.minimumVolumeRatio;
    case "support_breakdown":
      return previous.close >= condition.zone.low
        && current.close < condition.zone.low
        && (metric.volumeRatio ?? -Infinity) >= condition.minimumVolumeRatio;
    case "support_hold": {
      const window = points.slice(Math.max(0, index - condition.confirmationBars + 1), index + 1);
      return window.length === condition.confirmationBars
        && window.some((point) => point.low <= condition.zone.high && point.high >= condition.zone.low)
        && window.every((point) => point.close >= condition.zone.low)
        && current.close >= condition.zone.center;
    }
    case "volume_expansion":
      return (previousMetric.volumeRatio ?? Infinity) < condition.minimumVolumeRatio
        && (metric.volumeRatio ?? -Infinity) >= condition.minimumVolumeRatio;
    case "macd_cross":
      return crossMatches(
        previousMetric.macdDif,
        previousMetric.macdDea,
        metric.macdDif,
        metric.macdDea,
        condition.direction
      );
    case "ma_cross":
      return crossMatches(
        maValue(previousMetric, condition.fastPeriod),
        maValue(previousMetric, condition.slowPeriod),
        maValue(metric, condition.fastPeriod),
        maValue(metric, condition.slowPeriod),
        condition.direction
      );
  }
}

function crossMatches(
  previousFast: number | null,
  previousSlow: number | null,
  currentFast: number | null,
  currentSlow: number | null,
  direction: "golden" | "death" | "both"
): boolean {
  if (previousFast === null || previousSlow === null || currentFast === null || currentSlow === null) return false;
  const golden = previousFast <= previousSlow && currentFast > currentSlow;
  const death = previousFast >= previousSlow && currentFast < currentSlow;
  return direction === "both" ? golden || death : direction === "golden" ? golden : death;
}

function maValue(point: TechnicalIndicatorPoint, period: 5 | 10 | 20 | 60): number | null {
  return point[`ma${period}` as "ma5" | "ma10" | "ma20" | "ma60"];
}

function createEvent(
  subscription: TechnicalAlertSubscription,
  index: number,
  points: KLinePoint[],
  indicators: TechnicalIndicatorPoint[],
  mode: "live" | "catch_up",
  triggeredAt: string
): TechnicalAlertEvent {
  const revision = subscription.currentRevision;
  const point = points[index];
  const previous = points[index - 1];
  const metric = indicators[index];
  const matchKey = conditionMatchKey(revision.condition, indicators[index - 1], metric);
  const idempotencyKey = [subscription.id, revision.id, matchKey, point.time].join(":");
  const evidence: TechnicalAlertEvidence = {
    previousClose: previous?.close ?? null,
    close: point.close,
    low: point.low,
    volumeRatio: metric.volumeRatio,
    macdDif: metric.macdDif,
    macdDea: metric.macdDea,
    fastMa: revision.condition.kind === "ma_cross" ? maValue(metric, revision.condition.fastPeriod) : null,
    slowMa: revision.condition.kind === "ma_cross" ? maValue(metric, revision.condition.slowPeriod) : null
  };
  return {
    id: createId("technical-event"),
    idempotencyKey,
    subscriptionId: subscription.id,
    revisionId: revision.id,
    stockCardId: subscription.stockCardId,
    market: subscription.market,
    symbol: subscription.symbol,
    interval: revision.interval,
    conditionMatchKey: matchKey,
    condition: revision.condition,
    technicalRulesVersion: revision.technicalRulesVersion,
    alertEvaluatorContractVersion: revision.alertEvaluatorContractVersion,
    marketCalendarVersion: null,
    completedBarTime: point.time,
    evidence,
    messageCode: `technicalAlert.${revision.condition.kind}`,
    messageParams: { price: point.close, interval: revision.interval },
    evaluationMode: mode,
    notificationStatus: "pending",
    notificationError: null,
    triggeredAt,
    createdAt: triggeredAt
  };
}

function conditionMatchKey(condition: TechnicalAlertCondition, previous: TechnicalIndicatorPoint, current: TechnicalIndicatorPoint): string {
  if (condition.kind === "ma_cross") {
    const direction = (maValue(previous, condition.fastPeriod) ?? 0) <= (maValue(previous, condition.slowPeriod) ?? 0)
      && (maValue(current, condition.fastPeriod) ?? 0) > (maValue(current, condition.slowPeriod) ?? 0) ? "golden" : "death";
    return `${condition.kind}:${condition.fastPeriod}:${condition.slowPeriod}:${direction}`;
  }
  if (condition.kind === "macd_cross") {
    const direction = (previous.macdDif ?? 0) <= (previous.macdDea ?? 0) && (current.macdDif ?? 0) > (current.macdDea ?? 0) ? "golden" : "death";
    return `${condition.kind}:${direction}`;
  }
  return condition.kind;
}

function isFresh(event: TechnicalAlertEvent, now: Date): boolean {
  const age = now.getTime() - new Date(event.completedBarTime).getTime();
  if (age < 0) return false;
  if (event.interval === "1d") return age <= 36 * 60 * 60_000;
  return age <= Number(event.interval.slice(0, -1)) * 2 * 60_000;
}

function createId(prefix: string): string {
  return `${prefix}-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}
