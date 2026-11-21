import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { ConfirmDialog } from "./Popover";
import { useI18n } from "../services/i18n/useI18n";
import type { UiPreferences } from "../services/preferences/UiPreferences";
import { backupErrorMessage } from "../services/storage/backupError";
import type { BackupCounts, BackupExportResult, BackupInspection, StorageOverview, StorageService } from "../services/storage/StorageService";
import "./dataStorageSettings.css";

type Props = {
  storage: StorageService;
  uiPreferences: UiPreferences;
  onImported: () => Promise<void>;
};
type PendingRestore = BackupInspection & { path: string };
type Operation = "export" | "inspect" | "restore";
type Notice = { text: string; error?: boolean };

const fileName = (path: string) => path.split(/[/\\]/).at(-1) || path;
const backupDate = (value: string) => new Date(/^\d+$/.test(value) ? Number(value) : value);

function backupTimestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function DataStorageSettings({ storage, uiPreferences, onImported }: Props) {
  const { t, language } = useI18n(uiPreferences);
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const native = isTauri();
  const [overview, setOverview] = useState<StorageOverview>();
  const [reading, setReading] = useState(false);
  const [overviewFailed, setOverviewFailed] = useState(false);
  const [operation, setOperation] = useState<Operation>();
  const [exported, setExported] = useState<BackupExportResult>();
  const [restoredPath, setRestoredPath] = useState<string>();
  const [pending, setPending] = useState<PendingRestore>();
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState<Notice>();

  const refresh = useCallback(async () => {
    setReading(true);
    setOverviewFailed(false);
    try {
      setOverview(await storage.loadStorageOverview());
    } catch {
      setOverviewFailed(true);
    } finally {
      setReading(false);
    }
  }, [storage]);

  useEffect(() => {
    if (native) void refresh();
  }, [native, refresh]);

  const number = new Intl.NumberFormat(language);
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const displayDate = (value: Date) => Number.isFinite(value.getTime()) ? date.format(value) : "—";
  const counts = overview?.counts;
  const databaseBytes = overview?.databaseBytes;
  const databaseSize = databaseBytes == null ? "—" : databaseBytes < 1024 * 1024
    ? `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(databaseBytes / 1024)} KiB`
    : `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(databaseBytes / (1024 * 1024))} MiB`;
  const summary: [string, number | undefined][] = [
    [t("settings.cards"), counts?.cards],
    [t("settings.lanes"), counts?.lanes],
    [l("交易记录", "Trades"), counts?.trades],
    [l("研究任务", "Research tasks"), counts?.researchTasks],
  ];
  const compare: [string, (counts: BackupCounts) => number][] = [
    [t("settings.lanes"), c => c.lanes],
    [t("settings.cards"), c => c.cards],
    [l("交易记录", "Trades"), c => c.trades],
    [l("提醒配置", "Alert rules"), c => c.alerts],
    [t("settings.alertEvents"), c => c.alertEvents],
    [l("复盘记录", "Review entries"), c => c.reviews],
    [l("个股和技术分析报告", "Stock and technical reports"), c => c.analysisReports + c.technicalAnalysisReports],
    [l("研究任务", "Research tasks"), c => c.researchTasks],
    [l("研究运行", "Research runs"), c => c.researchRuns],
    [l("选股历史", "Screening history"), c => c.selectionRuns],
    [l("选股条件草案", "Screening drafts"), c => c.conditionDrafts],
    [l("核查批次", "Review batches"), c => c.reviewBatches ?? 0],
    [l("观察协议", "Observation protocols"), c => c.studies ?? 0],
    [l("封存输入", "Sealed inputs"), c => c.studyInputs ?? 0],
    [t("settings.floatingWindows"), c => c.floatingWindows],
  ];

  function fail(error: unknown) {
    const message = backupErrorMessage(error, t("settings.backupFailed"));
    setNotice({ error: true, text: message === "backup file changed after inspection"
      ? l("备份文件在预览后发生变化。请重新选择文件并核对预览。", "The backup changed after preview. Select the file again and review the new preview.")
      : message });
  }

  async function exportBackup() {
    setOperation("export");
    setNotice(undefined);
    try {
      const path = await save({
        title: t("settings.exportBackup"),
        defaultPath: `stock-watch-copilot-backup-${backupTimestamp()}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      setExported(await storage.exportBackup(path, uiPreferences));
      setNotice({ text: t("settings.backupExported") });
    } catch (error) {
      fail(error);
    } finally {
      setOperation(undefined);
    }
  }

  async function inspectBackup() {
    setOperation("inspect");
    setNotice(undefined);
    try {
      const path = await open({
        title: t("settings.importBackup"),
        multiple: false,
        directory: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (typeof path !== "string") return;
      setPending(undefined);
      setPending({ ...await storage.inspectBackup(path), path });
    } catch (error) {
      fail(error);
    } finally {
      setOperation(undefined);
    }
  }

  async function restoreBackup() {
    if (!pending || operation) return;
    setOperation("restore");
    setNotice(undefined);
    try {
      const result = await storage.importBackup(pending.path, uiPreferences, pending.fingerprint);
      setPending(undefined);
      setRestoredPath(result.recoveryBackupPath);
      setNotice({ text: t("settings.backupImported") });
      void refresh();
      try {
        storage.saveUiPreferences(result.uiPreferences);
        await onImported();
      } catch {
        setNotice({ text: l("备份已导入，界面设置未能全部刷新。", "Backup imported, but some interface preferences could not be refreshed.") });
      }
    } catch (error) {
      fail(error);
      if (backupErrorMessage(error, "") === "backup file changed after inspection") setPending(undefined);
    } finally {
      setConfirm(false);
      setOperation(undefined);
    }
  }

  async function copyPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      setNotice({ text: l("路径已复制。", "Path copied.") });
    } catch {
      setNotice({ error: true, text: l("复制失败，你可以选中文字手动复制。", "Copy failed. Select and copy the path manually.") });
    }
  }

  const recoveryPath = restoredPath ?? overview?.latestRecovery?.path;
  const recoveryDate = overview?.latestRecovery?.path === recoveryPath ? overview?.latestRecovery?.createdAt : undefined;
  const busy = operation !== undefined;

  return <div className="storage-settings">
    <section className="storage-card" aria-labelledby="storage-overview-title">
      <div className="storage-card-heading">
        <h2 id="storage-overview-title">{l("本机数据概览", "Local data overview")}</h2>
        <button type="button" className="ghost-btn" onClick={() => void refresh()} disabled={!native || reading || busy}>
          {reading ? l("正在读取…", "Loading…") : l("刷新概览", "Refresh overview")}
        </button>
      </div>
      {overviewFailed && <p role="status">{l("暂时无法读取概览，可以重试。", "Could not read the overview. Try refreshing.")}</p>}
      {!native && <p>{l("在桌面应用中查看本机数据并管理备份。", "Open the desktop app to view local data and manage backups.")}</p>}
      <dl className="storage-metrics">
        {summary.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value == null ? "—" : number.format(value)}</dd></div>)}
      </dl>
      <dl className="storage-footprint">
        <div><dt>{l("数据库文件大小", "Database file size")}</dt><dd>{databaseSize}</dd></div>
        <div><dt>{l("行情缓存条目", "Cached quotes")}</dt><dd>{overview ? number.format(overview.quoteCacheCount) : "—"}</dd></div>
      </dl>
      {counts && <details className="storage-more">
        <summary>{l("更多本机数据", "More local data")}</summary>
        <dl className="storage-footprint">
          {compare.filter(([name]) => !summary.some(([label]) => label === name)).map(([name, value]) =>
            <div key={name}><dt>{name}</dt><dd>{number.format(value(counts))}</dd></div>)}
        </dl>
      </details>}
    </section>

    <section className="storage-card" aria-labelledby="storage-export-title">
      <div className="storage-card-heading">
        <h2 id="storage-export-title">{l("备份", "Backup")}</h2>
        <button type="button" className="solid-btn" disabled={!native || busy} onClick={() => void exportBackup()}>
          {operation === "export" ? t("settings.backupWorking") : t("settings.exportBackup")}
        </button>
      </div>
      <p>{l("保存自选、交易、提醒、分析、研究和可移植的设置，生成一个 JSON 文件。", "Save your watchlist, trades, alerts, analysis, research and portable settings to a JSON file.")}</p>
      <p>{t("settings.exportBackupDescription")}</p>
      {exported && <div className="storage-file">
        <div><strong>{fileName(exported.path)}</strong><span>{displayDate(backupDate(exported.preview.exportedAt))}</span></div>
        <button type="button" className="ghost-btn" onClick={() => void copyPath(exported.path)}>{l("复制路径", "Copy path")}</button>
        <span className="storage-file-path">{exported.path}</span>
      </div>}
    </section>

    <section className="storage-card" aria-labelledby="storage-restore-title">
      <div className="storage-card-heading">
        <h2 id="storage-restore-title">{l("恢复", "Restore")}</h2>
        <button type="button" className="ghost-btn" disabled={!native || busy} onClick={() => void inspectBackup()}>
          {operation === "inspect" ? l("正在校验…", "Validating…") : l("选择备份文件", "Choose backup file")}
        </button>
      </div>
      {!pending && <p>{l("选择文件后先校验并比对数据。确认恢复时会替换当前数据，并先保存一份本机恢复备份。", "Choose a file to validate it and compare it with your current data. Restoring first saves a local recovery backup, then replaces current data.")}</p>}
      {pending && <div className="storage-preview">
        <div className="storage-preview-heading">
          <h3>{l("备份预览", "Backup preview")}</h3>
          <strong>{fileName(pending.path)}</strong>
          <p>{displayDate(backupDate(pending.preview.exportedAt))} · {l("格式", "Format")} v{pending.preview.formatVersion} · {l("应用版本", "App version")} {pending.preview.sourceAppVersion}</p>
        </div>
        <table aria-label={l("恢复数据对比", "Restore data comparison")}>
          <thead><tr><th scope="col">{l("数据", "Data")}</th><th scope="col">{l("预览时本机", "Local at preview")}</th><th scope="col">{l("备份文件", "Backup file")}</th></tr></thead>
          <tbody>{compare.map(([name, count]) => {
            const current = count(pending.currentCounts);
            const incoming = count(pending.preview.counts);
            return <tr key={name}><th scope="row">{name}</th><td>{number.format(current)}</td>
              <td className={current === incoming ? undefined : "storage-count-changed"}>{number.format(incoming)}</td></tr>;
          })}</tbody>
        </table>
        <p className="storage-restore-impact">{l("恢复会替换当前数据。旧备份缺少的记录恢复为空，研究计划会暂停，未完成请求不会自动重发。", "Restoring replaces current data. Records absent from older backups restore empty. Research schedules pause and unfinished requests are not resent.")}</p>
        <div className="storage-preview-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => setPending(undefined)}>{t("dialog.cancel")}</button>
          <button type="button" className="solid-btn destructive" disabled={busy} onClick={() => setConfirm(true)}>{l("继续恢复", "Continue to restore")}</button>
        </div>
      </div>}
      {recoveryPath && <div className="storage-file">
        <div><strong>{l("最近的本机恢复备份", "Latest local recovery backup")}</strong>{recoveryDate != null && <span>{displayDate(new Date(recoveryDate))}</span>}</div>
        <button type="button" className="ghost-btn" onClick={() => void copyPath(recoveryPath)}>{l("复制路径", "Copy path")}</button>
        <span className="storage-file-path">{recoveryPath}</span>
      </div>}
    </section>
    {notice && <p className="storage-notice" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    <ConfirmDialog open={confirm} title={t("settings.importBackupConfirmTitle")} disabled={operation === "restore"}
      message={l("应用会先保存当前数据的恢复备份，然后用已预览的文件替换当前数据。", "The app will save a recovery backup of your current data, then replace it with the file you previewed.")}
      confirmText={operation === "restore" ? t("settings.backupWorking") : t("settings.importBackupConfirm")}
      onCancel={() => { if (operation !== "restore") setConfirm(false); }}
      onConfirm={() => void restoreBackup()} />
  </div>;
}
