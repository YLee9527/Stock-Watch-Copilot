import { useEffect, useId, useRef, useState } from "react";
import type { ChartInterval, ChartLoadResult, KLineSeries, StockCard, TechnicalAlertCondition, TechnicalAlertSubscription, TechnicalAlertSubscriptionRevision } from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { TechnicalAnalysisEngine } from "../services/technical/TechnicalAnalysisEngine";
import { technicalIntervalName } from "../services/technical/TechnicalAlertPresenter";
import { validPlanQuantity, compareQuantities } from "../services/plans/planQuantity";
import { PriceDialog } from "./Popover";
import { TechnicalAlertPanel } from "./TechnicalAlertPanel";
import { Select } from "./Select";
import "./alertSettings.css";
export type AlertPriceField = "plannedBuyPrice" | "plannedSellPrice";
export type TechnicalAlertSave = { card: StockCard; series: KLineSeries; existing: TechnicalAlertSubscription | null; condition: TechnicalAlertCondition; locked?: Pick<TechnicalAlertSubscriptionRevision, "interval" | "technicalRulesVersion" | "alertEvaluatorContractVersion"> };
const engine = new TechnicalAnalysisEngine();
export function AlertSettingsDialog({ card, language, initialField = "plannedBuyPrice", proposedPrice, initialInterval = "5m", subscriptions, loadChart, loadPosition, onSavePrice, onSaveTechnical, onToggleTechnical, onDeleteTechnical, onRetryTechnical, onClose }: {
  card: StockCard; language: SupportedLanguage; initialField?: AlertPriceField; proposedPrice?: number; initialInterval?: ChartInterval;
  subscriptions: TechnicalAlertSubscription[];
  loadChart: (interval: ChartInterval) => Promise<ChartLoadResult>;
  loadPosition: () => Promise<string>;
  onSavePrice: (field: AlertPriceField, price: number | null, quantity: string | null) => Promise<boolean>;
  onSaveTechnical: (input: TechnicalAlertSave) => Promise<void>;
  onToggleTechnical: (subscription: TechnicalAlertSubscription) => Promise<void>;
  onDeleteTechnical: (subscription: TechnicalAlertSubscription) => Promise<void>;
  onRetryTechnical: (subscription: TechnicalAlertSubscription) => Promise<void>;
  onClose: () => void;
}) {
  const zh = language === "zh-CN", l = (cn: string, en: string) => zh ? cn : en;
  const [tab, setTab] = useState<"price" | "technical">("price");
  const [field, setField] = useState(initialField);
  const [value, setValue] = useState(String(proposedPrice ?? card[initialField] ?? ""));
  const [quantity, setQuantity] = useState((initialField === "plannedSellPrice" ? card.plannedSellQuantity : card.plannedBuyQuantity) ?? "");
  const [holding, setHolding] = useState<string>();
  const [positionLoading, setPositionLoading] = useState(false);
  const [interval, setInterval] = useState(initialInterval);
  const [chart, setChart] = useState<ChartLoadResult | null>(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const pending = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const selling = field === "plannedSellPrice";
  const tabId = useId();
  const activeTab = tab === "technical" ? "technical" : selling ? "sell" : "buy";
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(".app-select-menu")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!pending.current) onClose();
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  }, [onClose]);
  useEffect(() => {
    if (!selling || tab !== "price") return;
    let active = true;
    setHolding(undefined); setPositionLoading(true); setError("");
    void loadPosition().then(current => {
      if (!active) return;
      setHolding(current);
      const saved = card.plannedSellQuantity;
      setQuantity(saved && validPlanQuantity(saved) && compareQuantities(saved, current) <= 0 ? saved : current);
    }).catch(() => { if (active) setError(l("持仓读取失败，请重试。", "Could not load position. Try again.")); })
      .finally(() => { if (active) setPositionLoading(false); });
    return () => { active = false; };
  }, [selling, tab, reload]);
  useEffect(() => {
    if (tab !== "technical") return;
    let active = true;
    setChartLoading(true); setChart(null); setChartError("");
    void loadChart(interval).then(result => {
      if (!active) return;
      setChart(result);
      if (result.series?.kind !== "kline" || !result.series.points.length || result.error) setChartError(l("当前周期行情不可用，请刷新后设置技术提醒。", "Chart data is unavailable. Refresh before creating technical alerts."));
    }).catch(() => { if (active) setChartError(l("行情读取失败，请重试。", "Could not load chart data. Try again.")); })
      .finally(() => { if (active) setChartLoading(false); });
    return () => { active = false; };
  }, [tab, interval, reload]);
  const series = chart?.series?.kind === "kline" ? chart.series : null;
  const analysis = series && !chartError && !chartLoading ? engine.analyze(series) : null;
  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (exc) { setError(exc instanceof Error ? exc.message : String(exc)); }
    finally { pending.current = false; setBusy(false); }
  }
  function changeField(next: AlertPriceField) {
    setField(next); setError(""); setNotice("");
    setValue(String(card[next] ?? ""));
    setQuantity((next === "plannedSellPrice" ? card.plannedSellQuantity : card.plannedBuyQuantity) ?? "");
  }
  async function savePrice(clear = false) {
    if (!clear && (positionLoading || !Number.isFinite(Number(value)) || Number(value) <= 0 || !validPlanQuantity(quantity.trim()))) throw new Error(l("请输入有效的正数价格和股数。", "Enter a positive price and share quantity."));
    if (!clear && selling && (!holding || compareQuantities(quantity.trim(), holding) > 0)) throw new Error(l("卖出股数不能超过当前持仓。", "Sell quantity cannot exceed your position."));
    if (!await onSavePrice(field, clear ? null : Number(value), clear ? null : quantity.trim())) throw new Error(l("提醒保存失败，请检查提示后重试。", "Could not save the alert. Review the error and retry."));
    if (clear) { setValue(""); setQuantity(""); }
    setNotice(clear ? l("提醒已移除。", "Alert removed.") : l("提醒已保存。", "Alert saved."));
  }
  async function saveTechnical(condition: TechnicalAlertCondition, existing: TechnicalAlertSubscription | null = null, locked?: TechnicalAlertSave["locked"]) {
    let input = series;
    if (locked && locked.interval !== interval) {
      const result = await loadChart(locked.interval);
      if (result.error) throw new Error(l("行情读取失败，请刷新后重试。", "Could not load chart data. Refresh and retry."));
      input = result.series?.kind === "kline" ? result.series : null;
    }
    if (!input || chartError) throw new Error(l("请先加载有效行情。", "Load valid chart data first."));
    await onSaveTechnical({ card, series: input, existing, condition, locked });
    setNotice(l("技术提醒已保存。", "Technical alert saved."));
  }
  function updateTechnical(subscription: TechnicalAlertSubscription) {
    let condition = subscription.currentRevision.condition;
    if (condition.kind === "resistance_breakout") {
      const zone = analysis?.resistances[0]; if (!zone) throw new Error(l("当前没有可用压力区域。", "No current resistance zone."));
      condition = { ...condition, zone };
    } else if (condition.kind === "support_hold" || condition.kind === "support_breakdown") {
      const zone = analysis?.supports[0]; if (!zone) throw new Error(l("当前没有可用支撑区域。", "No current support zone."));
      condition = { ...condition, zone };
    }
    return saveTechnical(condition, subscription);
  }
  function close() { if (!pending.current) onClose(); }
  const tabs = [{ id: "buy", label: l("买入提醒", "Buy alert"), configured: card.plannedBuyPrice !== null }, { id: "sell", label: l("卖出提醒", "Sell alert"), configured: card.plannedSellPrice !== null }, { id: "technical", label: l("技术提醒", "Technical alerts"), configured: subscriptions.length > 0 }];
  function selectTab(id: string) {
    setError(""); setNotice("");
    if (id === "technical") setTab("technical");
    else { changeField(id === "sell" ? "plannedSellPrice" : "plannedBuyPrice"); setTab("price"); }
  }
  return <div className="dialog-backdrop alert-settings-backdrop" onClick={close}>
    <div ref={dialog} className="dialog alert-settings-dialog" role="dialog" aria-modal="true" aria-label={l("设置提醒", "Set alerts")} aria-busy={busy} onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === "Escape") { event.stopPropagation(); close(); }
      if (event.key !== "Tab") return;
      const items = [...(dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary") ?? [])].filter(el => !el.closest("fieldset:disabled") && el.offsetParent !== null);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <header><div><h2>{l("设置提醒", "Set alerts")}</h2><p>{card.name} · {card.market} {card.symbol}</p></div><button type="button" className="ghost-btn" aria-label={l("关闭提醒设置", "Close alert settings")} disabled={busy} onClick={close}>×</button></header>
      <div className="alert-settings-tabs" role="tablist" aria-label={l("提醒类型", "Alert type")} onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || busy) return;
        event.preventDefault();
        const index = tabs.findIndex(item => item.id === activeTab);
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        selectTab(tabs[next].id);
        dialog.current?.querySelector<HTMLButtonElement>(`#${CSS.escape(`${tabId}-${tabs[next].id}`)}`)?.focus();
      }}>{tabs.map(({ id, label, configured }) => <button key={id} id={`${tabId}-${id}`} role="tab" type="button" aria-selected={activeTab === id} aria-controls={`${tabId}-panel`} tabIndex={activeTab === id ? 0 : -1} disabled={busy} onClick={() => selectTab(id)}>{label}{configured && <span className="alert-tab-dot" aria-hidden="true" />}</button>)}</div>
      <div className="alert-settings-body" role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${activeTab}`} tabIndex={0}>
      {error && <p className="plan-error" role="alert">{error}</p>}{notice && <p className="alert-settings-notice" role="status">{notice}</p>}
      {tab === "price" ? <>
        <PriceDialog embedded open title={selling ? l("卖出提醒", "Sell alert") : l("买入提醒", "Buy alert")} card={card} value={value} onValueChange={setValue} quantity={quantity} onQuantityChange={setQuantity} selling={selling} holding={holding} busy={busy} positionLoading={positionLoading} error="" canClear={card[field] !== null} onClear={() => void run(() => savePrice(true))} onCancel={close} onSubmit={() => void run(() => savePrice())} />
        {selling && !positionLoading && !holding && <button type="button" className="ghost-btn" onClick={() => setReload(n => n + 1)}>{l("重新读取持仓", "Reload position")}</button>}
      </> : <>
        <div className="alert-settings-technical-toolbar"><div><h3>{l("跟踪技术信号", "Track technical signals")}</h3><p>{l("选择观察周期，添加你关心的触发条件。", "Choose an interval and the signals you want to follow.")}</p></div><label className="alert-settings-interval">{l("技术周期", "Technical interval")}<Select value={interval} disabled={busy} onChange={event => setInterval(event.target.value as ChartInterval)}>{(["5m", "15m", "30m", "60m", "1d"] as ChartInterval[]).map(value => <option key={value} value={value}>{technicalIntervalName(value, language)}</option>)}</Select></label></div>
        {chartLoading && <p role="status">{l("正在读取行情…", "Loading chart data…")}</p>}
        {chartError && <p className="plan-error" role="alert">{chartError} <button type="button" disabled={busy} onClick={() => setReload(n => n + 1)}>{l("重试", "Retry")}</button></p>}
        <fieldset className="alert-settings-conditions" disabled={busy}><TechnicalAlertPanel key={interval} interval={interval} analysis={analysis} subscriptions={subscriptions.filter(item => item.currentRevision.interval === interval)} language={language}
          onCreate={condition => void run(() => saveTechnical(condition))}
          onUpdate={subscription => void run(() => updateTechnical(subscription))}
          onToggle={subscription => void run(() => onToggleTechnical(subscription))}
          onDelete={subscription => void run(() => onDeleteTechnical(subscription))}
          onRetry={subscription => void run(() => onRetryTechnical(subscription))}
          onRestore={(subscription, revision) => void run(() => saveTechnical(revision.condition, subscription, revision))} /></fieldset>
      </>}
      </div>
      <footer className="alert-settings-note"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 3 5v5c0 4 7 8 7 8s7-4 7-8V5Z"/><path d="m7 10 2 2 4-4"/></svg>{l("仅用于观察提醒，不执行交易 · 技术条件由本地规则计算", "Monitoring only; no trades · Technical rules run locally")}</footer>
    </div>
  </div>;
}
