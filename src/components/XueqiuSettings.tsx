import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../services/i18n/useI18n";

interface LoginFailure { code: string; stage?: string | null; httpStatus?: number | null }
type LoginStatus = { status: "connected" } | { status: "pending"; failure?: LoginFailure | null };

function loginFailure(reason: unknown): LoginFailure {
  if (typeof reason === "object" && reason !== null && "code" in reason && typeof reason.code === "string") {
    return reason as LoginFailure;
  }
  return { code: String(reason) };
}

export function XueqiuSettings() {
  const { language } = useI18n();
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const desktop = isTauri();
  const [saved, setSaved] = useState(false);
  const [connected, setConnected] = useState(false);
  const [loginOpened, setLoginOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(desktop);
  const [error, setError] = useState<string | LoginFailure>("");

  const actionInFlight = useRef(false);

  useEffect(() => {
    if (!desktop) return;
    let current = true;
    let checkingStatus = false;
    let unlisten: (() => void) | undefined;
    async function checkLogin() {
      if (!current || document.hidden || checkingStatus || actionInFlight.current) return;
      checkingStatus = true;
      setChecking(true);
      try {
        const result = await invoke<LoginStatus>("xueqiu_check_login");
        if (!current) return;
        setLoginOpened(result.status === "pending");
        setConnected(result.status === "connected");
        if (result.status === "pending") {
          setError(result.failure ?? "");
          return;
        }
        setSaved(true);
        setError("");
      } catch (reason) {
        if (!current) return;
        const failure = loginFailure(reason);
        setLoginOpened(false);
        setSaved(failure.code !== "not_connected" && failure.code !== "credential_error");
        setConnected(false);
        setError(failure.code === "not_connected" ? "" : failure);
      } finally {
        checkingStatus = false;
        if (current) setChecking(false);
      }
    }
    const onFocus = () => { void checkLogin(); };
    queueMicrotask(onFocus);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    void getCurrentWindow().onFocusChanged(({ payload }) => {
      if (payload) onFocus();
    }).then(remove => {
      if (current) unlisten = remove;
      else remove();
    }).catch(() => {});
    return () => {
      current = false;
      unlisten?.();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [desktop]);

  async function openLogin() {
    actionInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await invoke("xueqiu_start_login");
      setLoginOpened(true);
    } catch (reason) {
      setError(loginFailure(reason));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }

  async function clear(command: "xueqiu_cancel" | "xueqiu_disconnect") {
    actionInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await invoke(command);
      setLoginOpened(false);
      if (command === "xueqiu_disconnect") {
        setSaved(false);
        setConnected(false);
      }
    } catch (reason) {
      setError(loginFailure(reason));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }

  const messages: Record<string, [string, string]> = {
    network_error: ["暂时无法连接雪球，请稍后重试。", "Xueqiu is unreachable. Try again later."],
    access_blocked: ["雪球限制了当前网络的桌面请求。", "Xueqiu restricted desktop requests from this network."],
    credential_error: ["无法读取或保存系统凭据，请检查系统凭据存储后重试。", "Could not access system credentials. Check your credential store and try again."],
    not_connected: ["请先连接雪球。", "Connect to Xueqiu first."],
    session_expired: ["雪球会话不可用，请重新登录。", "Your Xueqiu session is unavailable. Sign in again."],
    request_rejected: ["雪球拒绝了当前请求。", "Xueqiu rejected the request."],
    login_window_error: ["无法操作雪球登录窗口，请重试。", "Could not open or close the Xueqiu sign-in window. Try again."],
    login_window_closed: ["雪球登录窗口已关闭，请重新打开。", "The Xueqiu sign-in window was closed. Open it to try again."],
  };
  const stages: Record<string, string> = {
    session_check: l("确认登录会话", "Confirm signed-in session"),
    watchlist_check: l("读取雪球自选", "Read the Xueqiu watchlist"),
    session_save: l("保存登录会话", "Save signed-in session"),
  };
  const failure = typeof error === "string" ? { code: error } : error;
  const stage = failure.stage ? stages[failure.stage] : undefined;
  const httpStatus = failure.httpStatus ?? (failure.code === "request_rejected" ? 400 : null);
  const diagnostic = [stage, httpStatus && `HTTP ${httpStatus}`].filter(Boolean).join(" · ");
  const message = failure.httpStatus === 429
    ? l("雪球限制了请求频率，请稍后重试。", "Xueqiu rate-limited the request. Try again later.")
    : l(...(messages[failure.code] ?? ["雪球返回了无法识别的结果，请重试。", "Xueqiu returned an unexpected result. Try again."]));
  return <>
    <div className="settings-row">
      <div>
        <b>{l("连接状态", "Connection status")}</b>
        <p>{connected
          ? l("右键点击股票卡片，选择「雪球社区」查看个股讨论。也可在「A 股市场中心」查看雪球热股。", "Right-click a stock card and choose Xueqiu community to read discussions. Find trending stocks in the A-share Market Center.")
          : desktop
            ? l("通过雪球官方页面登录，在观研查看雪球社区和热股。", "Sign in on the official Xueqiu website to view discussions and trending stocks in Guanyan Desk.")
            : l("请在桌面应用中连接雪球。", "Connect to Xueqiu from the desktop app.")}</p>
        {failure.code && <p role="alert" className="model-error">
          {message}{diagnostic && <> ({diagnostic})</>}
        </p>}
      </div>
      <div className="settings-actions-row">
        <span className={`research-plugin-state${connected ? " active" : ""}`}>
          {checking ? l("检查中", "Checking") : connected ? l("已连接", "Connected") : saved ? l("会话待验证", "Session unverified") : l("未连接", "Disconnected")}
        </span>
      </div>
    </div>
    {desktop && <div className="settings-row">
      <div>
        <b>{l("雪球账号", "Xueqiu account")}</b>
        {saved && <p>{l("断开连接会清除本机登录会话，再次使用时需重新登录。", "Disconnecting clears this device’s session. Sign in again to restore access.")}</p>}
        {loginOpened && <p role="status">
          {l("在雪球窗口点击「登录」并完成验证。观研确认连接后会自动关闭登录窗口。", "Sign in and complete verification in the Xueqiu window. Guanyan Desk closes it after confirming the connection.")}
        </p>}
      </div>
      <div className="settings-actions-row">
        {!connected && <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => void openLogin()}>
          {loginOpened ? l("返回雪球登录窗口", "Return to Xueqiu sign-in") : l("打开雪球登录窗口", "Open Xueqiu sign-in")}
        </button>}
        {loginOpened && <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => void clear("xueqiu_cancel")}>
          {l("取消登录", "Cancel sign-in")}
        </button>}
        {saved && <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => void clear("xueqiu_disconnect")}>
          {l("断开本机连接", "Disconnect this device")}
        </button>}
      </div>
    </div>}
  </>;
}
