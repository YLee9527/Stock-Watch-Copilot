import { useEffect, useState, type FormEvent } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { researchPlugins, type ResearchPlugin, type ResearchPluginId, type ResearchPluginStatus } from "../services/analysis/ResearchPluginService";
import { useI18n } from "../services/i18n/useI18n";
import { ConfirmDialog } from "./Popover";
import "./researchPlugins.css";
import { openValidatedExternalUrl } from "../services/information/externalUrl";
import { xueqiuWebsiteUrl } from "../services/information/xueqiuLinks";
import { XueqiuLink } from "./XueqiuLink";
import { WeixinSettings } from "./WeixinSettings";

type Language = "zh-CN" | "en-US";
const descriptions: Record<ResearchPluginId, [string, string, string, string]> = {
  web: ["Web 搜索与抓取", "Web search & fetch", "公开研究使用当前供应商的搜索能力：DeepSeek 搜索与抓取，或 OpenAI 搜索。私有研究不联网。", "Public research uses the current provider: DeepSeek search and fetch, or OpenAI search. Private research does not use web tools."],
  mcp: ["MCP Client", "MCP Client", "接入你指定的 MCP 数据服务。安装后配置服务器和允许调用的工具，连接验证通过后生效。", "Connect an MCP data service. Configure its endpoint and allowed tools after installation; the connection must pass validation."],
  skills: ["Skill 加载器", "Skill loader", "按需加载研究指引。附带应用提供的 stock-research 研究模板，仅扫描应用专用技能目录。", "Load research instructions on demand. Includes the app-provided stock-research template; scans only the dedicated app skill directory."],
  agents: ["子 Agent / Workflow", "Subagents / Workflow", "拆分研究并汇总结果。最多并发 2 个子 Agent，深度 1；每次运行限制委派和工作流数量，可能增加模型费用。", "Delegate research and consolidate results. Up to 2 concurrent children at depth 1, with bounded delegation and workflow calls. Additional model costs may apply."],
};
export function pluginName(id: ResearchPluginId, language: Language) { return descriptions[id][language === "zh-CN" ? 0 : 1]; }

