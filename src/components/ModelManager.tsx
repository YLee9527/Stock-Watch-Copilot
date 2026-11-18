import { Select } from "./Select";
import { useEffect, useState, type FormEvent } from "react";
import { modelProviders, type ChatgptModel, type ModelProfile, type ModelProfileDraft } from "../services/analysis/ModelProviderService";
import { useI18n } from "../services/i18n/useI18n";
import { ConfirmDialog } from "./Popover";

export function ModelManager({ onChanged }: { onChanged: () => Promise<void> }) {
  const { t, language } = useI18n();
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<ModelProfileDraft | null>(null);
  const [deleting, setDeleting] = useState<ModelProfile | null>(null);
  const [activating, setActivating] = useState<ModelProfile | null>(null);
  const [chatgptAccount, setChatgptAccount] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<ChatgptModel[]>([]);
  const [notice, setNotice] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [submittingCallback, setSubmittingCallback] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState("");
  useEffect(() => {
    let disposed = false;
    modelProviders.list().then((rows) => { if (!disposed) setProfiles(rows); })
      .catch((e: unknown) => { if (!disposed) setError(String(e)); })
      .finally(() => { if (!disposed) setLoading(false); });
    modelProviders.chatgptConnection().then(account => { if (!disposed) setChatgptAccount(account); })
      .catch((e: unknown) => { if (!disposed) setError(String(e)); });
    return () => { disposed = true; };
  }, []);

  async function mutate(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setDraft(null);
      setDeleting(null);
      setActivating(null);
      setProfiles(await modelProviders.list());
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // A failed keychain cleanup may follow a successful database deletion.
      try { setProfiles(await modelProviders.list()); await onChanged(); } catch { /* Keep the visible list. */ }
    } finally { setBusy(false); }
  }
  async function chatgptAction(action: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try {
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function editChatgpt(profile?: ModelProfile) {
    const models = await modelProviders.chatgptModels();
    if (!models.length) throw new Error(l("账号没有可选模型。", "No models are available for this account."));
    setCatalog(models);
    setDraft({ id: profile?.id, name: profile?.name ?? "ChatGPT", provider: "chatgpt", model: profile?.model ?? models[0].id });
  }
  async function connectChatgpt() {
    setConnecting(true);
    try {
      await modelProviders.connectChatgpt();
      setChatgptAccount(await modelProviders.chatgptConnection());
      setProfiles(await modelProviders.list());
      await editChatgpt();
    } finally {
      setCallbackUrl("");
      setConnecting(false);
    }
  }
  async function submitCallback(event: FormEvent) {
    event.preventDefault();
    if (!connecting || !callbackUrl.trim() || submittingCallback) return;
    setSubmittingCallback(true);
    setError("");
    try {
      await modelProviders.submitChatgptCallback(callbackUrl.trim());
      setCallbackUrl("");
    } catch (e) {
      setError(String(e));
    } finally {
      setSubmittingCallback(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft && !busy) void mutate(() => modelProviders.save(draft));
  }
  return <div className="model-manager" aria-busy={busy || loading}>
    <p>{l("当前模型用于全应用的 AI 功能，包括内置研究组件和定时研究。已开始的请求不受切换影响。", "The current model applies to all AI features, including the built-in research runtime and scheduled research. In-flight requests are unchanged.")}</p>
    {profiles.some(profile => profile.active && profile.provider === "chatgpt") && <p>{l("公开研究启用 Web 能力后可使用 OpenAI 搜索，取决于所选模型和账号权限；私有研究不联网。", "Public research can use OpenAI search when the Web capability is enabled and the model and account support it. Private research does not use web tools.")}</p>}
    <div className="model-actions">
      <button type="button" className="secondary-btn" disabled={busy || loading} onClick={() => {
        setError(""); setDraft({ name: "DeepSeek", provider: "deepseek", model: "", apiKey: "" });
      }}>{l("添加 DeepSeek", "Add DeepSeek")}</button>
      {chatgptAccount
        ? <button type="button" className="secondary-btn" disabled={busy || loading} onClick={() => void chatgptAction(() => editChatgpt())}>{l("添加 ChatGPT 模型", "Add ChatGPT model")}</button>
        : <button type="button" className="settings-btn" disabled={busy || loading} onClick={() => void chatgptAction(connectChatgpt)}>{l("使用 ChatGPT 登录", "Continue with ChatGPT")}</button>}
    </div>
    {chatgptAccount && <section className="model-profile-row" aria-label={l("ChatGPT 账号", "ChatGPT account")}>
      <div><strong>{l("ChatGPT 账号", "ChatGPT account")}</strong><p>{chatgptAccount}</p></div>
      <div className="model-actions">
        <button type="button" className="secondary-btn" disabled={busy} onClick={() => void chatgptAction(connectChatgpt)}>{l("重新连接", "Reconnect")}</button>
        <button type="button" className="secondary-btn" disabled={busy} onClick={() => void chatgptAction(async () => {
          const revoked = await modelProviders.disconnectChatgpt();
          setChatgptAccount(null); setDraft(null); setCatalog([]);
          setProfiles(await modelProviders.list());
          await onChanged();
          setNotice(revoked ? l("已断开 ChatGPT。", "ChatGPT disconnected.") : l("已清除本机授权，但未确认远程撤销；可在 ChatGPT 设置中断开应用。", "Local credentials were cleared. Remote revocation was not confirmed; disconnect this app in ChatGPT settings."));
        })}>{l("断开连接", "Disconnect")}</button>
      </div>
    </section>}
    {connecting && <div className="model-profile-form">
      <p role="status">{l("请在浏览器完成授权。若浏览器打不开 127.0.0.1 页面，可在本次登录的 5 分钟内，把浏览器地址栏的完整地址粘贴到下方。地址含一次性授权码，请勿分享。", "Finish signing in in your browser. If it cannot open 127.0.0.1, paste the full address here within five minutes of starting sign-in. It contains a one-time code; do not share it.")}</p>
      <form className="model-callback-form" onSubmit={submitCallback}>
        <label>{l("浏览器回调地址", "Browser callback URL")}<input type="password" autoComplete="off" spellCheck={false} value={callbackUrl} onChange={e => setCallbackUrl(e.target.value)} /></label>
        <button type="submit" className="settings-btn" disabled={!callbackUrl.trim() || submittingCallback}>{l("完成登录", "Finish sign-in")}</button>
      </form>
    </div>}
    {loading ? <p>{t("models.loading")}</p> : profiles.length === 0 ? <p>{t("models.empty")}</p> :
      <ul className="model-profile-list">{profiles.map((profile) => <li key={profile.id} className="model-profile-row">
        <div><strong>{profile.name}</strong> {profile.active && <span className="model-active">{t("models.active")}</span>}
          <p>{profile.provider === "chatgpt" ? "ChatGPT" : "DeepSeek"} · {profile.model} · {profile.provider === "chatgpt" ? (profile.keyConfigured ? l("已授权", "Authorized") : l("未连接", "Disconnected")) : t(profile.keyConfigured ? "models.keySaved" : "models.keyMissing")}</p></div>
        <div className="model-actions">
          {!profile.active && <button type="button" className="settings-btn" disabled={busy || (profile.provider === "chatgpt" && !profile.keyConfigured)} onClick={() => profile.provider === "chatgpt" ? setActivating(profile) : void mutate(() => modelProviders.activate(profile.id))}>{t("models.use")}</button>}
          <button type="button" className="secondary-btn" disabled={busy} onClick={() => {
            if (profile.provider === "chatgpt") { void chatgptAction(() => editChatgpt(profile)); return; }
            setError(""); setDraft({ id: profile.id, name: profile.name, provider: profile.provider, model: profile.model, apiKey: "" });
          }}>{t("models.edit")}</button>
          <button type="button" className="secondary-btn" disabled={busy} onClick={() => setDeleting(profile)}>{t("models.delete")}</button>
        </div>
      </li>)}</ul>}
    {draft && <form className="model-profile-form" onSubmit={submit}>
      <h2>{t(draft.id ? "models.editTitle" : "models.addTitle")}</h2>
      <label>{t("models.provider")}<Select value={draft.provider} disabled><option value="deepseek">DeepSeek</option><option value="chatgpt">ChatGPT</option></Select></label>
      <label>{t("models.name")}<input autoFocus required maxLength={80} value={draft.name} disabled={busy} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      {draft.provider === "chatgpt" ? <>
        <label>{t("models.model")}<Select value={draft.model} disabled={busy} onChange={e => setDraft({ ...draft, model: e.target.value })}>
          {!catalog.some(model => model.id === draft.model) && <option value={draft.model} disabled>{draft.model} · {l("账号当前不可用", "Unavailable to this account")}</option>}
          {catalog.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
        </Select></label>
        <button type="button" className="secondary-btn model-inline-action" disabled={busy || !catalog.some(model => model.id === draft.model)} onClick={() => void chatgptAction(async () => {
          await modelProviders.testChatgpt(draft.model);
          setNotice(l("模型响应成功。此测试不发送股票数据。", "Model responded successfully. No stock data was sent."));
        })}>{l("测试连接", "Test connection")}</button>
      </> : <>
        <label>{t("models.model")}<input required maxLength={120} value={draft.model} disabled={busy} onChange={(e) => setDraft({ ...draft, model: e.target.value })} /></label>
        <label>{t("models.key")}<input type="password" autoComplete="new-password" required={!draft.id} value={draft.apiKey ?? ""} disabled={busy} placeholder={profiles.some((p) => p.id === draft.id && p.keyConfigured) ? t("models.keyHint") : "sk-…"} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} /></label>
      </>}
      <div className="settings-actions-row"><button type="submit" className="settings-btn" disabled={busy || !draft.name.trim() || !draft.model.trim() || (draft.provider === "chatgpt" ? !catalog.some(model => model.id === draft.model) : !draft.id && !draft.apiKey?.trim())}>{t(busy ? "models.busy" : "models.save")}</button>
        <button type="button" className="secondary-btn" disabled={busy} onClick={() => setDraft(null)}>{t("models.cancel")}</button></div>
    </form>}
    {error && <p role="alert" className="model-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <ConfirmDialog open={activating !== null} title={l(`全局切换到 ${activating?.model ?? "ChatGPT"}`, `Switch all AI features to ${activating?.model ?? "ChatGPT"}`)} message={l("切换后，新的 AI 分析和研究（包括自动任务）会把输入发送给 OpenAI，可能包含已授权的计划价、持仓或成交记录，并占用 ChatGPT 套餐用量。当前运行不受影响。", "New AI analysis and research, including scheduled tasks, will send input to OpenAI. This may include authorized planned prices, positions or trades and will use your ChatGPT plan. In-flight requests are unchanged.")} confirmText={t("models.use")} destructive={false} disabled={busy} onCancel={() => setActivating(null)} onConfirm={() => { if (activating) void mutate(() => modelProviders.activate(activating.id, true)); }} />
    <ConfirmDialog open={deleting !== null} title={t("models.deleteTitle")} message={deleting?.provider === "chatgpt" ? l("仅删除此模型配置，保留 ChatGPT 授权。删除当前项后需重新选择模型，不会自动切换。", "This only removes the model profile, not ChatGPT authorization. Removing the active profile does not select a fallback.") : t("models.deleteMessage", { name: deleting?.name ?? "" })} confirmText={t("models.delete")} destructive disabled={busy} onCancel={() => { if (!busy) setDeleting(null); }} onConfirm={() => { if (deleting) void mutate(() => modelProviders.remove(deleting.id)); }} />
  </div>;
}
