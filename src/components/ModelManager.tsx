import { Select } from "./Select";
import { useEffect, useState, type FormEvent } from "react";
import { modelProviders, type ModelProfile, type ModelProfileDraft } from "../services/analysis/ModelProviderService";
import { useI18n } from "../services/i18n/useI18n";
import { ConfirmDialog } from "./Popover";

export function ModelManager({ onChanged }: { onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<ModelProfileDraft | null>(null);
  const [deleting, setDeleting] = useState<ModelProfile | null>(null);
  useEffect(() => {
    let disposed = false;
    modelProviders.list().then((rows) => { if (!disposed) setProfiles(rows); })
      .catch((e: unknown) => { if (!disposed) setError(String(e)); })
      .finally(() => { if (!disposed) setLoading(false); });
    return () => { disposed = true; };
  }, []);

  async function mutate(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setDraft(null);
      setDeleting(null);
      setProfiles(await modelProviders.list());
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // A failed keychain cleanup may follow a successful database deletion.
      try { setProfiles(await modelProviders.list()); await onChanged(); } catch { /* Keep the visible list. */ }
    } finally { setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft && !busy) void mutate(() => modelProviders.save(draft));
  }
  return <div className="model-manager" aria-busy={busy || loading}>
    <button type="button" className="settings-btn" disabled={busy || loading} onClick={() => {
      setError(""); setDraft({ name: "DeepSeek", provider: "deepseek", model: "", apiKey: "" });
    }}>{t("models.add")}</button>
    {loading ? <p>{t("models.loading")}</p> : profiles.length === 0 ? <p>{t("models.empty")}</p> :
      <ul className="model-profile-list">{profiles.map((profile) => <li key={profile.id} className="model-profile-row">
        <div><strong>{profile.name}</strong> {profile.active && <span className="model-active">{t("models.active")}</span>}
          <p>DeepSeek · {profile.model} · {t(profile.keyConfigured ? "models.keySaved" : "models.keyMissing")}</p></div>
        <div className="settings-actions-row">
          {!profile.active && <button type="button" className="settings-btn" disabled={busy} onClick={() => void mutate(() => modelProviders.activate(profile.id))}>{t("models.use")}</button>}
          <button type="button" className="settings-btn" disabled={busy} onClick={() => { setError(""); setDraft({ id: profile.id, name: profile.name, provider: profile.provider, model: profile.model, apiKey: "" }); }}>{t("models.edit")}</button>
          <button type="button" className="settings-btn" disabled={busy} onClick={() => setDeleting(profile)}>{t("models.delete")}</button>
        </div>
      </li>)}</ul>}
    {draft && <form className="model-profile-form" onSubmit={submit}>
      <h2>{t(draft.id ? "models.editTitle" : "models.addTitle")}</h2>
      <label>{t("models.provider")}<Select value="deepseek" disabled><option value="deepseek">DeepSeek</option></Select></label>
      <label>{t("models.name")}<input autoFocus required maxLength={80} value={draft.name} disabled={busy} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>{t("models.model")}<input required maxLength={120} value={draft.model} disabled={busy} onChange={(e) => setDraft({ ...draft, model: e.target.value })} /></label>
      <label>{t("models.key")}<input type="password" autoComplete="new-password" required={!draft.id} value={draft.apiKey ?? ""} disabled={busy} placeholder={profiles.some((p) => p.id === draft.id && p.keyConfigured) ? t("models.keyHint") : "sk-…"} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} /></label>
      <div className="settings-actions-row"><button type="submit" className="settings-btn" disabled={busy || !draft.name.trim() || !draft.model.trim() || (!draft.id && !draft.apiKey?.trim())}>{t(busy ? "models.busy" : "models.save")}</button>
        <button type="button" className="settings-btn" disabled={busy} onClick={() => setDraft(null)}>{t("models.cancel")}</button></div>
    </form>}
    {error && <p role="alert" className="model-error">{error}</p>}
    <ConfirmDialog open={deleting !== null} title={t("models.deleteTitle")} message={t("models.deleteMessage", { name: deleting?.name ?? "" })} confirmText={t("models.delete")} destructive disabled={busy} onCancel={() => { if (!busy) setDeleting(null); }} onConfirm={() => { if (deleting) void mutate(() => modelProviders.remove(deleting.id)); }} />
  </div>;
}
