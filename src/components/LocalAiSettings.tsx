import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import "./localAiSettings.css";

type DownloadTarget = "engine" | "model";
type Status = {
  supported: boolean;
  installed: boolean;
  enabled: boolean;
  engineInstalled: boolean;
  engineVersion: string;
  downloading: DownloadTarget | null;
  cancelling: boolean;
  received: number;
  engineBytes: number;
  modelBytes: number;
  memoryBytes: number | null;
  recommended: boolean;
  model: string;
};

function size(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

export function LocalAiSettings({ zh }: { zh: boolean }) {
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const t = (cn: string, en: string) => zh ? cn : en;
  const native = isTauri();
  const polling = busy || Boolean(status?.downloading);
  const locked = busy || Boolean(status?.downloading);

  useEffect(() => {
    if (!native) return;
    let active = true;
    async function refresh() {
      try {
        const next = await invoke<Status>("local_ai_status");
        if (active) setStatus(next);
      } catch (reason) {
        if (active) setError(String(reason));
      }
    }
    void refresh();
    const timer = polling ? window.setInterval(() => void refresh(), 500) : undefined;
    return () => { active = false; window.clearInterval(timer); };
  }, [native, polling]);

  async function action(name: "download" | "configure" | "delete", args?: { enable: boolean } | { target: DownloadTarget }) {
    setBusy(true);
    setConfirmDelete(false);
    setError("");
    try {
      await invoke("local_ai_" + name, args);
    } catch (reason) {
      if (String(reason) !== "Download cancelled") setError(String(reason));
    } finally {
      try {
        setStatus(await invoke<Status>("local_ai_status"));
      } catch (reason) {
        setError(String(reason));
      }
      setBusy(false);
    }
  }

  function progress(target: DownloadTarget, total: number) {
    if (status?.downloading !== target) return null;
    const percent = Math.min(100, Math.floor(status.received / total * 100));
    const label = target === "engine" ? t("llama.cpp 下载进度", "llama.cpp download progress") : t("模型下载进度", "Model download progress");
    return <div className="local-model-progress">
      <div className="local-model-progress-info">
        <span>{status.cancelling ? t("正在取消…", "Cancelling…")
          : percent === 100 ? t("正在校验并安装…", "Verifying and installing…")
            : t("正在下载", "Downloading")}</span>
        <span>{size(status.received)} / {size(total)} · {percent}%</span>
      </div>
      <progress aria-label={label} value={status.received} max={total} />
      <button type="button" disabled={status.cancelling}
        onClick={() => void invoke("local_ai_cancel").catch(reason => setError(String(reason)))}>
        {t("取消下载", "Cancel download")}
      </button>
    </div>;
  }

  const needsEngine = status?.supported && !status.engineInstalled;

  return <div className="local-model-settings">
    {!native && <p>{t("请在桌面应用中管理模型。", "Open the desktop app to manage models.")}</p>}
    {native && !status && !error && <p role="status">{t("正在检测设备…", "Checking this device…")}</p>}
    {status && !status.supported && <p>{t("当前系统或芯片架构暂不支持内置模型。", "Local models are unavailable for this system or architecture.")}</p>}
    {status?.supported && <>
      {needsEngine && <p role="status" className="local-model-callout">
        {t("请先下载前置工具 llama.cpp，安装完成后即可下载模型。", "Download llama.cpp first. Once installed, you can download the model.")}
      </p>}
      <section className="local-model-card" aria-label={t("前置工具", "Required runtime")}>
        <div className="local-model-card-top">
          <div>
            <div className="local-model-overline">{t("前置工具", "Required runtime")}</div>
            <h2>llama.cpp</h2>
            <p>{status.engineVersion} · {size(status.engineBytes)}</p>
          </div>
          <span className="local-model-badge" data-ready={status.engineInstalled}>
            {status.engineInstalled ? t("已安装", "Installed") : t("未安装", "Not installed")}
          </span>
        </div>
        {!status.engineInstalled && status.downloading !== "engine" &&
          <button type="button" className="local-model-primary" disabled={locked}
            onClick={() => void action("download", { target: "engine" })}>{t("下载 llama.cpp", "Download llama.cpp")}</button>}
        {progress("engine", status.engineBytes)}
      </section>
      <section className="local-model-card" aria-label={t("模型库", "Model library")}>
        <div className="local-model-card-top">
          <div>
            <div className="local-model-overline">{t("模型库", "Model library")}</div>
            <h2>{status.model}</h2>
            <p>{size(status.modelBytes)} · {t("本机运行", "Runs on this device")}</p>
          </div>
          <span className="local-model-badge" data-ready={status.enabled}>
            {status.enabled ? t("已启用", "Enabled")
              : needsEngine ? t("等待前置工具", "Requires runtime")
                : status.installed ? t("已停用", "Disabled") : t("未下载", "Not downloaded")}
          </span>
        </div>
        <p>{status.memoryBytes !== null && <>{(status.memoryBytes / 1024 ** 3).toFixed(0)} GiB {t("本机内存", "device RAM")} · </>}
          {status.recommended ? t("符合 8 GiB 内存建议", "Meets the 8 GiB RAM recommendation") : t("建议至少 8 GiB 内存", "At least 8 GiB RAM recommended")}</p>
        <div className="model-actions">
          {status.downloading === "model" ? null : status.installed ? <>
            <button type="button" disabled={locked || needsEngine} onClick={() => void action("configure", { enable: !status.enabled })}>
              {status.enabled ? t("停用", "Disable") : t("启用", "Enable")}
            </button>
            {!confirmDelete && <button type="button" disabled={locked} onClick={() => setConfirmDelete(true)}>{t("删除模型…", "Delete model…")}</button>}
          </> : <button type="button" className="local-model-primary" disabled={locked || needsEngine}
            onClick={() => void action("download", { target: "model" })}>{t("下载模型并启用", "Download and enable model")}</button>}
          {confirmDelete && <>
            <button type="button" disabled={locked} onClick={() => void action("delete")}>{t("确认删除模型", "Confirm model removal")}</button>
            <button type="button" onClick={() => setConfirmDelete(false)}>{t("取消", "Cancel")}</button>
          </>}
        </div>
        {progress("model", status.modelBytes)}
      </section>
    </>}
    {error && <p role="alert" className="local-model-callout">{error}</p>}
    {status?.supported && <TitlePromptSettings zh={zh} />}
    <section className="local-model-usage">
      <h2>{t("使用内置模型的功能", "Features that use the local model")}</h2>
      <ul>
        <li>{t("A 股选股 · 自然语言生成筛选条件草稿", "A-share selection · Draft screening conditions")}</li>
        <li>{t("任务管理 · 自然语言生成定时计划草稿", "Task manager · Draft task schedules")}</li>
        <li>{t("Agent 工作台 · 为新研究生成标题", "Agent workspace · Generate titles for new research")}</li>
        <li>{t("微信发送 · 从任务报告提取摘要", "WeChat delivery · Extract a task report summary")}</li>
      </ul>
      <p>{t("微信摘要在本机提取，模型不可用时发送报告前 1,400 字。", "WeChat summaries are extracted locally. If the model is unavailable, the first 1,400 characters are sent.")}</p>
      <p>{t("模型不可用或已停用时，草稿使用对应的云端模型，也可以手动填写。", "If the model is unavailable or disabled, drafting uses the configured cloud model. You can also fill out forms manually.")}</p>
    </section>
  </div>;
}


type TitlePromptConfig = { prompt: string; defaultPrompt: string; maxChars: number };

function TitlePromptSettings({ zh }: { zh: boolean }) {
  const t = (cn: string, en: string) => zh ? cn : en;
  const [config, setConfig] = useState<TitlePromptConfig>();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void invoke<TitlePromptConfig>("research_title_prompt_settings").then(value => {
      if (!active) return;
      setConfig(value);
      setDraft(value.prompt);
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, []);

  const trimmed = draft.trim();
  const count = Array.from(trimmed).length;
  const label = t("研究标题提示词", "Research title prompt");

  async function save() {
    if (!config || saving || !count || count > config.maxChars || trimmed === config.prompt) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const prompt = await invoke<string>("research_save_title_prompt", { prompt: trimmed });
      setConfig({ ...config, prompt });
      setDraft(prompt);
      setSaved(true);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="local-model-card local-model-title-prompt">
      <summary>{label}</summary>
      <div className="settings-prompt-editor">
        <p>{t("用于新建研究。可调整标题风格；应用会自动加入原问题、语言和输出格式要求。", "Used for new research. Edit the title style. The app adds the original question, language and output format.")}</p>
        {config && <>
          <textarea aria-label={label} value={draft} disabled={saving} onChange={event => { setDraft(event.target.value); setSaved(false); }} />
          <p>{count} / {config.maxChars}</p>
          <div className="model-actions">
            <button type="button" disabled={saving || draft === config.defaultPrompt} onClick={() => { setDraft(config.defaultPrompt); setSaved(false); }}>
              {t("恢复默认", "Restore default")}
            </button>
            <button type="button" className="local-model-primary" disabled={saving || !count || count > config.maxChars || trimmed === config.prompt}
              onClick={() => void save()}>{t("保存提示词", "Save prompt")}</button>
          </div>
        </>}
        {!config && !error && <p>{t("正在读取提示词…", "Loading prompt…")}</p>}
        {saved && <p role="status">{t("已保存，下次新建研究时生效。", "Saved. Applies to new research.")}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  );
}
