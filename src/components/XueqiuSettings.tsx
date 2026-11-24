import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { Select } from "./Select";

interface Group { id: number; name: string }
interface Stock { symbol: string; name: string | null }
interface LoginFailure { code: string; stage?: string | null; httpStatus?: number | null }
type LoginStatus = { status: "connected"; groups: Group[] } | { status: "pending"; failure?: LoginFailure | null };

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
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [stocks, setStocks] = useState<Stock[] | null>(null);
  const [stockRevision, setStockRevision] = useState(0);
  const [loginOpened, setLoginOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(desktop);
  const [error, setError] = useState<string | LoginFailure>("");
  const [refresh, setRefresh] = useState(0);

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
        if (result.status === "pending") {
          setError(result.failure ?? "");
          return;
        }
        const next = result.groups;
        setSaved(true);
        setGroups(next);
        setStockRevision(value => value + 1);
        setGroupId(previous => next.some(group => group.id === previous) ? previous : next[0]?.id ?? null);
        setError("");
      } catch (reason) {
        if (!current) return;
        const failure = loginFailure(reason);
        setLoginOpened(false);
        setSaved(failure.code !== "not_connected" && failure.code !== "credential_error");
        if (failure.code === "not_connected" || failure.code === "session_expired") {
          setGroups(null);
          setGroupId(null);
          setStocks(null);
        }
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
  }, [desktop, refresh]);

  useEffect(() => {
    if (!desktop || groupId === null) return;
    let current = true;
    setStocks(null);
    void invoke<Stock[]>("xueqiu_stocks", { groupId }).then(next => {
      if (current) setStocks(next);
    }).catch((reason: unknown) => {
      if (!current) return;
      const failure = loginFailure(reason);
      if (failure.code === "session_expired" || failure.code === "not_connected") {
        setSaved(failure.code === "session_expired");
        setGroups(null);
        setGroupId(null);
      }
      setError(failure);
    });
    return () => { current = false; };
  }, [desktop, groupId, stockRevision]);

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
        setGroups(null);
        setGroupId(null);
        setStocks(null);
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
  const connected = groups !== null;
  return <article className="research-plugin-card xueqiu-settings">
    <header>
      <h3>{l("雪球", "Xueqiu")}</h3>
      <span className={`research-plugin-state${connected ? " active" : ""}`}>
        {checking ? l("检查中", "Checking") : connected ? l("已连接", "Connected") : saved ? l("会话待验证", "Session unverified") : l("未连接", "Disconnected")}
      </span>
    </header>
    <p>{l("通过雪球官方页面登录，在观研查看自选分组和股票。", "Sign in on the official Xueqiu website to view your watchlist in Guanyan Desk.")}</p>
    {!desktop && <p>{l("请在桌面应用中连接雪球。", "Connect to Xueqiu from the desktop app.")}</p>}
    {desktop && !connected && <>
      {loginOpened && <p role="status">
        {l("在雪球窗口点击「登录」并完成验证。回到此页后，观研会自动确认登录。", "Sign in and complete verification in the Xueqiu window. Guanyan Desk checks your session when you return.")}
      </p>}
      <div className="settings-actions-row">
        <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => void openLogin()}>
          {loginOpened ? l("返回雪球登录窗口", "Return to Xueqiu sign-in") : l("打开雪球登录窗口", "Open Xueqiu sign-in")}
        </button>
        {loginOpened && <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => void clear("xueqiu_cancel")}>
          {l("取消登录", "Cancel sign-in")}
        </button>}
      </div>
    </>}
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
    {failure.code && <p role="alert" className="model-error">
      {message}{diagnostic && <> ({diagnostic})</>}
    </p>}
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