export function ResearchPluginCard({ plugin, language, disabled, ready, onAction }: {
  plugin: ResearchPlugin; language: Language; disabled: boolean; ready: boolean;
  onAction: (id: ResearchPluginId, action: "install" | "enable" | "disable" | "uninstall") => void;
}) {
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const installed = plugin.installedVersion !== null;
  return <article className="research-plugin-card">
    <header><h3>{pluginName(plugin.id, language)}</h3><span className={`research-plugin-state ${plugin.enabled && ready ? "active" : ""}`}>
      {l(!installed ? "未安装" : !plugin.compatible ? "版本不兼容" : !ready ? "运行时未就绪" : plugin.enabled ? "已启用" : "已停用",
        !installed ? "Not installed" : !plugin.compatible ? "Incompatible" : !ready ? "Runtime not ready" : plugin.enabled ? "Enabled" : "Disabled")}
    </span></header>
    <p>{descriptions[plugin.id][language === "zh-CN" ? 2 : 3]}</p>
    <small>{l("官方模块 · DSH", "Official modules · DSH")} {plugin.installedVersion ?? "—"}</small>
    <details><summary>{l("包含的模块", "Included modules")} ({plugin.packages.length})</summary><ul>{plugin.packages.map(name => <li key={name}><code>@deepseek-ai/{name}</code></li>)}</ul></details>
    <div className="settings-actions-row">
      {(!installed || !plugin.compatible) && <button type="button" className="settings-btn" disabled={disabled || !ready} onClick={() => onAction(plugin.id, "install")}>{l(installed ? "安装兼容版本" : "安装并启用", installed ? "Install compatible version" : "Install & enable")}</button>}
      {installed && plugin.compatible && <button type="button" className="settings-btn" disabled={disabled || (!plugin.enabled && !ready)} onClick={() => onAction(plugin.id, plugin.enabled ? "disable" : "enable")}>{l(plugin.enabled ? "停用" : "启用", plugin.enabled ? "Disable" : "Enable")}</button>}
      {installed && <button type="button" className="settings-btn" disabled={disabled} onClick={() => onAction(plugin.id, "uninstall")}>{l("卸载", "Uninstall")}</button>}
    </div>
  </article>;
}
export function ResearchPluginSettings() {
  const { language } = useI18n();
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const [status, setStatus] = useState<ResearchPluginStatus | null>(null);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<ResearchPluginId | null>(null);
  const [url, setUrl] = useState("");
  const [tools, setTools] = useState("");
  const [token, setToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try { const next = await researchPlugins.status(); if (!stopped) setStatus(next); }
      catch (e) { if (!stopped) setError(String(e)); }
      if (!stopped) timer = setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (status && !configLoaded) { setUrl(status.mcp?.url ?? ""); setTools(status.mcp?.tools.join("\n") ?? ""); setConfigLoaded(true); }
  }, [status, configLoaded]);
  async function mutate(label: string, action: () => Promise<void>, message: string) {
    if (pending) return;
    setPending(label); setError(""); setNotice("");
    try { await action(); setStatus(await researchPlugins.status()); setDeleting(null); setNotice(message); }
    catch (e) { setError(String(e)); try { setStatus(await researchPlugins.status()); } catch { /* Preserve original failure. */ } }
    finally { setPending(""); }
  }
  function act(id: ResearchPluginId, action: "install" | "enable" | "disable" | "uninstall") {
    if (action === "uninstall") { setDeleting(id); return; }
    void mutate(id, () => researchPlugins.action(id, action), l("插件配置已更新，下一次研究运行生效。", "Updated. Applies to the next research run."));
  }
  function save(event: FormEvent) {
    event.preventDefault();
    void mutate("mcp", async () => {
      await researchPlugins.saveMcp({ url: url.trim(), tools: [...new Set(tools.split(/[\s,，]+/).filter(Boolean))], token, clearToken });
      setToken(""); setClearToken(false);
    }, l("MCP 连接及工具检查通过，配置已保存。", "MCP connection and tools verified. Configuration saved."));
  }
  const busy = Boolean(pending || status?.runtime.busy);
  const mcpEnabled = status?.plugins.some(p => p.id === "mcp" && p.enabled);
  return <div className="research-plugin-settings" aria-busy={busy}>
    <p>{l("默认不安装任何扩展。安装时从当前官方研究组件注册同版本模块，无需全局 Node/npm，也不重复下载依赖。", "Extensions start uninstalled. Installation registers matching modules from the official runtime, with no global Node/npm or duplicate downloads.")}</p>
    {status ? <p className="research-plugin-runtime">DSH {status.runtime.installedVersion ?? l("未安装", "not installed")} · {l("兼容目标", "Target")} {status.runtime.supportedVersion}</p> : <p role="status">{l("正在读取插件…", "Loading plugins…")}</p>}
    {status && !status.runtime.ready && <p role="status">{l("请先在“研究组件”中安装当前应用支持的 DSH 运行时。", "Install the supported DSH version in Research Components first.")}</p>}
    {busy && <p role="status">{pending ? l("正在校验或保存，请稍候…", "Validating or saving…") : l("研究组件正在使用，结束后可更改插件。", "The runtime is in use. Changes are available after it finishes.")}</p>}
    <div className="research-plugin-grid">{status?.plugins.map(plugin => <ResearchPluginCard key={plugin.id} plugin={plugin} language={language} disabled={busy} ready={status.runtime.ready && status.runtime.supported} onAction={act} />)}</div>
    {mcpEnabled && <form className="model-profile-form research-mcp-form" onSubmit={save}>
      <h3>{l("MCP 数据服务", "MCP data service")}</h3>
      <p>{l("支持一个 Streamable HTTP 服务器。仅添加可信的只读数据工具；服务器将收到工具调用参数。持仓等私有资料研究中禁用外部 MCP 和 Web。", "Supports one Streamable HTTP server. Add only trusted read-only data tools; the server receives call arguments. External MCP and Web are disabled for research containing private holdings or other private data.")}</p>
      <label>{l("服务器地址", "Server URL")}<input required type="url" value={url} disabled={busy} placeholder="https://example.com/mcp" onChange={e => setUrl(e.target.value)} /></label>
      <label>{l("允许调用的工具（每行一个原始工具名）", "Allowed tools (one raw tool name per line)")}<textarea required rows={3} value={tools} disabled={busy} placeholder={"get_quote\nsearch_announcements"} onChange={e => setTools(e.target.value)} /></label>
      <label>{l("Bearer Token（可选，保存在系统钥匙串）", "Bearer token (optional; stored in Keychain)")}<input type="password" autoComplete="new-password" value={token} disabled={busy || clearToken} placeholder={status?.mcp?.tokenConfigured ? l("已保存，留空保留", "Saved; leave blank to keep") : ""} onChange={e => setToken(e.target.value)} /></label>
      {status?.mcp?.tokenConfigured && <label className="research-plugin-check"><input type="checkbox" checked={clearToken} disabled={busy} onChange={e => { setClearToken(e.target.checked); setToken(""); }} />{l("移除已保存的 Token", "Remove saved token")}</label>}
      <button className="settings-btn" type="submit" disabled={busy || !url.trim() || !tools.trim() || !status?.runtime.ready}>{l("验证连接并保存", "Verify connection & save")}</button>
      {!status?.mcp && <p role="status">{l("插件已启用，尚未配置服务器；配置后研究才能使用 MCP 工具。", "Enabled, awaiting server configuration. Configure a server to use MCP tools in research.")}</p>}
    </form>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="model-error">{error}</p>}
    <WeixinSettings />
    <article className="research-plugin-card">
      <header>
        <h3>{l("雪球", "Xueqiu")}</h3>
        <XueqiuLink href={xueqiuWebsiteUrl} label={l("前往雪球登录", "Sign in on Xueqiu")}
          onOpenUrl={url => { void openValidatedExternalUrl(url).catch(e => setError(String(e))); }} />
      </header>
      <p>{l("在浏览器的雪球官网登录。个股讨论和热股榜由浏览器打开，登录状态由浏览器管理。", "Sign in on the Xueqiu website. Discussions and trending stocks open in your browser, which manages your session.")}</p>
    </article>
    <p className="runtime-note">{l("安装与停用不改变已有报告或定时计划。卸载 MCP 会移除服务器配置和凭据；卸载 Skill 会取消加载应用研究模板。研究仍保持只读，不开放交易、任意命令或应用数据修改。", "Installing or disabling does not change reports or schedules. Uninstalling MCP removes its configuration and credentials; uninstalling Skill stops loading the app research template. Research remains read-only, with no trading, arbitrary shell commands or app-data changes.")}</p>
    <button type="button" className="research-plugin-source" disabled={!status} onClick={() => void openUrl(`https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v${encodeURIComponent(status!.runtime.supportedVersion)}/packages`).catch(e => setError(String(e)))}>{l("查看对应版本官方源码", "View official source for this version")} ↗</button>
    <ConfirmDialog open={deleting !== null} title={l("卸载插件", "Uninstall plugin")} message={deleting === "mcp" ? l("卸载 MCP Client 并删除服务器配置与保存的 Token？已有报告保留。", "Uninstall MCP Client and delete its server configuration and saved token? Reports are retained.") : l("卸载该插件？已有报告和定时计划保留。", "Uninstall this plugin? Reports and schedules are retained.")} confirmText={l("卸载", "Uninstall")} destructive disabled={busy} onCancel={() => { if (!pending) setDeleting(null); }} onConfirm={() => {
      if (deleting) void mutate(deleting, async () => { await researchPlugins.action(deleting, "uninstall"); if (deleting === "mcp") { setUrl(""); setTools(""); setToken(""); setClearToken(false); } }, l("插件已卸载。", "Plugin uninstalled."));
    }} />
  </div>;
}
