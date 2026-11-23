import { invoke, isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { Select } from "./Select";
import { XueqiuLink } from "./XueqiuLink";

interface Group { id: number; name: string }
interface Stock { symbol: string; name: string | null }

export function XueqiuSettings() {
  const { language } = useI18n();
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const desktop = isTauri();
  const [saved, setSaved] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [stocks, setStocks] = useState<Stock[] | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [sent, setSent] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(desktop);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!desktop) return;
    let current = true;
    setChecking(true);
    void invoke<Group[]>("xueqiu_groups").then(next => {
      if (!current) return;
      setSaved(true);
      setGroups(next);
      setGroupId(previous => next.some(group => group.id === previous) ? previous : next[0]?.id ?? null);
    }).catch((reason: unknown) => {
      if (!current) return;
      setSaved(reason !== "not_connected" && reason !== "credential_error");
      if (reason === "not_connected" || reason === "session_expired") {
        setGroups(null);
        setGroupId(null);
        setStocks(null);
      }
      if (reason !== "not_connected") setError(String(reason));
    }).finally(() => { if (current) setChecking(false); });
    return () => { current = false; };
  }, [desktop, refresh]);

  useEffect(() => {
    if (!desktop || groupId === null) return;
    let current = true;
    setStocks(null);
    void invoke<Stock[]>("xueqiu_stocks", { groupId }).then(next => {
      if (current) setStocks(next);
    }).catch((reason: unknown) => {
      if (!current) return;
      if (reason === "session_expired" || reason === "not_connected") {
        setGroups(null);
        setGroupId(null);
      }
      setError(String(reason));
    });
    return () => { current = false; };
  }, [desktop, groupId, refresh]);

  useEffect(() => {
    if (!resendAt) return;
    const update = () => {
      const left = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) setResendAt(0);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [resendAt]);

  async function send() {
    setBusy(true);
    setError("");
    setSent(false);
    setCode("");
    try {
      await invoke("xueqiu_send_sms", { phone });
      setSent(true);
      setResendAt(Date.now() + 60_000);
    } catch (reason) {
      if (reason === "sms_cooldown") setResendAt(Date.now() + 60_000);
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      await invoke("xueqiu_login_sms", { code });
      setSaved(true);
      setPhone("");
      setCode("");
      setSent(false);
      setAgreed(false);
      setRefresh(value => value + 1);
    } catch (reason) {
      setCode("");
      if (reason === "sms_expired") setSent(false);
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  async function clear(command: "xueqiu_cancel" | "xueqiu_disconnect") {
    setBusy(true);
    setError("");
    setSent(false);
    setCode("");
    try {
      await invoke(command);
      if (command === "xueqiu_disconnect") {
        setSaved(false);
        setGroups(null);
        setGroupId(null);
        setStocks(null);
      }
      setRefresh(value => value + 1);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  const messages: Record<string, [string, string]> = {
    network_error: ["暂时无法连接雪球，请稍后重试。", "Xueqiu is unreachable. Try again later."],
    access_blocked: ["雪球限制了当前网络的桌面请求。", "Xueqiu restricted desktop requests from this network."],
    credential_error: ["无法读取或保存系统凭据，请检查系统凭据存储后重试。", "Could not access system credentials. Check your credential store and try again."],
    not_connected: ["请先连接雪球。", "Connect to Xueqiu first."],
    session_expired: ["雪球会话不可用，请重新登录。", "Your Xueqiu session is unavailable. Sign in again."],
    request_rejected: ["雪球拒绝了当前请求（HTTP 400）。", "Xueqiu rejected the request (HTTP 400)."],
    invalid_phone: ["请输入有效的中国大陆手机号。", "Enter a valid mainland China mobile number."],
    invalid_code: ["请输入短信里的数字验证码。", "Enter the numeric code from your text message."],
    sms_cooldown: ["请等待倒计时结束后再发送。", "Wait for the countdown before requesting another code."],
    sms_not_sent: ["雪球未确认发送验证码，请稍后重试。", "Xueqiu did not confirm sending a code. Try again later."],
    sms_expired: ["验证码会话已过期，请重新获取验证码。", "The sign-in session expired. Request a new code."],
    sms_login_rejected: ["雪球未接受这次登录，请检查验证码或重新获取。", "Xueqiu declined sign-in. Check your code or request a new one."],
    verification_required: ["雪球要求额外的安全验证。当前版本无法在观研内完成该验证。", "Xueqiu requires an additional security check that this version cannot complete."],
    registration_required: ["该手机号需要先在雪球完成注册。", "Register this mobile number with Xueqiu first."],
  };
  const rejectedSteps: Record<string, string> = {
    home_rejected: l("连接雪球", "connecting to Xueqiu"),
    device_rejected: l("初始化登录会话", "initializing the sign-in session"),
    challenge_rejected: l("获取安全验证要求", "checking security verification"),
    sms_send_rejected: l("发送短信验证码", "sending the SMS code"),
    sms_submit_rejected: l("提交验证码登录", "submitting the SMS code"),
    session_check_rejected: l("确认登录会话", "confirming the signed-in session"),
  };
  const rejectedStep = rejectedSteps[error];
  const message = rejectedStep
    ? l(`雪球拒绝了「${rejectedStep}」请求（HTTP 400）。`, `Xueqiu rejected the request while ${rejectedStep} (HTTP 400).`)
    : l(...(messages[error] ?? ["雪球返回了无法识别的结果，请重试。", "Xueqiu returned an unexpected result. Try again."]));
  const connected = groups !== null;
  const canSend = agreed && !busy && !checking && secondsLeft === 0 && /^1[0-9]{10}$/.test(phone);
  const canSignIn = agreed && !busy && !checking && sent && /^[0-9]{4,8}$/.test(code);
  const openAgreement = (url: string) => {
    void openUrl(url).catch(() => setError("network_error"));
  };
  return <article className="research-plugin-card xueqiu-settings">
    <header>
      <h3>{l("雪球", "Xueqiu")}</h3>
      <span className={`research-plugin-state${connected ? " active" : ""}`}>
        {checking ? l("检查中", "Checking") : connected ? l("已连接", "Connected") : saved ? l("会话待验证", "Session unverified") : l("未连接", "Disconnected")}
      </span>
    </header>
    <p>{l("使用手机短信验证码登录雪球，在观研查看自选分组和股票。", "Sign in to Xueqiu by text message to view your watchlist in Guanyan Desk.")}</p>
    {!desktop && <p>{l("请在桌面应用中连接雪球。", "Connect to Xueqiu from the desktop app.")}</p>}
    {desktop && !connected && <form className="xueqiu-sms" onSubmit={event => {
      event.preventDefault();
      if (canSignIn) void signIn();
    }}>
      <div className="xueqiu-sms-fields">
        <label>{l("手机号（+86）", "Mobile phone (+86)")}
          <input type="tel" autoComplete="tel-national" inputMode="numeric" maxLength={11}
            value={phone} disabled={busy || sent} onChange={event => setPhone(event.target.value.replace(/[^0-9]/g, ""))} />
        </label>
        <label>{l("短信验证码", "SMS code")}
          <input type="text" autoComplete="one-time-code" inputMode="numeric" maxLength={8}
            value={code} disabled={busy || !sent} onChange={event => setCode(event.target.value.replace(/[^0-9]/g, ""))} />
        </label>
      </div>
      <div className="xueqiu-agreement">
        <label><input type="checkbox" checked={agreed} disabled={busy} onChange={event => setAgreed(event.target.checked)} />
          {l("已阅读并同意", "I have read and agree to")}
        </label>
        <XueqiuLink href="https://www.xueqiu.com/about/terms" label={l("雪球服务协议", "Xueqiu Terms")} onOpenUrl={openAgreement} />
        <XueqiuLink href="https://www.xueqiu.com/law/privacy" label={l("隐私政策", "Privacy Policy")} onOpenUrl={openAgreement} />
      </div>
      <div className="settings-actions-row">
        <button type="button" className="settings-btn" disabled={!canSend} onClick={() => void send()}>
          {secondsLeft > 0 ? l(`重发 ${secondsLeft} 秒`, `Resend in ${secondsLeft}s`) : l("发送验证码", "Send code")}
        </button>
        <button type="submit" className="settings-btn" disabled={!canSignIn}>{l("登录", "Sign in")}</button>
        {sent && <button type="button" className="settings-btn" disabled={busy} onClick={() => void clear("xueqiu_cancel")}>
          {l("更换手机号", "Change number")}
        </button>}
      </div>
      {sent && <p role="status">{l("验证码已发送，请查收短信。", "Code sent. Check your text messages.")}</p>}
    </form>}
    {connected && groups.length > 0 && <>
      <label className="xueqiu-group">
        {l("自选分组", "Watchlist group")}
        <Select value={groupId ?? ""} onChange={event => {
          setError("");
          setStocks(null);
          setGroupId(Number(event.target.value));
        }}>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </Select>
      </label>
      {stocks === null && !error && <p role="status">{l("正在读取自选股…", "Loading watchlist…")}</p>}
      {stocks?.length === 0 && <p>{l("这个分组暂无股票。", "This group is empty.")}</p>}
      {stocks && stocks.length > 0 && <ul className="xueqiu-stocks">
        {stocks.map(stock => <li key={stock.symbol}>
          {stock.name && <strong>{stock.name}</strong>} <span>{stock.symbol}</span>
        </li>)}
      </ul>}
    </>}
    {connected && groups.length === 0 && <p>{l("暂无自选分组。", "No watchlist groups.")}</p>}
    {error && <p role="alert" className="model-error">{message}</p>}
    {desktop && saved && <div className="settings-actions-row">
      <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => {
        setError("");
        setRefresh(value => value + 1);
      }}>{l("刷新自选", "Refresh watchlist")}</button>
      <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => void clear("xueqiu_disconnect")}>
        {l("断开本机连接", "Disconnect this device")}
      </button>
    </div>}
  </article>;
}
