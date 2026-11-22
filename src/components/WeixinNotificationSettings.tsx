import { useEffect, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { weixin, type WeixinStatus } from "../services/analysis/WeixinService";
import { weixinNotifications, type WeixinNotificationSettings as Settings, type NotificationContext } from "../services/notifications/WeixinNotifications";
import { useI18n } from "../services/i18n/useI18n";
import { NotificationIcon } from "./NotificationChannels";

type BooleanSetting = { [Key in keyof Settings]: Settings[Key] extends boolean ? Key : never }[keyof Settings];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="notification-field"><span>{label}</span>{children}</label>;
}

export function WeixinNotificationForm({ value, language, lanes, stocks, busy, onChange }: {
  value: Settings;
  language: "zh-CN" | "en-US";
  lanes: NonNullable<NotificationContext["lanes"]>;
  stocks: NonNullable<NotificationContext["stocks"]>;
  busy: boolean;
  onChange: (next: Settings) => void;
}) {
  const l = (cn: string, en: string) => language === "zh-CN" ? cn : en;
  const update = <Key extends keyof Settings>(key: Key, next: Settings[Key]) => onChange({ ...value, [key]: next });
  const check = (key: BooleanSetting, title: string) => (
    <label className="notification-check">
      <input type="checkbox" checked={value[key]} onChange={e => update(key, e.target.checked)} />
      {title}
    </label>
  );
  const toggle = (key: BooleanSetting, title: string, description: string) => (
    <label className="settings-row">
      <span><b>{title}</b><span className="notification-hint">{description}</span></span>
      <input className="settings-switch" type="checkbox" role="switch" checked={value[key]} onChange={e => update(key, e.target.checked)} />
    </label>
  );

  return (
    <fieldset disabled={busy} className="notification-stack notification-form" aria-label={l("微信通知配置", "WeChat settings")}>
      <section className="notification-card">
        <header className="notification-card-heading"><h2>{l("事件提醒", "Event alerts")}</h2></header>
        <div className="notification-card-body">
          {toggle("enabled", l("启用微信事件提醒", "Enable WeChat event alerts"),
            l("仅控制价格和技术提醒。定时任务按各自的发送设置执行。", "Controls price and technical alerts. Scheduled tasks follow their own delivery settings."))}
          {toggle("technical", l("技术条件提醒", "Technical alerts"),
            l("具体技术条件在股票详情中订阅。", "Subscribe to specific conditions in stock details."))}
        </div>
        <details className="notification-disclosure notification-divided">
          <summary>{l("价格提醒与发送授权", "Price alerts and permission")}</summary>
          <div className="notification-details-body">
            <div className="notification-consent">
              {check("allowPlanPrices", l("允许向绑定微信发送股票名称、计划买卖价及价差", "Allow stock names, planned prices and price differences to be sent to linked WeChat"))}
              <p>{l("不发送持仓、成本和交易记录。", "Holdings, cost and trades are excluded.")}</p>
            </div>
            <div className="notification-fields">
              {check("nearBuy", l("接近计划买入价", "Near planned buy price"))}
              {check("nearSell", l("接近计划卖出价", "Near planned sell price"))}
              {check("buyReached", l("达到或低于计划买入价", "At or below planned buy price"))}
              {check("sellReached", l("达到或高于计划卖出价", "At or above planned sell price"))}
              <Field label={l("接近阈值（%）", "Proximity (%)")}>
                <input type="number" min={0.1} max={20} step={0.1} value={Number((value.threshold * 100).toFixed(3))} onChange={e => update("threshold", Number(e.target.value) / 100)} />
              </Field>
            </div>
            <p>{l("使用正常、未过期的 A 股行情。持续接近只提醒一次，离开阈值的 1.25 倍后重新布防，再次提醒仍需满足冷却。过期提醒不补发。", "Uses fresh, valid A-share quotes. One alert per approach. Alerts re-arm outside 1.25× the threshold and still observe cooldown. Expired alerts are skipped.")}</p>
          </div>
        </details>
        <details className="notification-disclosure notification-divided">
          <summary>{l("提醒范围与频率", "Alert scope and frequency")}</summary>
          <div className="notification-details-body">
            <div className="notification-fields">
              <Field label={l("提醒股票范围", "Event stock scope")}>
                <select value={value.scope} onChange={e => onChange({ ...value, scope: e.target.value as Settings["scope"], laneId: value.laneId ?? lanes[0]?.id ?? null })}>
                  <option value="all">{l("全部关注", "All watched stocks")}</option>
                  <option value="stocks">{l("指定股票", "Selected stocks")}</option>
                  <option value="lane">{l("指定栏目", "One lane")}</option>
                </select>
              </Field>
              <Field label={l("冷却时间（分钟）", "Cooldown (minutes)")}>
                <input type="number" min={1} max={1440} value={value.cooldownMinutes} onChange={e => update("cooldownMinutes", Number(e.target.value))} />
              </Field>
            </div>
            {value.scope === "stocks" && (
              <fieldset className="notification-stock-picker">
                <legend>{l("选择股票（可多选）", "Choose stocks (multiple)")}</legend>
                <div className="notification-fields">
                  {stocks.map(stock => (
                    <label key={stock.id} className="notification-check">
                      <input type="checkbox" checked={value.stockIds.includes(stock.id)} onChange={e => update("stockIds",
                        e.target.checked ? [...value.stockIds, stock.id] : value.stockIds.filter(id => id !== stock.id))} />
                      {stock.name}
                    </label>
                  ))}
                  {!stocks.length && <p>{l("关注列表暂无股票。", "Your watchlist is empty.")}</p>}
                </div>
              </fieldset>
            )}
            {value.scope === "lane" && (
              <Field label={l("栏目", "Lane")}>
                <select value={value.laneId ?? ""} onChange={e => update("laneId", e.target.value)}>
                  <option value="" disabled>{l("选择栏目", "Choose lane")}</option>
                  {lanes.map(lane => <option key={lane.id} value={lane.id}>{lane.name}</option>)}
                </select>
              </Field>
            )}
          </div>
        </details>
        <details className="notification-disclosure notification-divided">
          <summary>{l("消息内容", "Message details")}</summary>
          <div className="notification-details-body notification-fields">
            {check("includeChange", l("涨跌幅（价格提醒）", "Price change percentage (price alerts)"))}
            {check("includeDistance", l("距离目标的金额和百分比", "Amount and percentage from target"))}
            {check("includeTime", l("行情或触发时间", "Quote or event time"))}
            {check("includeSource", l("数据来源与状态", "Source and data status"))}
          </div>
        </details>
        <details className="notification-disclosure notification-divided">
          <summary>{l("发送时段与数量限制", "Delivery window and limits")}</summary>
          <div className="notification-details-body">
            <div className="notification-fields">
              <Field label={l("开始时间（北京时间）", "Start (Asia/Shanghai)")}>
                <input type="time" value={value.startTime} onChange={e => update("startTime", e.target.value)} />
              </Field>
              <Field label={l("结束时间（可跨午夜）", "End (may cross midnight)")}>
                <input type="time" value={value.endTime} onChange={e => update("endTime", e.target.value)} />
              </Field>
              <Field label={l("每日最多提醒条数", "Maximum alerts per day")}>
                <input type="number" min={1} max={200} value={value.dailyLimit} onChange={e => update("dailyLimit", Number(e.target.value))} />
              </Field>
              <Field label={l("行情与提醒有效期（秒）", "Quote and alert lifetime (seconds)")}>
                <input type="number" min={30} max={600} value={value.eventTtlSeconds} onChange={e => update("eventTtlSeconds", Number(e.target.value))} />
              </Field>
            </div>
          </div>
        </details>
      </section>

      <section className="notification-card">
        <header className="notification-card-heading">
          <h2>{l("新建定时任务的发送默认值", "Delivery defaults for new scheduled tasks")}</h2>
          <p>{l("已有任务的配置不会随默认值改变。可在任务管理中逐个调整。", "Existing tasks keep their delivery settings. Edit them individually in Task manager.")}</p>
        </header>
        <div className="notification-card-body notification-defaults">
          <div className="notification-fields">
            {check("defaultTaskSuccess", l("完成时发送结果", "Send results on success"))}
            {check("defaultTaskFailure", l("失败时发送通知", "Send a notice on failure"))}
            <Field label={l("默认发送内容", "Default message content")}>
              <select value={value.defaultTaskContent} onChange={e => update("defaultTaskContent", e.target.value as Settings["defaultTaskContent"])}>
                <option value="summary">{l("摘要", "Summary")}</option>
                <option value="full">{l("完整结果（分条发送）", "Full result (split messages)")}</option>
              </select>
            </Field>
          </div>
          {value.defaultTaskContent === "summary" && <p>{l("研究摘要使用「模型应用 → 微信研究摘要」所选的模型。模型不可用时，发送报告前 1,400 字。", "Research summaries use the model selected in Model Applications → WeChat Research Summary. If unavailable, the first 1,400 characters are sent.")}</p>}
        </div>
      </section>
    </fieldset>
  );
}

