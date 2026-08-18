import { describe, expect, it } from "vitest";
import type { KLinePoint, TechnicalAlertSubscription } from "../../types/domain";
import { AlertEvaluatorRegistry, selectFreshestEventsBySubscription } from "./TechnicalAlertEvaluator";
import { DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION, DEFAULT_TECHNICAL_RULE_SET, TechnicalRuleSetRegistry } from "./TechnicalAnalysisConfig";

describe("technical alert version registries", () => {
  it("resolve only explicitly registered versions", () => {
    expect(TechnicalRuleSetRegistry.resolve("technical-rules-v1")?.version).toBe("technical-rules-v1");
    expect(TechnicalRuleSetRegistry.resolve("unknown")).toBeNull();
    expect(AlertEvaluatorRegistry.resolve(DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION)?.version).toBe(DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION);
    expect(AlertEvaluatorRegistry.resolve("unknown")).toBeNull();
  });
});

describe("technical alert evaluator", () => {
  it("persists the edge state and creates a deterministic idempotency key", () => {
    const points = makePoints();
    const subscription = makeSubscription(points.at(-2)!.time);
    const evaluator = AlertEvaluatorRegistry.resolve(DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION)!;
    const result = evaluator.evaluate({ subscription, completedPoints: points, rules: DEFAULT_TECHNICAL_RULE_SET, mode: "live", now: new Date("2026-06-02T03:00:00Z") });
    expect(result.matchState).toBe("matched");
    expect(result.events).toHaveLength(1);
    expect(result.events[0].idempotencyKey).toBe(`sub:rev:resistance_breakout:${points.at(-1)!.time}`);
  });

  it("selects the latest fresh event independently for each subscription", () => {
    const evaluator = AlertEvaluatorRegistry.resolve(DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION)!;
    const points = makePoints();
    const first = evaluator.evaluate({ subscription: makeSubscription(points.at(-2)!.time, "one"), completedPoints: points, rules: DEFAULT_TECHNICAL_RULE_SET, mode: "catch_up", now: new Date("2026-06-02T03:26:00Z") }).events[0];
    const second = { ...first, id: "two", subscriptionId: "two", completedBarTime: "2026-06-02T03:24:00.000Z" };
    expect(selectFreshestEventsBySubscription([first, second], new Date("2026-06-02T03:26:00Z"))).toHaveLength(2);
  });
});

function makePoints(): KLinePoint[] {
  return Array.from({ length: 21 }, (_, index) => ({
    time: new Date(Date.UTC(2026, 5, 2, 1, 45 + index * 5)).toISOString(),
    open: index === 20 ? 10.5 : 10,
    high: index === 20 ? 12.2 : 10.5,
    low: 9.5,
    close: index === 20 ? 12 : 10,
    volume: index === 20 ? 300 : 100
  }));
}

function makeSubscription(lastEvaluatedBarTime: string, id = "sub"): TechnicalAlertSubscription {
  const now = "2026-06-02T00:00:00.000Z";
  return {
    id, stockCardId: "card", market: "SH", symbol: "600000", enabled: true, currentRevisionId: "rev",
    currentRevision: { id: "rev", subscriptionId: id, revisionNumber: 1, interval: "5m", condition: { kind: "resistance_breakout", zone: { id: "z", side: "resistance", low: 10.8, high: 11, center: 10.9, touches: 2, lastTouchedAt: now, basis: ["pivot"] }, minimumVolumeRatio: 1.5 }, technicalRulesVersion: "technical-rules-v1", alertEvaluatorContractVersion: DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION, createdAt: now },
    matchState: "armed", evaluationStatus: "ready", signatureVersion: "technical-condition-signature-v1", conditionSignature: "test",
    marketCalendarVersion: "trading-session-calendar-sh-2026-v1", lastEvaluationAttemptAt: null, consecutiveFailures: 0,
    lastEvaluationErrorCode: null, lastEvaluationErrorMessage: null, nextEvaluationAt: null,
    lastEvaluatedBarTime, lastTriggeredAt: null, lastNotifiedAt: null,
    recoveryGapFrom: null, recoveryGapTo: null, recoveryGapReason: null, recoveryGapProviderId: null, recoveryGapFirstDetectedAt: null,
    recoveryGapLastAttemptedAt: null, createdAt: now, updatedAt: now
  };
}
