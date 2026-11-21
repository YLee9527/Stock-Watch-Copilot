import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { weixinNotifications, type WeixinNotificationSettings as Settings, type NotificationContext } from "../services/notifications/WeixinNotifications";
import { useI18n } from "../services/i18n/useI18n";
export function WeixinNotificationForm({ value: c, language, lanes, stocks, busy, onChange }: { value: Settings; language: "zh-CN" | "en-US"; lanes: Array<{ id: string; name: string }>; stocks: Array<{ id: string; name: string }>; busy: boolean; onChange: (next: Settings) => void }) {
  const l = (cn: string, en: string) => language === "zh-CN" ? cn : en;
  const toggle = (key: keyof Settings, cn: string, en: string) => <label className="research-plugin-check" key={key}><input type="checkbox" disabled={busy} checked={Boolean(c[key])} onChange={e => onChange({ ...c, [key]: e.target.checked })} />{l(cn, en)}</label>;
  return <fieldset disabled={busy} className="research-plugin-card weixin-notification-settings"><legend>{l("微信通知", "WeChat notifications")}</legend>
    <p>{l("在“插件”中连接微信。本页配置事件提醒和新任务默认值；具体技术条件在股票详情中订阅，定时发送内容在任务管理中自由配置。系统通知与微信通知互不控制。", "Connect WeChat in Plugins. Configure event alerts and new-task defaults here. Subscribe technical conditions in stock details; describe scheduled content in Task manager. System and WeChat channels are independent.")}</p>
    {toggle("enabled", "启用微信事件提醒", "Enable WeChat event alerts")}
    <details open><summary>{l("价格提醒与个人资料授权", "Price alerts and personal-data permission")}</summary>
      {toggle("allowPlanPrices", "允许将股票名称、计划买卖价及价差发送到绑定微信", "Allow stock identity, planned prices and distances to be sent to paired WeChat")}
      {toggle("nearBuy", "接近计划买入价", "Near planned buy price")}{toggle("nearSell", "接近计划卖出价", "Near planned sell price")}
      {toggle("buyReached", "达到／穿过计划买入价", "At or below planned buy price")}{toggle("sellReached", "达到／穿过计划卖出价", "At or above planned sell price")}
      <label>{l("接近阈值（%）", "Proximity (%)")}<input type="number" min={0.1} max={20} step={0.1} value={Number((c.threshold * 100).toFixed(3))} onChange={e => onChange({ ...c, threshold: Number(e.target.value) / 100 })} /></label>
      <p>{l("持续接近只提醒一次；离开到阈值的1.25倍之外后重新布防，再次提醒还需满足冷却。只使用正常且足够新鲜的A股行情，过期提醒不补发。不发送持仓、成本和交易记录。", "One alert per approach; re-arm after leaving 1.25× the proximity band and observe cooldown. Only fresh, healthy A-share quotes trigger alerts. Expired alerts are not replayed. Holdings, cost and trades are excluded.")}</p>
    </details>
    {toggle("technical", "已订阅技术条件触发时发送微信（条件仍在股票详情配置）", "Send subscribed technical-condition events (configure conditions in stock details)")}
    <label>{l("提醒股票范围", "Event stock scope")}<select value={c.scope} onChange={e => onChange({ ...c, scope: e.target.value as Settings["scope"], laneId: c.laneId ?? lanes[0]?.id ?? null })}><option value="all">{l("全部关注", "All watched stocks")}</option><option value="stocks">{l("指定股票", "Selected stocks")}</option><option value="lane">{l("指定栏目", "One lane")}</option></select></label>
    {c.scope === "stocks" && <label>{l("选择股票（可多选）", "Choose stocks (multiple)")}<select multiple value={c.stockIds} onChange={e => onChange({ ...c, stockIds: [...e.target.selectedOptions].map(o => o.value) })}>{stocks.map(stock => <option key={stock.id} value={stock.id}>{stock.name}</option>)}</select></label>}
    {c.scope === "lane" && <label>{l("栏目", "Lane")}<select value={c.laneId ?? ""} onChange={e => onChange({ ...c, laneId: e.target.value })}><option value="" disabled>{l("选择栏目", "Choose lane")}</option>{lanes.map(lane => <option key={lane.id} value={lane.id}>{lane.name}</option>)}</select></label>}
    <label>{l("冷却时间（分钟）", "Cooldown (minutes)")}<input type="number" min={1} max={1440} value={c.cooldownMinutes} onChange={e => onChange({ ...c, cooldownMinutes: Number(e.target.value) })} /></label>
    <details><summary>{l("消息内容", "Message details")}</summary>{toggle("includeChange", "涨跌幅（价格提醒）", "Price change percentage (price alerts)")}{toggle("includeDistance", "距离目标的金额和百分比", "Amount and percentage from target")}{toggle("includeTime", "行情／触发时间", "Quote / event time")}{toggle("includeSource", "数据来源与状态", "Source and data status")}</details>
    <details><summary>{l("发送时段与数量限制（仅事件提醒）", "Event delivery window and limits")}</summary>
      <label>{l("开始时间（北京时间）", "Start (Asia/Shanghai)")}<input type="time" value={c.startTime} onChange={e => onChange({ ...c, startTime: e.target.value })} /></label>
      <label>{l("结束时间（支持跨午夜）", "End (may cross midnight)")}<input type="time" value={c.endTime} onChange={e => onChange({ ...c, endTime: e.target.value })} /></label>
      <label>{l("每日最多事件提醒条数", "Maximum event alerts per day")}<input type="number" min={1} max={200} value={c.dailyLimit} onChange={e => onChange({ ...c, dailyLimit: Number(e.target.value) })} /></label>
      <label>{l("行情与提醒有效期（秒）", "Quote and alert lifetime (seconds)")}<input type="number" min={30} max={600} value={c.eventTtlSeconds} onChange={e => onChange({ ...c, eventTtlSeconds: Number(e.target.value) })} /></label>
      <p>{l("任务管理中明确安排的结果发送独立执行，不受本组时段或条数限制。", "Task-owned result delivery follows its schedule independently of these event limits.")}</p>
    </details>
    <details open><summary>{l("新任务的默认微信发送偏好", "Default WeChat delivery for new tasks")}</summary>
      {toggle("defaultTaskSuccess", "新任务默认完成后发送结果", "Send completed results by default")}{toggle("defaultTaskFailure", "新任务默认失败时通知", "Notify on failure by default")}
      <label>{l("默认内容", "Default content")}<select value={c.defaultTaskContent} onChange={e => onChange({ ...c, defaultTaskContent: e.target.value as Settings["defaultTaskContent"] })}><option value="summary">{l("摘要", "Summary")}</option><option value="full">{l("完整结果（分条发送）", "Full result (split messages)")}</option></select></label>
      <p>{l("研究报告选择摘要时，优先使用内置模型提取原文要点，模型不可用时截取前 1,400 字。", "Research summaries use the local model to select key excerpts when available. Otherwise, the first 1,400 characters are sent.")}</p>
      <p>{l("仅作为新任务的初始值；已有任务的配置不会随默认值改变。请在任务管理中逐个调整。", "Initial values for new tasks only. Existing tasks keep their own delivery settings; edit them in Task manager.")}</p>
    </details>
  </fieldset>;
}
export function WeixinNotificationSettings() {
  const { language } = useI18n();
  const [context, setContext] = useState<NotificationContext | null>(null), [value, setValue] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const load = async () => { const next = await weixinNotifications.load(); setContext(next); setValue(next.settings); };
  useEffect(() => { if (isTauri()) void load().catch(e => setError(String(e))); }, []);
  async function save() {
    if (!context || !value) return;
    setBusy(true); setError(""); setNotice("");
    try { await weixinNotifications.save(value, context.revision); await load(); setNotice(language === "zh-CN" ? "微信通知配置已保存。" : "WeChat notification settings saved."); }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  return <section>{value && context ? <><WeixinNotificationForm value={value} language={language} lanes={context.lanes ?? []} stocks={context.stocks ?? []} busy={busy} onChange={setValue} /><div className="settings-actions-row"><button type="button" className="settings-btn" disabled={busy} onClick={() => void save()}>{language === "zh-CN" ? "保存微信通知配置" : "Save WeChat settings"}</button><button type="button" className="settings-btn" disabled={busy} onClick={() => void load().catch(e => setError(String(e)))}>{language === "zh-CN" ? "重新读取" : "Reload"}</button></div></> : <p>{language === "zh-CN" ? "请在桌面应用中配置微信通知。" : "Configure WeChat notifications in the desktop app."}</p>}{notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}</section>;
}
