import { invoke, isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, type FormEvent } from "react";
import "./dataStorageSettings.css";
import "./externalDataSettings.css";

const scopes = [
  ["board", "看板与置顶", "Board and pins"],
  ["quotes", "行情与市场时段", "Quotes and sessions"],
  ["plans", "交易计划", "Trade plans"],
  ["alert_rules", "提醒规则和条件状态", "Alert rules and conditions"],
  ["alert_events", "提醒事件与投递状态", "Alert events and delivery"],
  ["positions", "持仓与收益", "Positions and profit"],
  ["technical", "技术分析结果", "Technical analysis"],
  ["report_index", "AI 报告索引", "Report index"],
  ["report_body", "AI 报告正文（可能含私人数据）", "Report bodies (may contain private data)"],
  ["runtime", "应用与数据源状态", "App and provider status"]
] as const;

type Scope = typeof scopes[number][0];
type Config = { enabled: boolean; allowLan: boolean; address: string; port: number };
type Grant = { id: string; label: string; scopes: Scope[] };
type Status = {
  config: Config; listening: boolean; ready: boolean; projectionCurrent: boolean; producerOnline: boolean;
  url: string | null; error: string | null; tokens: Grant[]; diagnostics: { at: string; code: string }[];
};
type Action =
  | { action: "create"; label: string; scopes: Scope[] }
  | ({ action: "update" } & Grant)
  | { action: "rotate" | "revoke"; id: string };
type Section = "listener" | "runtime" | "tokens" | "kit";

const messages: Record<string, [string, string]> = {
  invalid_address: ["请输入有效端口和允许的本机 IP。", "Enter a valid port and an allowed local IP."],
  bind_failed: ["监听失败。请检查 IP 是否属于本机，以及端口是否已被占用。", "Could not listen. Check that this device owns the IP and the port is available."],
  projection_open_failed: ["暂时无法打开数据源。", "Could not open the data source."],
  projection_read_failed: ["暂时无法读取最新数据。", "Could not read the latest data."],
  projection_capacity: ["数据超过服务资源预算。", "Data exceeds the service budget."],
  invalid_token_label: ["请输入 1–60 字符的令牌名称。", "Enter a token name of 1–60 characters."],
  too_many_tokens: ["令牌数量已达到上限。", "Token limit reached."],
  service_instance_unavailable: ["另一应用实例正在管理外部数据服务。", "Another app instance owns the external data service."],
  settings_read_failed: ["无法读取服务设置。", "Could not read service settings."],
  settings_write_failed: ["无法保存服务设置。", "Could not save service settings."],
  export_failed: ["无法导出 ZIP。", "Could not export the ZIP."],
  started: ["服务已启动", "Listener started"],
  stopped: ["服务已停止", "Listener stopped"],
  connection_unreachable: ["本机连接失败。", "Connection from this device failed."],
  projection_ready: ["读模型已就绪", "Data projection ready"]
};

