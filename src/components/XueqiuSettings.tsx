import { invoke, isTauri } from "@tauri-apps/api/core";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { Select } from "./Select";

interface Group { id: number; name: string }
interface Stock { symbol: string; name: string | null }
type LoginStatus = "waiting" | "scanned" | "connected" | "cancelled" | "expired" | "bind_phone";

export function XueqiuSettings() {
  const { language } = useI18n();
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const desktop = isTauri();
  const [saved, setSaved] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [stocks, setStocks] = useState<Stock[] | null>(null);
  const [qr, setQr] = useState("");
  const [scanned, setScanned] = useState(false);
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
    if (!qr) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const status = await invoke<LoginStatus>("xueqiu_poll");
        if (!current) return;
        if (status === "waiting" || status === "scanned") {
          if (status === "scanned") setScanned(true);
          timer = setTimeout(() => { void poll(); }, 2000);
          return;
        }
        setQr("");
        if (status === "connected") setRefresh(value => value + 1);
        else setError(status);
      } catch (reason) {
        if (current) {
          setQr("");
          setError(String(reason));
        }
      }
    }
    timer = setTimeout(() => { void poll(); }, 2000);
    return () => { current = false; clearTimeout(timer); };
  }, [qr]);

  async function start() {
    setBusy(true);
    setError("");
    setScanned(false);
    try {
      const payload = await invoke<string>("xueqiu_start");
      setQr(await QRCode.toDataURL(payload, { width: 188, margin: 2, errorCorrectionLevel: "M" }));
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  async function clear(command: "xueqiu_cancel" | "xueqiu_disconnect") {
    setBusy(true);
    setError("");
    setQr("");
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
    session_expired: ["雪球会话不可用，请重新扫码。", "Your Xueqiu session is unavailable. Scan again to connect."],
    qr_rejected: ["雪球拒绝了观研的二维码请求（HTTP 400），当前无法在应用内扫码登录。", "Xueqiu rejected the desktop QR request (HTTP 400). In-app sign-in is unavailable."],
    qr_unavailable: ["雪球已响应，但返回中没有可用的登录二维码。", "Xueqiu responded without a usable sign-in code."],
    expired: ["二维码已过期，请重新生成。", "The QR code expired. Generate a new one."],
    cancelled: ["已在雪球 App 取消登录。", "Sign-in was cancelled in the Xueqiu app."],
    bind_phone: ["请先在雪球 App 完成手机号绑定，再重新扫码。", "Link your phone number in the Xueqiu app before scanning again."],
  };
  const message = messages[error] ?? ["雪球返回了无法识别的结果，请重试。", "Xueqiu returned an unexpected result. Try again."];
  const connected = groups !== null;
  return <article className="research-plugin-card xueqiu-settings">
    <header>
      <h3>{l("雪球", "Xueqiu")}</h3>
      <span className={`research-plugin-state${connected ? " active" : ""}`}>
        {checking ? l("检查中", "Checking") : connected ? l("已连接", "Connected") : saved ? l("会话待验证", "Session unverified") : l("未连接", "Disconnected")}
      </span>
    </header>
    <p>{l("用雪球 App 扫码连接，在观研查看自选分组和股票。会话保存在系统凭据存储中。", "Scan with the Xueqiu app to view your watchlist in Guanyan Desk. The session is saved in your system credential store.")}</p>
    {!desktop && <p>{l("请在桌面应用中连接雪球。", "Connect to Xueqiu from the desktop app.")}</p>}
    {qr && <div className="xueqiu-qr">
      <img src={qr} width={188} height={188} alt={l("雪球登录二维码", "Xueqiu sign-in QR code")} />
      <p role="status">{scanned ? l("已扫码，请在雪球 App 确认。", "Code scanned. Confirm in the Xueqiu app.") : l("使用雪球 App 扫描二维码。", "Scan this code with the Xueqiu app.")}</p>
    </div>}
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
    {error && <p role="alert" className="model-error">{l(...message)}</p>}
    {desktop && <div className="settings-actions-row">
      {qr ? <button type="button" className="settings-btn" onClick={() => void clear("xueqiu_cancel")} disabled={busy}>{l("取消登录", "Cancel sign-in")}</button> : <>
        {!connected && <button type="button" className="settings-btn" onClick={() => void start()} disabled={checking || busy}>
          {busy ? l("正在准备…", "Preparing…") : l("生成登录二维码", "Generate sign-in code")}
        </button>}
        {saved && <>
          <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => {
            setError("");
            setRefresh(value => value + 1);
          }}>{l("刷新自选", "Refresh watchlist")}</button>
          <button type="button" className="settings-btn" disabled={checking || busy} onClick={() => void clear("xueqiu_disconnect")}>{l("断开本机连接", "Disconnect this device")}</button>
        </>}
      </>}
    </div>}
  </article>;
}
