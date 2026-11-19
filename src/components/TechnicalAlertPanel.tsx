import { TechnicalConditionHelp } from "./TechnicalConditionHelp";
import { Select } from "./Select";
import { useEffect, useId, useRef, useState } from "react";
import type {
  ChartInterval,
  TechnicalAlertCondition,
  TechnicalAlertSubscription,
  TechnicalAlertSubscriptionRevision,
  TechnicalAnalysisResult,
  TechnicalMovingAveragePeriod
} from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { technicalConditionDescription, technicalConditionName, technicalIntervalName } from "../services/technical/TechnicalAlertPresenter";
import { AlertEvaluatorRegistry } from "../services/technical/TechnicalAlertEvaluator";
import { TechnicalRuleSetRegistry } from "../services/technical/TechnicalAnalysisConfig";
import { StorageService } from "../services/storage/StorageService";

const storage = new StorageService();

export function TechnicalAlertPanel({
  analysis,
  interval,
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
  interval: ChartInterval;
  subscriptions: TechnicalAlertSubscription[];
  language: SupportedLanguage;
  onCreate: (condition: TechnicalAlertCondition) => void;
  onToggle: (subscription: TechnicalAlertSubscription) => void;
  onUpdate: (subscription: TechnicalAlertSubscription) => void;
  onRetry: (subscription: TechnicalAlertSubscription) => void;
  onRestore: (subscription: TechnicalAlertSubscription, revision: TechnicalAlertSubscriptionRevision) => void;
  onDelete: (subscription: TechnicalAlertSubscription) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [conditionKind, setConditionKind] = useState<TechnicalAlertCondition["kind"]>("volume_expansion");
  const editorId = useId();
  const lastCount = useRef(subscriptions.length);
  useEffect(() => {
    if (subscriptions.length > lastCount.current) setAdding(false);
    lastCount.current = subscriptions.length;
  }, [subscriptions.length]);
  const [fast, setFast] = useState<TechnicalMovingAveragePeriod>(5);
  const [slow, setSlow] = useState<TechnicalMovingAveragePeriod>(20);
  const [direction, setDirection] = useState<"golden" | "death" | "both">("both");
  const [macdDirection, setMacdDirection] = useState<"golden" | "death" | "both">("both");
  const [history, setHistory] = useState<Record<string, TechnicalAlertSubscriptionRevision[] | null>>({});
  const support = analysis?.supports[0];
  const resistance = analysis?.resistances[0];
  const labels = language === "zh-CN" ? zhLabels : enLabels;
  const zh = language === "zh-CN";
  const l = (cn: string, en: string) => zh ? cn : en;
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
    { key: "macd_cross", condition: { kind: "macd_cross", direction: macdDirection } }
  ];
  const selectedCondition = conditionKind === "ma_cross"
    ? { kind: "ma_cross" as const, fastPeriod: fast, slowPeriod: slow, direction }
    : candidates.find(candidate => candidate.condition.kind === conditionKind)!.condition;
  const unavailable = candidates.find(candidate => candidate.condition.kind === conditionKind)?.disabled;
  return (
    <section className="technical-alert-panel">
      <div className="technical-list-toolbar"><div className="technical-saved-heading"><h4>{l("已设置提醒", "Saved alerts")}<span>{subscriptions.length}</span></h4><p>{l("当前周期的提醒条件", "Conditions for this interval")}</p></div>
        <button className="technical-add-condition" type="button" aria-expanded={adding} aria-controls={editorId} onClick={() => setAdding(!adding)}>{adding ? l("收起设置", "Close editor") : l("＋ 添加条件", "+ Add condition")}</button>
      </div>
      {adding && <div id={editorId} className="technical-condition-editor">
        <div className="technical-editor-heading"><span className="technical-condition-icon"><ConditionIcon kind={conditionKind} /></span><label>{l("提醒条件", "Alert condition")}<Select aria-label={l("提醒条件", "Alert condition")} value={conditionKind} onChange={event => setConditionKind(event.target.value as typeof conditionKind)}>{([...candidates.map(candidate => candidate.condition.kind), "ma_cross"] as TechnicalAlertCondition["kind"][]).map(kind => <option key={kind} value={kind}>{technicalConditionName(kind, language)}</option>)}</Select></label></div>
        <p className="technical-editor-description">{unavailable ? l("当前暂无可用的支撑 / 压力区域，请选择其他条件。", "No support / resistance zone available. Choose another condition.") : technicalConditionDescription(selectedCondition, language)}</p>
        {conditionKind === "macd_cross" && <label className="technical-macd-direction">{l("交叉方向", "Direction")}<Select aria-label={l("MACD 交叉方向", "MACD direction")} value={macdDirection} disabled={!analysis} onChange={event => setMacdDirection(event.target.value as typeof macdDirection)}><option value="both">{labels.both}</option><option value="golden">{labels.golden}</option><option value="death">{labels.death}</option></Select></label>}
        {conditionKind === "ma_cross" && <div className="ma-alert-builder">
          <label>{l("短期均线", "Fast average")}<Select aria-label={l("短期均线", "Fast average")} value={fast} onChange={event => { const next = Number(event.target.value) as TechnicalMovingAveragePeriod; setFast(next); if (slow <= next) setSlow(next === 20 ? 60 : 20); }}>{[5, 10, 20].map(period => <option key={period} value={period}>MA{period}</option>)}</Select></label>
          <span className="technical-ma-cross" aria-hidden="true">×</span>
          <label>{l("长期均线", "Slow average")}<Select aria-label={l("长期均线", "Slow average")} value={slow} onChange={event => setSlow(Number(event.target.value) as TechnicalMovingAveragePeriod)}>{[10, 20, 60].filter(period => period > fast).map(period => <option key={period} value={period}>MA{period}</option>)}</Select></label>
          <label>{l("交叉方向", "Direction")}<Select aria-label={l("均线交叉方向", "MA direction")} value={direction} onChange={event => setDirection(event.target.value as typeof direction)}><option value="both">{labels.both}</option><option value="golden">{labels.golden}</option><option value="death">{labels.death}</option></Select></label>
        </div>}
        <TechnicalConditionHelp condition={selectedCondition} interval={interval} language={language} />
        <div className="technical-editor-actions"><button type="button" className="ghost-btn" onClick={() => setAdding(false)}>{l("取消", "Cancel")}</button><button className="solid-btn" type="button" aria-label={`+ ${technicalConditionName(conditionKind, language)}`} disabled={!analysis || unavailable || (conditionKind === "ma_cross" && fast >= slow)} onClick={() => onCreate(selectedCondition)}>{l("添加提醒", "Add alert")}</button></div>
      </div>}
      <div className="technical-subscription-list">
        {subscriptions.length === 0 ? adding ? null : <div className="technical-alert-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg><div><strong>{l("还没有技术提醒", "No technical alerts yet")}</strong><p>{labels.empty} {l("点击“添加条件”开始设置。", "Click Add condition to get started.")}</p></div></div> : subscriptions.map((subscription) => {
          const revision = subscription.currentRevision;
          const supported = Boolean(TechnicalRuleSetRegistry.resolve(revision.technicalRulesVersion))
            && Boolean(AlertEvaluatorRegistry.resolve(revision.alertEvaluatorContractVersion));
          return (
            <article key={subscription.id} className="technical-subscription-row">
              <div>
                <b>{technicalConditionName(revision.condition.kind, language)} · {technicalIntervalName(revision.interval, language)}</b>
                <small>{technicalConditionDescription(revision.condition, language)}</small>
                <span className={`technical-alert-state ${subscription.enabled ? "enabled" : "paused"}`}>{!subscription.enabled ? labels.paused : supported ? statusLabel(subscription, labels) : labels.unsupported}</span>
                {subscription.lastEvaluationErrorMessage ? <small className="technical-subscription-error">{subscription.lastEvaluationErrorMessage}</small> : null}
                {subscription.nextEvaluationAt ? <small>{labels.nextRetry} {new Date(subscription.nextEvaluationAt).toLocaleString(language)}</small> : null}
                {subscription.recoveryGapFrom ? <small>{labels.recoveryGap}: {subscription.recoveryGapFrom} → {subscription.recoveryGapTo ?? "--"}{subscription.recoveryGapProviderId ? ` · ${subscription.recoveryGapProviderId}` : ""}{subscription.recoveryGapReason ? ` · ${subscription.recoveryGapReason}` : ""}</small> : null}
                <details className="technical-alert-version"><summary>{l("规则版本", "Rule version")}</summary><small>r{revision.revisionNumber} · {revision.technicalRulesVersion} · {revision.alertEvaluatorContractVersion}</small></details>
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

function ConditionIcon({ kind }: { kind: TechnicalAlertCondition["kind"] }) {
  const paths: Record<TechnicalAlertCondition["kind"], string> = {
    resistance_breakout: "M3 15h14M4 12l4-4 4 2 5-7m-4 0h4v4",
    support_hold: "M3 15h14M4 5l4 7 4-2 5 2",
    support_breakdown: "M3 5h14M4 8l4 4 4-2 5 7m-4 0h4v-4",
    volume_expansion: "M4 16v-4m4 4V8m4 8V5m4 11V2",
    macd_cross: "M3 14c4-1 6-10 14-8M3 5c5 0 8 10 14 10",
    ma_cross: "M3 14 17 5M3 6l5 2 4 4 5 2",
  };
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d={paths[kind]} /></svg>;
}