export function ExternalDataSettings({ english }: { english: boolean }) {
  const native = isTauri();
  const lang = english ? 1 : 0;
  const l = (zh: string, en: string) => english ? en : zh;
  const describe = (code: string) => messages[code]?.[lang] ?? code;
  const [status, setStatus] = useState<Status>();
  const [config, setConfig] = useState<Config>();
  const [editing, setEditing] = useState<Omit<Grant, "id"> & { id?: string }>();
  const [pending, setPending] = useState<{ action: "rotate" | "revoke"; id: string; label: string }>();
  const [secret, setSecret] = useState<string>();
  const [guide, setGuide] = useState<string>();
  const [readError, setReadError] = useState(false);
  const [feedback, setFeedback] = useState<{ section: Section; message: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!native) return;
    let mounted = true;
    const refresh = async () => {
      try {
        const next = await invoke<Status>("external_data_status");
        if (!mounted) return;
        setReadError(false);
        setStatus(next);
        setConfig(current => current ?? next.config);
      } catch {
        if (mounted) setReadError(true);
      }
    };
    void refresh();
    const timer = window.setInterval(() => { if (!busy) void refresh(); }, 2_000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [native, busy]);

  async function run(section: Section, work: () => Promise<string | void>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      const message = await work();
      if (message) setFeedback({ section, message });
    }
    catch (failure) {
      const code = typeof failure === "string" ? failure : failure instanceof Error ? failure.message : "";
      setFeedback({ section, message: messages[code]?.[lang] ?? (typeof failure === "string" ? failure : l("操作失败", "Action failed")), error: true });
    }
    finally { setBusy(false); }
  }

  function renderFeedback(section: Section) {
    if (feedback?.section !== section) return null;
    return <p className="external-data-feedback" role={feedback.error ? "alert" : "status"}>{feedback.message}</p>;
  }

  function saveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config) return;
    void run("listener", async () => {
      const saved = await invoke<Status>("external_data_configure", { config });
      setStatus(saved);
      setConfig(saved.config);
      return l("设置已应用。", "Settings applied.");
    });
  }

  function editToken(action: Action) {
    setSecret(undefined);
    void run("tokens", async () => {
      const issued = await invoke<{ id: string; secret: string } | null>("external_data_edit_token", { action });
      setSecret(issued?.secret);
      setEditing(undefined);
      setPending(undefined);
      setStatus(await invoke<Status>("external_data_status"));
    });
  }

  function copy(section: Section, value: string) {
    void run(section, async () => {
      await navigator.clipboard.writeText(value);
      return l("已复制。", "Copied.");
    });
  }

  const listening = status?.listening;
  const connection = listening ? l("监听中", "Listening") : l("已停止", "Stopped");
  const readiness = listening ? status?.ready
    ? status.projectionCurrent ? l("就绪", "Ready") : l("缓存可用，更新异常", "Cached data available, updates degraded")
    : l("初始化中", "Starting") : "—";
  const savedConfig = status?.config;
  const statusError = readError ? "settings_read_failed" : status?.error;
  const canApply = config && savedConfig && (
    config.enabled !== savedConfig.enabled || config.address !== savedConfig.address ||
    config.port !== savedConfig.port || config.allowLan !== savedConfig.allowLan ||
    (config.enabled && !listening) || status?.error
  );

  if (!native) return <p role="status">{l("请在桌面应用中管理外部数据服务。", "Manage the service in the desktop app.")}</p>;
  if (!config) return <p role={readError ? "alert" : "status"}>{readError ? describe("settings_read_failed") : l("正在读取设置…", "Loading settings…")}</p>;

  return <div className="external-data-settings">
    <form className="storage-card" onSubmit={saveConfig} aria-labelledby="external-data-listener">
      <div className="storage-card-heading">
        <h2 id="external-data-listener">{l("监听配置", "Listener configuration")}</h2>
        <button className="solid-btn" disabled={busy || !canApply}>{l("应用", "Apply")}</button>
      </div>
      <label className="settings-row"><b>{l("启用服务", "Enable service")}</b>
        <input className="settings-switch" type="checkbox" checked={config.enabled} onChange={e => setConfig({ ...config, enabled: e.target.checked })} />
      </label>
      <label className="settings-row"><b>{l("监听 IP", "Bind IP")}</b>
        <input type="text" required value={config.address} placeholder="127.0.0.1" onChange={e => setConfig({ ...config, address: e.target.value.trim() })} />
      </label>
      <label className="settings-row"><b>{l("端口", "Port")}</b>
        <input type="number" required min={1} max={65535} value={config.port || ""} onChange={e => setConfig({ ...config, port: Number(e.target.value) })} />
      </label>
      <details open={config.allowLan || undefined}>
        <summary>{l("高级选项", "Advanced")}</summary>
        <label className="settings-row"><b>{l("允许绑定局域网 IP", "Allow binding a LAN IP")}</b>
          <input className="settings-switch" type="checkbox" checked={config.allowLan} aria-describedby="external-data-lan-warning"
            onChange={e => setConfig({ ...config, allowLan: e.target.checked, address: e.target.checked ? config.address : "127.0.0.1" })} />
        </label>
        <p id="external-data-lan-warning">{l("局域网使用明文 HTTP。能观察网络流量的人可能读取令牌和授权数据。", "LAN access uses plaintext HTTP. Anyone able to observe traffic may read the token and exposed data.")}</p>
      </details>
      {renderFeedback("listener")}
    </form>

    <section className="storage-card" aria-labelledby="external-data-runtime">
      <div className="storage-card-heading">
        <h2 id="external-data-runtime">{l("运行状态", "Service status")}</h2>
        <button className="ghost-btn" disabled={busy || !listening} onClick={() => void run("runtime", async () => {
          const reachable = await invoke<boolean>("external_data_probe");
          if (!reachable) throw new Error("connection_unreachable");
          return l("本机连接成功。", "Connection from this device succeeded.");
        })}>{l("测试连接", "Test connection")}</button>
      </div>
      <dl className="external-data-status">
        <div><dt>{l("HTTP 服务", "HTTP service")}</dt><dd>{connection}</dd></div>
        <div><dt>{l("数据投影", "Data projection")}</dt><dd>{readiness}</dd></div>
        <div><dt>{l("前端生产者", "Frontend producer")}</dt><dd>{status?.producerOnline ? l("在线", "Online") : l("离线", "Offline")}</dd></div>
        <div className="external-data-address">
          <dt>{l("服务地址", "Service URL")}</dt><dd>{status?.url ? <code>{status.url}</code> : "—"}</dd>
        </div>
      </dl>
      {renderFeedback("runtime")}
      {statusError && <p role="alert" className="external-data-feedback">{describe(statusError)}</p>}
      {!!status?.diagnostics.length && <details>
        <summary>{l("最近诊断", "Recent diagnostics")}</summary>
        <ul className="external-data-log">{status.diagnostics.map((item, i) =>
          <li key={item.at + i}>{new Date(item.at).toLocaleTimeString()} · {describe(item.code)}</li>)}</ul>
      </details>}
    </section>

    <section className="storage-card" aria-labelledby="external-data-tokens">
      <div className="storage-card-heading">
        <h2 id="external-data-tokens">{l("访问令牌", "Access tokens")}</h2>
        <button className="ghost-btn" disabled={busy} onClick={() => { setSecret(undefined); setEditing({ label: "", scopes: [] }); }}>
          {l("新建令牌", "New token")}
        </button>
      </div>
      {status?.tokens.length === 0 && !editing && <p>{l("暂无访问令牌", "No access tokens")}</p>}
      {status?.tokens.map(grant => <div className="external-data-grant" key={grant.id}>
        <div><b>{grant.label}</b><p>{grant.scopes.map(value => scopes.find(scope => scope[0] === value)?.[lang + 1]).join(" · ") || l("无数据权限", "No data permissions")}</p></div>
        <div className="external-data-actions">
          <button className="ghost-btn" disabled={busy} onClick={() => { setSecret(undefined); setEditing(grant); }}>{l("权限", "Permissions")}</button>
          <button className="ghost-btn" disabled={busy} onClick={() => setPending({ action: "rotate", id: grant.id, label: grant.label })}>{l("轮换", "Rotate")}</button>
          <button className="ghost-btn danger" disabled={busy} onClick={() => setPending({ action: "revoke", id: grant.id, label: grant.label })}>{l("撤销", "Revoke")}</button>
        </div>
      </div>)}
      {pending && <div className="external-data-confirm" role="group" aria-label={l("确认更改", "Confirm change")}>
        <p>{pending.action === "rotate"
          ? l("轮换后，旧令牌及其连接立即失效。", "Rotation invalidates the existing token and its streams.")
          : l("撤销后，此令牌及其连接立即失效。", "Revocation invalidates this token and its streams.")} {pending.label}</p>
        <button className="ghost-btn" disabled={busy} onClick={() => setPending(undefined)}>{l("取消", "Cancel")}</button>
        <button className="solid-btn" disabled={busy} onClick={() => editToken({ action: pending.action, id: pending.id })}>{l("确认", "Confirm")}</button>
      </div>}
      {editing && <form onSubmit={event => {
        event.preventDefault();
        const { id, scopes, label } = editing;
        editToken(id ? { action: "update", id, scopes, label } : { action: "create", scopes, label });
      }}>
        <label className="settings-row"><b>{l("令牌名称", "Token name")}</b>
          <input type="text" maxLength={60} required value={editing.label} onChange={e => setEditing({ ...editing, label: e.target.value })} />
        </label>
        <fieldset className="external-data-scopes">
          <legend>{l("数据访问权限", "Data access permissions")}</legend>
          {scopes.map(scope => <label key={scope[0]}><input type="checkbox" checked={editing.scopes.includes(scope[0])} onChange={event => {
            setEditing({ ...editing, scopes: event.target.checked ? [...editing.scopes, scope[0]] : editing.scopes.filter(value => value !== scope[0]) });
          }} />{scope[lang + 1]}</label>)}
        </fieldset>
        <div className="external-data-actions">
          <button className="ghost-btn" type="button" disabled={busy} onClick={() => setEditing(undefined)}>{l("取消", "Cancel")}</button>
          <button className="solid-btn" disabled={busy}>{l("保存令牌", "Save token")}</button>
        </div>
      </form>}
      {secret && <div className="external-data-secret">
        <p>{l("请现在复制。此令牌明文只显示一次。", "Copy now. This token is displayed only once.")}</p>
        <code>{secret}</code>
        <div className="external-data-actions">
          <button className="ghost-btn" disabled={busy} onClick={() => copy("tokens", secret)}>{l("复制令牌", "Copy token")}</button>
          <button className="ghost-btn" onClick={() => setSecret(undefined)}>{l("关闭", "Dismiss")}</button>
        </div>
      </div>}
      {renderFeedback("tokens")}
    </section>

    <section className="storage-card" aria-labelledby="external-data-kit">
      <div className="storage-card-heading">
        <h2 id="external-data-kit">{l("AI 接入开发包", "AI integration kit")}</h2>
        <div className="external-data-actions">
          <button className="ghost-btn" disabled={busy} onClick={() => void run("kit", async () => {
            setGuide(guide ? undefined : await invoke<string>("external_data_guide"));
          })}>{guide ? l("收起 API 文档", "Hide API docs") : l("查看 API 文档", "View API docs")}</button>
          <button className="ghost-btn" disabled={busy} onClick={() => copy("kit",
            "Integrate Guanyan Desk as a read-only provider. Base URL: " + (status?.url ?? "http://127.0.0.1:17680") +
            ". Load manifest.json, AGENTS.md and the contracts from the integration ZIP. Pass Authorization: Bearer <GUANYAN_TOKEN>. Verify /api/v1/capabilities and bootstrap from /api/v1/snapshot."
          )}>{l("复制 AI 接入说明", "Copy AI instructions")}</button>
          <button className="solid-btn" disabled={busy} onClick={() => void run("kit", async () => {
            const path = await save({ defaultPath: "guanyan-external-data-kit-v1.zip", filters: [{ name: "ZIP", extensions: ["zip"] }] });
            if (!path) return;
            await invoke("external_data_export", { path });
            return l("接入包已导出。", "Integration kit exported.");
          })}>{l("导出 ZIP", "Export ZIP")}</button>
        </div>
      </div>
      {guide && <pre className="external-data-guide">{guide}</pre>}
      {renderFeedback("kit")}
    </section>
  </div>;
}
