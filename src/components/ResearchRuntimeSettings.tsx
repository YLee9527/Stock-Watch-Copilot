import { useEffect, useState } from "react";
import { researchRuntime, type ResearchRuntimeStatus } from "../services/analysis/ResearchRuntimeService";
import { useI18n } from "../services/i18n/useI18n";
import type { TranslationKey } from "../services/i18n/I18nService";

const phaseLabels: Partial<Record<ResearchRuntimeStatus["phase"], TranslationKey>> = {
  checking: "runtime.checking", downloading: "runtime.downloading", verifying: "runtime.verifying", installing: "runtime.installing"
};
export function ResearchRuntimeSettings() {
  const { t } = useI18n();
  const [status, setStatus] = useState<ResearchRuntimeStatus | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await researchRuntime.status();
        if (!stopped) setStatus(next);
      } catch (e) { if (!stopped) setError(String(e)); }
      if (!stopped) timer = setTimeout(() => void poll(), 1500);
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  async function act(action: () => Promise<unknown>) {
    setSubmitting(true); setError("");
    try { await action(); setStatus(await researchRuntime.status()); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSubmitting(false); }
  }
  const busy = submitting || Boolean(status?.busy);
  const phaseLabel = status && phaseLabels[status.phase];
  const label = !status ? "runtime.loading" : !status.supported ? "runtime.unsupported" : phaseLabel
    ?? (status.ready ? "runtime.ready" : status.installedVersion ? "runtime.updateRequired" : "runtime.missing");
  const percent = status?.totalBytes ? Math.min(100, Math.round(status.downloadedBytes / status.totalBytes * 100)) : null;
  const mb = (value: number) => (value / 1024 / 1024).toFixed(1);
  return <div className="research-runtime-settings" aria-busy={busy}>
    <p role="status" aria-live="polite">{t(label)}</p>
    {status && <dl className="runtime-versions">
      <div><dt>{t("runtime.installedVersion")}</dt><dd>{status.installedVersion ?? t("runtime.notInstalled")}</dd></div>
      <div><dt>{t("runtime.supportedVersion")}</dt><dd>{status.supportedVersion}</dd></div>
      {status.latestVersion && <div><dt>{t("runtime.latestVersion")}</dt><dd>{status.latestVersion}</dd></div>}
    </dl>}
    {status?.latestVersion && status.latestVersion !== status.supportedVersion && <p>{t("runtime.upstreamUnsupported")}</p>}
    {status?.installing && <div className="runtime-progress">
      <progress aria-label={t("runtime.progress")} max={100} value={percent ?? undefined} />
      {status.phase === "downloading" && <span>{mb(status.downloadedBytes)} MB{status.totalBytes ? ` / ${mb(status.totalBytes)} MB (${percent}%)` : ""}</span>}
    </div>}
    <div className="settings-actions-row">
      <button type="button" className="settings-btn" disabled={busy || !status?.supported} onClick={() => void act(researchRuntime.install)}>
        {t(!status?.installedVersion ? "runtime.download" : status.ready ? "runtime.reinstall" : "runtime.update")}
      </button>
      <button type="button" className="settings-btn" disabled={busy || !status?.supported} onClick={() => void act(researchRuntime.check)}>{t("runtime.checkUpdate")}</button>
      <button type="button" className="settings-btn" disabled={submitting} onClick={() => void act(researchRuntime.status)}>{t("runtime.refresh")}</button>
      {status?.installing && <button type="button" className="settings-btn" disabled={submitting} onClick={() => void act(researchRuntime.cancel)}>{t("runtime.cancel")}</button>}
    </div>
    {status?.busy && !status.installing && status.phase !== "checking" && <p>{t("runtime.inUse")}</p>}
    {(error || status?.error) && <p role="alert" className="model-error">{error || status?.error}</p>}
    <p className="runtime-note">{t("runtime.note")}</p>
  </div>;
}
