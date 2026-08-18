import { useState } from "react";
import type {
  TechnicalAlertCondition,
  TechnicalAlertSubscription,
  TechnicalAnalysisResult,
  TechnicalMovingAveragePeriod
} from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { technicalConditionName } from "../services/technical/TechnicalAlertScheduler";
import { AlertEvaluatorRegistry } from "../services/technical/TechnicalAlertEvaluator";
import { TechnicalRuleSetRegistry } from "../services/technical/TechnicalAnalysisConfig";

export function TechnicalAlertPanel({
  analysis,
  subscriptions,
  language,
  onCreate,
  onToggle,
  onUpdate,
  onDelete
}: {
  analysis: TechnicalAnalysisResult;
  subscriptions: TechnicalAlertSubscription[];
  language: SupportedLanguage;
  onCreate: (condition: TechnicalAlertCondition) => void;
  onToggle: (subscription: TechnicalAlertSubscription) => void;
  onUpdate: (subscription: TechnicalAlertSubscription) => void;
  onDelete: (subscription: TechnicalAlertSubscription) => void;
}) {
  const [fast, setFast] = useState<TechnicalMovingAveragePeriod>(5);
  const [slow, setSlow] = useState<TechnicalMovingAveragePeriod>(20);
  const [direction, setDirection] = useState<"golden" | "death" | "both">("both");
  const support = analysis.supports[0];
  const resistance = analysis.resistances[0];
  const labels = language === "zh-CN" ? zhLabels : enLabels;
  const candidates: Array<{ key: string; disabled?: boolean; condition: TechnicalAlertCondition }> = [
    { key: "resistance_breakout", disabled: !resistance, condition: { kind: "resistance_breakout", zone: resistance!, minimumVolumeRatio: 1.5 } },
    { key: "support_hold", disabled: !support, condition: { kind: "support_hold", zone: support!, confirmationBars: 3 } },
    { key: "support_breakdown", disabled: !support, condition: { kind: "support_breakdown", zone: support!, minimumVolumeRatio: 1.5 } },
    { key: "volume_expansion", condition: { kind: "volume_expansion", minimumVolumeRatio: 1.5 } },
    { key: "macd_cross", condition: { kind: "macd_cross", direction } }
  ];
  return (
    <section className="technical-alert-panel">
      <div className="technical-alert-heading">
        <div><h5>{labels.title}</h5><p>{labels.description}</p></div>
      </div>
      <div className="technical-alert-actions">
        {candidates.map((candidate) => (
          <button key={candidate.key} type="button" disabled={candidate.disabled} onClick={() => onCreate(candidate.condition)}>
            + {technicalConditionName(candidate.condition.kind, language)}
          </button>
        ))}
      </div>
      <div className="ma-alert-builder">
        <select value={fast} onChange={(event) => setFast(Number(event.target.value) as TechnicalMovingAveragePeriod)}>
          {[5, 10, 20].map((period) => <option key={period} value={period}>MA{period}</option>)}
        </select>
        <span>×</span>
        <select value={slow} onChange={(event) => setSlow(Number(event.target.value) as TechnicalMovingAveragePeriod)}>
          {[10, 20, 60].filter((period) => period > fast).map((period) => <option key={period} value={period}>MA{period}</option>)}
        </select>
        <select value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}>
          <option value="both">{labels.both}</option><option value="golden">{labels.golden}</option><option value="death">{labels.death}</option>
        </select>
        <button type="button" disabled={fast >= slow} onClick={() => onCreate({ kind: "ma_cross", fastPeriod: fast, slowPeriod: slow, direction })}>
          + {labels.maCross}
        </button>
      </div>
      <div className="technical-subscription-list">
        {subscriptions.length === 0 ? <p className="empty-copy">{labels.empty}</p> : subscriptions.map((subscription) => {
          const revision = subscription.currentRevision;
          const supported = Boolean(TechnicalRuleSetRegistry.resolve(revision.technicalRulesVersion))
            && Boolean(AlertEvaluatorRegistry.resolve(revision.alertEvaluatorContractVersion));
          return (
            <article key={subscription.id} className="technical-subscription-row">
              <div>
                <b>{technicalConditionName(revision.condition.kind, language)} · {revision.interval}</b>
                <span>{supported ? (subscription.matchState === "armed" ? labels.armed : labels.matched) : labels.unsupported}</span>
                {subscription.recoveryGapFrom ? <small>{labels.recoveryGap}</small> : null}
                <small>r{revision.revisionNumber} · {revision.technicalRulesVersion} · {revision.alertEvaluatorContractVersion}</small>
              </div>
              <div className="technical-subscription-buttons">
                <button type="button" onClick={() => onToggle(subscription)}>{subscription.enabled ? labels.pause : labels.enable}</button>
                <button type="button" onClick={() => onUpdate(subscription)}>{labels.update}</button>
                <button className="danger-link" type="button" onClick={() => onDelete(subscription)}>{labels.remove}</button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const zhLabels = { title: "技术条件提醒", description: "条件、区域和规则版本会随订阅锁定。", both: "双向", golden: "金叉", death: "死叉", maCross: "均线交叉", empty: "当前周期尚未订阅技术条件。", armed: "已布防", matched: "已触发，等待重新布防", unsupported: "当前版本无法评估", recoveryGap: "部分历史未检查", pause: "暂停", enable: "启用", update: "更新到当前结构", remove: "删除" };
const enLabels = { title: "Technical alerts", description: "Conditions, levels and rule versions are locked by revision.", both: "Both", golden: "Golden", death: "Death", maCross: "MA cross", empty: "No technical alert is subscribed for this interval.", armed: "Armed", matched: "Matched; waiting to re-arm", unsupported: "Evaluator version unavailable", recoveryGap: "Some history was not checked", pause: "Pause", enable: "Enable", update: "Update to current structure", remove: "Delete" };
