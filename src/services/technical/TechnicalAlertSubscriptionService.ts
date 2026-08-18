import type {
  KLineSeries,
  StockCard,
  TechnicalAlertCondition,
  TechnicalAlertSubscription,
  TechnicalAlertSubscriptionRevision
} from "../../types/domain";
import type { StorageService } from "../storage/StorageService";
import { CompletedBarResolver } from "./CompletedBarResolver";
import { buildTechnicalIndicatorSeries } from "./TechnicalIndicatorSeries";
import { conditionMatches } from "./TechnicalAlertEvaluator";
import {
  DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION,
  DEFAULT_TECHNICAL_RULE_SET
} from "./TechnicalAnalysisConfig";
import { createTechnicalConditionSignature } from "./TechnicalConditionSignature";

type LockedRevisionVersions = Pick<
  TechnicalAlertSubscriptionRevision,
  "interval" | "technicalRulesVersion" | "alertEvaluatorContractVersion"
>;

type RevisionStorage = Pick<StorageService, "switchTechnicalAlertRevision">;

export class TechnicalAlertRevisionPreparationError extends Error {
  constructor(public readonly code: "calendar_unavailable" | "no_completed_bars") {
    super(code);
    this.name = "TechnicalAlertRevisionPreparationError";
  }
}

export class TechnicalAlertSubscriptionService {
  constructor(
    private readonly storage: RevisionStorage,
    private readonly completedBarResolver = new CompletedBarResolver(),
    private readonly createId: (prefix: string) => string = defaultCreateId,
    private readonly now: () => Date = () => new Date()
  ) {}

  async switchRevision(input: {
    card: StockCard;
    series: KLineSeries;
    existing: TechnicalAlertSubscription | null;
    condition: TechnicalAlertCondition;
    locked?: LockedRevisionVersions;
  }): Promise<TechnicalAlertSubscription> {
    const now = this.now();
    const completedResolution = this.completedBarResolver.resolveWithStatus(input.series, now);
    if (completedResolution.status !== "ready") {
      throw new TechnicalAlertRevisionPreparationError("calendar_unavailable");
    }
    const completed = completedResolution.points;
    const latestIndex = completed.length - 1;
    if (latestIndex < 0) {
      throw new TechnicalAlertRevisionPreparationError("no_completed_bars");
    }

    const technicalRulesVersion = input.locked?.technicalRulesVersion ?? DEFAULT_TECHNICAL_RULE_SET.version;
    const alertEvaluatorContractVersion = input.locked?.alertEvaluatorContractVersion
      ?? DEFAULT_ALERT_EVALUATOR_CONTRACT_VERSION;
    const interval = input.locked?.interval ?? input.series.interval;
    const indicators = buildTechnicalIndicatorSeries(completed).points;
    const baselineMatchState = latestIndex > 0
      && conditionMatches(input.condition, completed, indicators, latestIndex)
      ? "matched"
      : "armed";
    const createdAt = now.toISOString();
    const subscriptionId = input.existing?.id ?? this.createId("technical-subscription");
    const signature = createTechnicalConditionSignature({
      stockCardId: input.card.id,
      market: input.card.market,
      symbol: input.card.symbol,
      interval,
      condition: input.condition,
      technicalRulesVersion,
      alertEvaluatorContractVersion
    });

    return this.storage.switchTechnicalAlertRevision({
      subscriptionId,
      stockCardId: input.card.id,
      market: input.card.market,
      symbol: input.card.symbol,
      enabled: input.existing?.enabled ?? true,
      expectedCurrentRevisionId: input.existing?.currentRevisionId ?? null,
      revision: {
        id: this.createId("technical-revision"),
        subscriptionId,
        revisionNumber: (input.existing?.currentRevision.revisionNumber ?? 0) + 1,
        interval,
        condition: input.condition,
        technicalRulesVersion,
        alertEvaluatorContractVersion,
        createdAt
      },
      baselineMatchState,
      baselineBarTime: completed[latestIndex].time,
      signatureVersion: signature.signatureVersion,
      conditionSignature: signature.conditionSignature,
      marketCalendarVersion: completedResolution.calendarVersion,
      updatedAt: createdAt
    });
  }
}

function defaultCreateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
