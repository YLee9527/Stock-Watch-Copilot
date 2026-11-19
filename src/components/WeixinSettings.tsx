import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { weixin, type WeixinStatus } from "../services/analysis/WeixinService";
import { useI18n } from "../services/i18n/useI18n";
import { ConfirmDialog } from "./Popover";

export function WeixinCard({ status, language, busy, onConfigure, onConnect, onDisconnect, onTest }: {
  status: WeixinStatus | null; language: "zh-CN" | "en-US"; busy: boolean;
  onConfigure: (value: Pick<WeixinStatus, "enabled" | "commands">) => void;
  onConnect: () => void; onDisconnect: () => void; onTest: () => void;
}) {
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  return <article className="research-plugin-card">
    <header><h3>{l("微信通信", "Personal WeChat")}</h3><span className={`research-plugin-state ${status?.connected && status.enabled && status.conversationReady ? "active" : ""}`}>{!status ? l("读取中", "Loading") : !status.connected ? l("未连接", "Disconnected") : !status.enabled ? l("已停用", "Paused") : !status.conversationReady ? l("已绑定 · 等待微信消息", "Paired · Waiting for WeChat message") : l("可以发送", "Ready to send")}</span></header>
    <p>{l("扫码绑定个人微信，通过微信提问、创建研究或定时任务，并接收公开研究结果摘要。应用需保持运行。", "Pair personal WeChat by QR code to ask questions, create research or schedules, and receive public report summaries. The app must remain running.")}</p>
    <small>{l("应用通信插件 · 腾讯 iLink 协议 · 仅文字", "App channel plugin · Tencent iLink protocol · Text only")}</small>
    <p className="runtime-note">{l("消息和公开报告摘要将发送到微信服务及扫码绑定的账号。研究与追问在微信中再次确认后入队并使用当前模型额度；不开放交易或任意命令，含个人计划、持仓、交易的研究不会回传。凭据保存在系统钥匙串，不进入备份。", "Messages and public report summaries are sent through WeChat to the paired account. Confirm research or follow-ups in chat before queueing paid model use. No trading or shell commands; research with personal plans, positions or trades is excluded. Credentials stay in Keychain and are excluded from backups.")}</p>
    {status?.connected ? <>
      <label className="research-plugin-check"><input type="checkbox" checked={status.enabled} disabled={busy} onChange={e => onConfigure({ ...status, enabled: e.target.checked })} />{l("启用微信通信", "Enable WeChat channel")}</label>
      <p>{l("价格、技术提醒和新任务默认值请在“设置 → 通知”配置；每个任务的结果发送在任务管理中配置。", "Configure price/technical alerts and new-task defaults in Settings → Notifications; configure individual results in Task manager.")}</p>
      <label className="research-plugin-check"><input type="checkbox" checked={status.commands} disabled={busy} onChange={e => onConfigure({ ...status, commands: e.target.checked })} />{l("允许绑定账号在微信中提问和创建任务", "Allow the paired account to ask questions and create tasks")}</label>
      {status.enabled && !status.conversationReady && <p role="status">{l("微信回复会话未建立或已失效。请用绑定账号在手机微信私聊机器人，发送“帮助”，无需重新扫码。会话恢复后，待发送的任务结果会自动发送；已失败的消息不会重发。", "The WeChat reply conversation is missing or expired. Send 帮助 in a private chat with the bot from the paired account. No new QR scan is needed. Pending results resume; failed messages are not replayed.")}</p>}
      <div className="settings-actions-row"><button type="button" className="settings-btn" disabled={busy || !status.enabled || !status.conversationReady} onClick={onTest}>{l("发送测试消息", "Send test message")}</button><button type="button" className="settings-btn" disabled={busy} onClick={onDisconnect}>{l("断开连接", "Disconnect")}</button></div>
      {status.failedMessages > 0 && <p role="status">{l(`${status.failedMessages} 条消息投递失败或结果未知；为避免重复，未自动重发。`, `${status.failedMessages} deliveries failed or have an unknown outcome; not automatically replayed.`)}</p>}
    </> : <button type="button" className="settings-btn" disabled={busy || !status} onClick={onConnect}>{l("扫码连接微信", "Connect WeChat by QR code")}</button>}
    {status?.error && <p role="alert" className="model-error">{status.error}</p>}
    <details><summary>{l("微信使用方法", "Chat commands")}</summary><p>{l("首次发送“帮助”。例：研究 002463 近期基本面如何？；定时 002463 每天 16:00 收盘复盘。收到草案后发送“确认 草案编号”。还支持“任务”、“报告 任务ID”、“追问 任务ID 问题”。定时周期支持每天、工作日、交易日，时间为北京时间；股票需已在看板中。", "Send 帮助 first. Examples: 研究 002463 近期基本面如何？ or 定时 002463 每天 16:00 收盘复盘. Confirm drafts with 确认 draft-id. Other commands: 任务, 报告 task-id, 追问 task-id question. Schedules support daily, weekdays or exchange days in Asia/Shanghai. Stocks must already be on your board.")}</p></details>
  </article>;
}
export function WeixinSettings() {
  const { language } = useI18n();
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const [status, setStatus] = useState<WeixinStatus | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [qr, setQr] = useState(""), [login, setLogin] = useState(false), [loginState, setLoginState] = useState("wait");
  const [verify, setVerify] = useState(""), [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const verifyRef = useRef("");
  const active = useRef(true);
  const loginEpoch = useRef(0);
  useEffect(() => {
    active.current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try { const s = await weixin.status(); if (active.current) setStatus(s); }
      catch (e) { if (active.current) setError(String(e)); }
      if (active.current) timer = setTimeout(poll, 2500);
    }
    void poll(); return () => { active.current = false; loginEpoch.current++; clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (!login) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    const epoch = loginEpoch.current;
    async function poll() {
      try {
        const submitted = verifyRef.current;
        const response = await weixin.poll(submitted || undefined);
        if (stopped || epoch !== loginEpoch.current) return;
        if (verifyRef.current === submitted) verifyRef.current = "";
        setLoginState(response.status);
        if (response.status === "confirmed") {
          setLogin(false); setQr(""); setVerify(""); setStatus(await weixin.status());
          setNotice(l("微信已连接。请在微信中向机器人发送“帮助”，再按需开启任务通知与远程操作。", "Connected. Send 帮助 in WeChat, then enable result notifications and remote commands as needed.")); return;
        }
        if (["expired", "binded_redirect", "verify_code_blocked"].includes(response.status)) {
          setError(l("二维码已过期或绑定未完成，请重新扫码连接。", "QR login expired or could not finish. Start a new QR login.")); setLogin(false); setQr(""); return;
        }
      } catch (e) { if (!stopped) { setError(String(e)); setLogin(false); setQr(""); } return; }
      if (!stopped) timer = setTimeout(poll, 1500);
    }
    void poll(); return () => { stopped = true; clearTimeout(timer); };
  }, [login, language]);
  async function mutate(action: () => Promise<void>, message: string) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await action(); if (active.current) { setStatus(await weixin.status()); setNotice(message); } }
    catch (e) { if (active.current) setError(String(e)); }
    finally { if (active.current) setBusy(false); }
  }
  function connect() {
    void mutate(async () => {
      loginEpoch.current++; verifyRef.current = ""; setVerify("");
      const result = await weixin.login();
      const dataUrl = await QRCode.toDataURL(result.content, { width: 240, margin: 2, errorCorrectionLevel: "M" });
      if (active.current) { setQr(dataUrl); setLoginState("wait"); setLogin(true); }
    }, "");
  }
  return <section aria-label={l("微信通信插件", "WeChat channel plugin")}>
    <WeixinCard status={status} language={language} busy={busy || login} onConnect={connect}
      onConfigure={value => void mutate(() => weixin.configure(value), l("微信配置已保存。", "WeChat settings saved."))}
      onDisconnect={() => setConfirmDisconnect(true)} onTest={() => void mutate(weixin.test, l("测试消息已加入队列，请在微信确认收到；最终状态以投递结果为准。", "Test message queued. Check WeChat; delivery status may still fail."))} />
    {qr && <div className="research-plugin-card" role="status"><p>{l("请使用本人微信扫码并确认绑定（约 4 分钟内有效）。", "Scan with your own WeChat and confirm pairing (valid for about 4 minutes).")}</p><img src={qr} width={240} height={240} alt={l("微信连接二维码", "WeChat pairing QR code")} /><p>{loginState === "scaned" ? l("已扫码，请在微信中确认。", "Scanned. Confirm in WeChat.") : l("等待微信确认…", "Waiting for WeChat confirmation…")}</p>
      {["need_verifycode", "confirmed_but_need_verifycode"].includes(loginState) && <form onSubmit={e => { e.preventDefault(); verifyRef.current = verify; setVerify(""); }}><label>{l("微信验证数字", "WeChat verification digits")}<input inputMode="numeric" maxLength={12} value={verify} onChange={e => setVerify(e.target.value)} autoComplete="off" /></label><button className="settings-btn" type="submit">{l("提交验证", "Submit verification")}</button></form>}
      <button type="button" className="settings-btn" onClick={() => void mutate(async () => { loginEpoch.current++; setLogin(false); setQr(""); await weixin.disconnect(); }, l("已取消连接。", "Connection cancelled."))}>{l("取消连接", "Cancel connection")}</button>
    </div>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="model-error">{error}</p>}
    <ConfirmDialog open={confirmDisconnect} title={l("断开微信连接", "Disconnect WeChat")} message={l("停止收发消息，清除本机微信凭据及通信队列？已有研究报告和定时任务保留；已在发送中的消息可能仍会送达。", "Stop messaging and remove this device's WeChat credentials and channel queues? Research and schedules are retained. In-flight messages may still arrive.")} confirmText={l("断开连接", "Disconnect")} disabled={busy} onCancel={() => setConfirmDisconnect(false)} onConfirm={() => void mutate(async () => { await weixin.disconnect(); setConfirmDisconnect(false); }, l("微信已断开。", "WeChat disconnected."))} />
  </section>;
}