export function WeixinNotificationSettings({ onManageConnection }: { onManageConnection: () => void }) {
  const { language } = useI18n();
  const l = (cn: string, en: string) => language === "zh-CN" ? cn : en;
  const desktop = isTauri();
  const [context, setContext] = useState<NotificationContext | null>(null);
  const [value, setValue] = useState<Settings | null>(null);
  const [connection, setConnection] = useState<WeixinStatus | null>(null);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const dirty = !!context && JSON.stringify(value) !== JSON.stringify(context.settings);

  async function load() {
    const next = await weixinNotifications.load();
    setContext(next);
    setValue(next.settings);
  }

  function refreshConnection() {
    return weixin.status().then(status => {
      setConnection(status);
      setConnectionFailed(false);
    }).catch(() => setConnectionFailed(true));
  }

  useEffect(() => {
    if (!desktop) return;
    void load().catch(e => setError(String(e)));
    void refreshConnection();
  }, [desktop]);

  async function apply(action: "save" | "reload") {
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      if (action === "save" && context && value) {
        await weixinNotifications.save(value, context.revision);
        await load();
        setSaved(true);
      } else {
        await Promise.all([load(), refreshConnection()]);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = !connectionFailed && !!(connection?.connected && connection.enabled && connection.conversationReady);
  let status = l("正在读取状态…", "Checking status…");
  let description = l("通过绑定的微信接收事件提醒和定时任务结果。", "Receive alerts and scheduled task results through your linked WeChat account.");
  if (!desktop) {
    status = l("仅桌面端可用", "Desktop only");
  } else if (connectionFailed) {
    status = l("状态读取失败", "Status unavailable");
  } else if (connection) {
    if (!connection.connected) {
      status = l("未绑定", "Unlinked");
      description = l("在插件中扫码绑定微信，即可配置消息接收。", "Scan the QR code in Plugins to link your WeChat account.");
    } else if (!connection.enabled) {
      status = l("通道已暂停", "Channel paused");
      description = l("在插件中开启微信通道后可恢复收发。", "Enable the WeChat channel in Plugins to resume messaging.");
    } else if (!connection.conversationReady) {
      status = l("等待会话", "Waiting for conversation");
      description = l("从微信给机器人发一条消息，即可建立接收会话。", "Send the bot a message in WeChat to open a conversation for delivery.");
    } else {
      status = l("已连接", "Connected");
    }
  }

  return (
    <>
      <section className="notification-card notification-channel-heading">
        <span className="notification-channel-icon" data-channel="wechat"><NotificationIcon channel="wechat" /></span>
        <div className="notification-channel-summary">
          <h2>{l("微信连接", "WeChat connection")}</h2>
          <p>{description}</p>
        </div>
        <span className="notification-status" data-ready={ready} role="status">{status}</span>
        {desktop && <button type="button" className="settings-btn" onClick={onManageConnection}>{l("管理连接", "Manage connection")}</button>}
      </section>
      {value && context ? (
        <WeixinNotificationForm value={value} language={language} lanes={context.lanes ?? []} stocks={context.stocks ?? []}
          busy={busy} onChange={next => { setValue(next); setSaved(false); }} />
      ) : !desktop || !error ? (
        <p className="notification-hint" role="status">{desktop ? l("正在读取微信通知配置…", "Loading WeChat settings…") : l("请在桌面应用中配置微信通知。", "Configure WeChat notifications in the desktop app.")}</p>
      ) : null}
      {desktop && (context || error) && (
        <div className="notification-save notification-card">
          <div className="notification-save-status">
            {error
              ? <p role="alert">{l("操作失败", "Operation failed")} · {error}</p>
              : <p role="status">{saved ? l("微信通知配置已保存。", "WeChat notification settings saved.") : dirty ? l("有未保存的修改", "Unsaved changes") : l("配置已同步", "Settings up to date")}</p>}
          </div>
          <button type="button" className="settings-btn" disabled={busy} onClick={() => void apply("reload")}>{l("重新读取", "Reload")}</button>
          {context && <button type="button" className="settings-btn notification-primary" disabled={busy || !dirty} onClick={() => void apply("save")}>{l("保存设置", "Save settings")}</button>}
        </div>
      )}
    </>
  );
}
