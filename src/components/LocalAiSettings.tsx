import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import "./localAiSettings.css";

type DownloadTarget = "engine" | "model";
const modelProfiles = {
  "qwen3.5-0.8b": ["入门 · 适合短标题", "Entry · Best for short titles"],
  "qwen3.5-2b": ["轻量 · 日常标题和短摘要", "Light · Titles and short summaries"],
  "qwen3.5-4b": ["均衡 · 适合摘要和报告识别", "Balanced · Summaries and report recognition"],
  "qwen3.5-9b": ["进阶 · 适合更复杂的文本，推理较慢", "Advanced · More complex text, slower inference"],
} as const;

type ModelId = keyof typeof modelProfiles;
type Model = {
  id: ModelId;
  name: string;
  bytes: number;
  recommendedRamGib: number;
  installed: boolean;
};
type Status = {
  supported: boolean;
  engineInstalled: boolean;
  engineVersion: string;
  downloading: DownloadTarget | null;
  downloadingModelId: ModelId | null;
  cancelling: boolean;
  received: number;
  engineBytes: number;
  memoryBytes: number | null;
  architecture: string;
  backend: "Metal" | "CPU";
  recommendedModelId: ModelId | null;
  activeModelId: ModelId | null;
  models: Model[];
};

function size(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

export function LocalAiSettings({ zh }: { zh: boolean }) {
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ModelId | null>(null);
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

  async function action(name: "download" | "configure" | "delete", args: { modelId: ModelId | null } | { target: DownloadTarget; modelId?: ModelId }) {
    setBusy(true);
    setConfirmDelete(null);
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
      <section className="local-model-library" aria-labelledby="local-model-library-title">
        <h2 id="local-model-library-title">{t("模型库", "Model library")}</h2>
        <p className="local-model-device">
          {status.backend} · {status.architecture}
          {status.memoryBytes !== null
            ? ` · ${(status.memoryBytes / 1024 ** 3).toFixed(0)} GiB ${t("本机内存", "RAM")}`
            : ` · ${t("无法读取内存", "RAM unavailable")}`}
          {status.memoryBytes !== null && !status.recommendedModelId && ` · ${t("低于所有模型的内存建议", "Below the suggested RAM for these models")}`}
        </p>
        <div className="local-model-models">
          {status.models.map(model => {
            const active = status.activeModelId === model.id;
            const downloading = status.downloadingModelId === model.id;
            const recommended = status.recommendedModelId === model.id;
            const lowRam = status.memoryBytes !== null && status.memoryBytes < model.recommendedRamGib * 1024 ** 3;
            const profile = modelProfiles[model.id];
            return <section className="local-model-card" aria-label={model.name} key={model.id}>
              <div className="local-model-card-top">
                <div>
                  <h3>{model.name}</h3>
                  <p>{size(model.bytes)} · {t("建议内存", "Suggested RAM")} {model.recommendedRamGib} GiB</p>
                </div>
                <div className="local-model-model-badges">
                  {recommended && <span className="local-model-badge" data-ready="true">{t("本机推荐", "Recommended for this device")}</span>}
                  {lowRam && <span className="local-model-badge">{t("低于内存建议", "Below suggested RAM")}</span>}
                  <span className="local-model-badge" data-ready={active}>
                    {active ? t("当前模型", "Active") : model.installed ? t("已下载", "Downloaded") : t("未下载", "Not downloaded")}
                  </span>
                </div>
              </div>
              {profile && <p>{profile[zh ? 0 : 1]}</p>}
              {!downloading && <div className="model-actions">
                {model.installed ? <>
                  <button type="button" disabled={locked || needsEngine}
                    onClick={() => void action("configure", { modelId: active ? null : model.id })}>
                    {active ? t("停用", "Disable") : status.activeModelId ? t("切换到此模型", "Switch to this model") : t("启用模型", "Enable model")}
                  </button>
                  {confirmDelete === model.id ? <>
                    <button type="button" disabled={locked} onClick={() => void action("delete", { modelId: model.id })}>
                      {t("确认删除模型", "Confirm model removal")}
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)}>{t("取消", "Cancel")}</button>
                  </> : <button type="button" disabled={locked} onClick={() => setConfirmDelete(model.id)}>
                    {t("删除模型…", "Delete model…")}
                  </button>}
                </> : <button type="button" className="local-model-primary" disabled={locked || needsEngine}
                    onClick={() => void action("download", { target: "model", modelId: model.id })}>
                  {t("下载模型", "Download model")}
                </button>}
              </div>}
              {downloading && progress("model", model.bytes)}
            </section>;
          })}
        </div>
      </section>
    </>}
    {error && <p role="alert" className="local-model-callout">{error}</p>}
    <section className="local-model-usage">
      <h2>{t("使用内置模型的功能", "Features that use the local model")}</h2>
      <ul>
        <li>{t("Agent 工作台 · 为新研究生成标题", "Agent workspace · Generate titles for new research")}</li>
        <li>{t("Agent 工作台 · 识别格式异常响应中的最终报告", "Agent workspace · Identify the final report in an irregular response")}</li>
        <li>{t("微信发送 · 从任务报告提取摘要", "WeChat delivery · Extract a task report summary")}</li>
      </ul>
      <p>{t("研究标题、微信研究摘要、筛选条件草稿和定时计划草稿可在「模型应用」中选择使用内置模型。", "Choose the local source for research titles, WeChat summaries, screening drafts and schedule drafts in Model applications.")}</p>
    </section>
  </div>;
}
