import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

type Status = {
  supported: boolean;
  installed: boolean;
  enabled: boolean;
  downloading: boolean;
  received: number;
  downloadBytes: number;
  memoryBytes: number | null;
  recommended: boolean;
  architecture: string;
  model: string;
};

export function LocalAiSettings({ zh }: { zh: boolean }) {
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const t = (cn: string, en: string) => zh ? cn : en;

  useEffect(() => {
    if (!isTauri()) return;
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
    const timer = busy || status?.downloading ? window.setInterval(() => void refresh(), 750) : undefined;
    return () => { active = false; window.clearInterval(timer); };
  }, [busy, status?.downloading]);

  async function action(name: "download" | "configure" | "delete", args?: { enable: boolean }) {
    setBusy(true);
    setConfirmDelete(false);
    setError("");
    try {
      await invoke("local_ai_" + name, args);
    } catch (reason) {
      setError(String(reason));
    } finally {
      try {
        setStatus(await invoke<Status>("local_ai_status"));
      } catch (reason) {
        setError(String(reason));
      }
      setBusy(false);
    }
  }

  return <div className="model-manager">
    <div className="settings-group">
      <h3>{t("使用内置 AI 的功能", "Features that use on-device AI")}</h3>
      <ul>
        <li>{t("A 股选股 · 自然语言生成筛选条件草稿", "A-share selection · Draft screening conditions")}</li>
        <li>{t("任务管理 · 自然语言生成定时计划草稿", "Task manager · Draft task schedules")}</li>
      </ul>
      <p>{t("未安装或已停用时，生成草稿使用对应的云端模型，也可手动填写。完整研究和选股核查仍使用云端模型。", "When uninstalled or disabled, drafting uses the corresponding cloud model. You can also edit fields directly. Full research and candidate review use cloud models.")}</p>
    </div>
    <div className="settings-group">
      <h3>{t("模型库", "Model library")}</h3>
      {!isTauri() && <p>{t("请在桌面应用中管理模型。", "Open the desktop app to manage models.")}</p>}
      {isTauri() && !status && !error && <p role="status">{t("正在检测设备…", "Checking this device…")}</p>}
      {status && !status.supported && <p>{t("当前系统或芯片架构暂不支持内置 AI。", "On-device AI is unavailable on this system or architecture.")}</p>}
      {status?.supported && <>
        <strong>{status.model}</strong>
        <p>{t("本机处理", "On-device processing")} · {t("下载约", "Download size")} {(status.downloadBytes / 1e9).toFixed(2)} GB
          {status.memoryBytes !== null && <> · {(status.memoryBytes / 1024 ** 3).toFixed(0)} GiB {t("内存", "RAM")}</>} · {status.architecture}</p>
        <p role="status">{status.installed
          ? status.enabled ? t("已安装 · 已启用", "Installed · Enabled") : t("已安装 · 已停用", "Installed · Disabled")
          : status.recommended ? t("符合 8 GiB 内存建议，等待下载", "Meets the 8 GiB RAM recommendation")
            : t("建议至少 8 GiB 内存，推理速度取决于设备。", "At least 8 GiB RAM recommended. Speed depends on the device.")}</p>
        {status.downloading && <progress aria-label={t("模型下载进度", "Model download progress")} value={status.received} max={status.downloadBytes} />}
        <div className="model-actions">
          {status.downloading ? <button type="button" onClick={() => void invoke("local_ai_cancel").catch(reason => setError(String(reason)))}>{t("取消下载", "Cancel download")}</button>
            : status.installed ? <>
              <button type="button" disabled={busy} onClick={() => void action("configure", { enable: !status.enabled })}>{status.enabled ? t("停用", "Disable") : t("启用", "Enable")}</button>
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>{t("删除…", "Delete…")}</button>
            </> : <button type="button" disabled={busy} onClick={() => void action("download")}>{t("下载并启用", "Download and enable")}</button>}
          {confirmDelete && <>
            <button type="button" disabled={busy} onClick={() => void action("delete")}>{t("确认删除模型和推理组件", "Confirm model and runtime removal")}</button>
            <button type="button" onClick={() => setConfirmDelete(false)}>{t("取消", "Cancel")}</button>
          </>}
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </div>;
}
