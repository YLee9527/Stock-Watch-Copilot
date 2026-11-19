import { Select } from "./Select";
import { useState } from "react";
import type {
  TechnicalAlertCondition,
  TechnicalAlertSubscription,
  TechnicalAlertSubscriptionRevision,
  TechnicalAnalysisResult,
  TechnicalMovingAveragePeriod
} from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { technicalConditionDescription, technicalConditionName } from "../services/technical/TechnicalAlertPresenter";
import { AlertEvaluatorRegistry } from "../services/technical/TechnicalAlertEvaluator";
import { TechnicalRuleSetRegistry } from "../services/technical/TechnicalAnalysisConfig";
import { StorageService } from "../services/storage/StorageService";

const storage = new StorageService();

export function TechnicalAlertPanel({
  analysis,
  subscriptions,
  language,
  onCreate,
  onToggle,
  onUpdate,
  onRetry,
  onRestore,
  onDelete
}: {
  analysis: TechnicalAnalysisResult | null;
  subscriptions: TechnicalAlertSubscription[];
  language: SupportedLanguage;
  onCreate: (condition: TechnicalAlertCondition) => void;
  onToggle: (subscription: TechnicalAlertSubscription) => void;
  onUpdate: (subscription: TechnicalAlertSubscription) => void;
  onRetry: (subscription: TechnicalAlertSubscription) => void;
  onRestore: (subscription: TechnicalAlertSubscription, revision: TechnicalAlertSubscriptionRevision) => void;
  onDelete: (subscription: TechnicalAlertSubscription) => void;
}) {
  const [fast, setFast] = useState<TechnicalMovingAveragePeriod>(5);
  const [slow, setSlow] = useState<TechnicalMovingAveragePeriod>(20);
  const [direction, setDirection] = useState<"golden" | "death" | "both">("both");
  const [history, setHistory] = useState<Record<string, TechnicalAlertSubscriptionRevision[] | null>>({});
  const support = analysis?.supports[0];
  const resistance = analysis?.resistances[0];
  const labels = language === "zh-CN" ? zhLabels : enLabels;
  async function toggleHistory(subscription: TechnicalAlertSubscription) {
    if (history[subscription.id] !== undefined) {
      setHistory((current) => { const next = { ...current }; delete next[subscription.id]; return next; });
      return;
    }
    setHistory((current) => ({ ...current, [subscription.id]: null }));
    try {
      const revisions = await storage.loadTechnicalAlertRevisions(subscription.id);
      setHistory((current) => ({ ...current, [subscription.id]: revisions }));
    } catch {
      setHistory((current) => ({ ...current, [subscription.id]: [] }));
    }
  }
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
          <button key={candidate.key} type="button" disabled={!analysis || candidate.disabled} onClick={() => onCreate(candidate.condition)}>
            + {technicalConditionName(candidate.condition.kind, language)}
          </button>
        ))}
      </div>
      <div className="ma-alert-builder">
        <Select value={fast} onChange={(event) => setFast(Number(event.target.value) as TechnicalMovingAveragePeriod)}>
          {[5, 10, 20].map((period) => <option key={period} value={period}>MA{period}</option>)}
        </Select>
        <span>×</span>
        <Select value={slow} onChange={(event) => setSlow(Number(event.target.value) as TechnicalMovingAveragePeriod)}>
          {[10, 20, 60].filter((period) => period > fast).map((period) => <option key={period} value={period}>MA{period}</option>)}
        </Select>
        <Select value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}>
          <option value="both">{labels.both}</option><option value="golden">{labels.golden}</option><option value="death">{labels.death}</option>
        </Select>
        <button type="button" disabled={!analysis || fast >= slow} onClick={() => onCreate({ kind: "ma_cross", fastPeriod: fast, slowPeriod: slow, direction })}>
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
                <small>{technicalConditionDescription(revision.condition, language)}</small>
                <span>{!subscription.enabled ? labels.paused : supported ? statusLabel(subscription, labels) : labels.unsupported}</span>
                {subscription.lastEvaluationErrorMessage ? <small className="technical-subscription-error">{subscription.lastEvaluationErrorMessage}</small> : null}
                {subscription.nextEvaluationAt ? <small>{labels.nextRetry} {new Date(subscription.nextEvaluationAt).toLocaleString(language)}</small> : null}
                {subscription.recoveryGapFrom ? <small>{labels.recoveryGap}: {subscription.recoveryGapFrom} → {subscription.recoveryGapTo ?? "--"}{subscription.recoveryGapProviderId ? ` · ${subscription.recoveryGapProviderId}` : ""}{subscription.recoveryGapReason ? ` · ${subscription.recoveryGapReason}` : ""}</small> : null}
                <small>r{revision.revisionNumber} · {revision.technicalRulesVersion} · {revision.alertEvaluatorContractVersion}</small>
              </div>
              <div className="technical-subscription-buttons">
                <button type="button" onClick={() => onToggle(subscription)}>{subscription.enabled ? labels.pause : labels.enable}</button>
                <button type="button" disabled={!analysis} onClick={() => onUpdate(subscription)}>{labels.update}</button>
                <button type="button" onClick={() => void toggleHistory(subscription)}>{labels.history}</button>
                {(subscription.evaluationStatus !== "ready" || subscription.recoveryGapFrom) ? <button type="button" onClick={() => onRetry(subscription)}>{labels.retry}</button> : null}
                <button className="danger-link" type="button" onClick={() => onDelete(subscription)}>{labels.remove}</button>
              </div>
              {history[subscription.id] !== undefined ? <div className="technical-revision-history">
                {history[subscription.id] === null ? <small>{labels.loading}</small> : history[subscription.id]!.map((item) => {
                  const restorable = Boolean(TechnicalRuleSetRegistry.resolve(item.technicalRulesVersion)) && Boolean(AlertEvaluatorRegistry.resolve(item.alertEvaluatorContractVersion));
                  const current = item.id === subscription.currentRevisionId;
                  return <div key={item.id}><span>r{item.revisionNumber} · {item.interval} · {technicalConditionName(item.condition.kind, language)}{current ? ` · ${labels.current}` : ""}</span><small>{revisionDifference(subscription.currentRevision, item, language)}</small>{!current ? <button disabled={!restorable} type="button" onClick={() => onRestore(subscription, item)}>{labels.restore}</button> : null}</div>;
                })}
              </div> : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

const zhLabels = { title: "技术条件提醒", description: "条件、区域和规则版本会随订阅锁定。", both: "双向", golden: "金叉", death: "死叉", maCross: "均线交叉", empty: "当前周期尚未订阅技术条件。", armed: "已布防", matched: "已触发，等待重新布防", unsupported: "当前版本无法评估", calendar: "交易日历未覆盖", providerError: "数据获取失败", paused: "已暂停评估", recoveryGap: "部分历史未检查", nextRetry: "下次重试", retry: "重新补检", history: "历史", loading: "加载中…", current: "当前", restore: "从此版本新建", pause: "暂停", enable: "启用", update: "更新到当前结构", remove: "删除" };
const enLabels = { title: "Technical alerts", description: "Conditions, levels and rule versions are locked by revision.", both: "Both", golden: "Golden", death: "Death", maCross: "MA cross", empty: "No technical alert is subscribed for this interval.", armed: "Armed", matched: "Matched; waiting to re-arm", unsupported: "Evaluator version unavailable", calendar: "Trading calendar unavailable", providerError: "Data provider failed", paused: "Evaluation paused", recoveryGap: "Some history was not checked", nextRetry: "Next retry", retry: "Retry catch-up", history: "History", loading: "Loading…", current: "Current", restore: "Create from this", pause: "Pause", enable: "Enable", update: "Update to current structure", remove: "Delete" };

function statusLabel(subscription: TechnicalAlertSubscription, labels: typeof zhLabels): string {
  if (subscription.evaluationStatus === "calendar_unavailable") return labels.calendar;
  if (subscription.evaluationStatus === "provider_error") return labels.providerError;
  if (subscription.evaluationStatus === "paused") return labels.paused;
  return subscription.matchState === "armed" ? labels.armed : labels.matched;
}

function revisionDifference(current: TechnicalAlertSubscriptionRevision, other: TechnicalAlertSubscriptionRevision, language: SupportedLanguage): string {
  const fields = [current.interval !== other.interval ? "interval" : null, current.technicalRulesVersion !== other.technicalRulesVersion ? "rules" : null, current.alertEvaluatorContractVersion !== other.alertEvaluatorContractVersion ? "evaluator" : null, JSON.stringify(current.condition) !== JSON.stringify(other.condition) ? "condition" : null].filter(Boolean);
  if (fields.length === 0) return language === "zh-CN" ? "与当前结构相同" : "Same structure as current";
  return language === "zh-CN" ? `差异：${fields.join("、")}` : `Diff: ${fields.join(", ")}`;
}
