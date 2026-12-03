import { useEffect, useState } from "react";
import {
  checkDesktopUpdate, downloadDesktopUpdate, installDesktopUpdate, loadDesktopUpdateInfo, useDesktopUpdate
} from "../services/updates/desktopUpdater";

export function AppUpdateSettings({ zh, researchRunning }: { zh: boolean; researchRunning: boolean }) {
  const [info, setInfo] = useState<{ enabled: boolean; version: string }>();
  const update = useDesktopUpdate();
  const label = (cn: string, en: string) => zh ? cn : en;
  useEffect(() => { void loadDesktopUpdateInfo().then(setInfo); }, []);
  const current = update.phase === "current";
  const ready = update.phase === "ready" || update.phase === "installed";
  const progress = update.total && update.received !== undefined ? Math.min(100, Math.floor(100 * update.received / update.total)) : undefined;
  const checkable = ["idle", "checking", "error", "current"].includes(update.phase);
  return <div className="settings-row app-update-settings">
    <div>
      <b>{label("当前版本", "Current version")} {info?.version || "—"}</b>
      {!info?.enabled && <p>{label("应用内更新适用于已配置签名的桌面发行版。", "In-app updates are available in signed desktop releases.")}</p>}
      {current && <p role="status">{label("已是最新版本。", "You’re on the latest version.")}</p>}
      {update.version && <p>{label("新版本", "New version")} {update.version}</p>}
      {update.notes && <details><summary>{label("更新说明", "Release notes")}</summary><p className="app-update-notes">{update.notes}</p></details>}
      {update.phase === "downloading" && <p role="status">{label("正在下载并校验", "Downloading and verifying")} {progress === undefined ? "" : `${progress}%`}</p>}
      {update.phase === "installing" && <p role="status">{label("正在安装…", "Installing…")}</p>}
      {ready && <p>{researchRunning ? label("有研究或分析正在运行，完成后可安装更新。", "Wait for active research or analysis before updating.")
        : label("安装前请保存当前操作。应用将重启。", "Save your work before installing. The app will restart.")}</p>}
      {update.error && <details><summary>{label("更新操作失败，查看详情", "Update failed. Show details")}</summary><p className="app-update-notes">{update.error}</p></details>}
    </div>
    {checkable && <button className="secondary-btn" disabled={!info?.enabled || update.phase === "checking"} onClick={() => void checkDesktopUpdate()}>{update.phase === "checking" ? label("正在检查…", "Checking…") : label("检查更新", "Check for updates")}</button>}
    {update.phase === "available" && <button className="primary-btn" onClick={() => void downloadDesktopUpdate()}>{label("下载更新", "Download update")}</button>}
    {ready && <button className="primary-btn" disabled={researchRunning} onClick={() => void installDesktopUpdate()}>{update.phase === "installed" ? label("重新启动", "Restart") : label("安装并重启", "Install and restart")}</button>}
  </div>;
}
