import { Select } from "./Select";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { modelProviders, type ChatgptModel, type ModelAssignments, type ModelAvailability, type ModelProfile, type ModelProfileDraft, type ModelScope } from "../services/analysis/ModelProviderService";
import { useI18n } from "../services/i18n/useI18n";
import { ConfirmDialog } from "./Popover";

export function ModelManager({ onChanged }: { onChanged: () => Promise<void> }) {
  const { t, language } = useI18n();
  const l = (zh: string, en: string) => language === "zh-CN" ? zh : en;
  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [availability, setAvailability] = useState<ModelAvailability | null>(null);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const availabilityRequest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [loadingCatalogFor, setLoadingCatalogFor] = useState<string | null>(null);
  const catalogPending = useRef(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<ModelProfileDraft | null>(null);
  const [deleting, setDeleting] = useState<ModelProfile | null>(null);
  const [activating, setActivating] = useState<{ profile: ModelProfile; assignment?: { scope: ModelScope; profileId: string | null } } | null>(null);
  const [assignments, setAssignments] = useState<ModelAssignments>({});
  const [chatgptAccount, setChatgptAccount] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<ChatgptModel[]>([]);
  const [notice, setNotice] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [submittingCallback, setSubmittingCallback] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState("");
  const editor = useRef<HTMLDialogElement>(null);
  const editorTitleId = useId();
  const editorOpen = draft !== null;
  useEffect(() => {
    const dialog = editor.current;
    if (!editorOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [editorOpen]);
  useEffect(() => {
    let disposed = false;
    Promise.all([modelProviders.list(), modelProviders.assignments()]).then(([rows, routes]) => {
      if (!disposed) { setProfiles(rows); setAssignments(routes); }
    })
      .catch((e: unknown) => { if (!disposed) setError(String(e)); })
      .finally(() => { if (!disposed) setLoading(false); });
    modelProviders.chatgptConnection().then(account => { if (!disposed) setChatgptAccount(account); })
      .catch((e: unknown) => { if (!disposed) setError(String(e)); });
    return () => { disposed = true; };
  }, []);

  async function checkAvailability() {
    const request = ++availabilityRequest.current;
    setCheckingAvailability(true);
    setAvailabilityError("");
    try {
      const status = await modelProviders.availability();
      if (request === availabilityRequest.current) setAvailability(status);
    } catch (error) {
      if (request !== availabilityRequest.current) return;
      setAvailability(null);
      setAvailabilityError(String(error));
    } finally {
      if (request === availabilityRequest.current) setCheckingAvailability(false);
    }
  }

  useEffect(() => {
    if (!loading) void checkAvailability();
  }, [loading, profiles, assignments]);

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
      setAssignments(await modelProviders.assignments());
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
    if (catalogPending.current) return;
    catalogPending.current = true;
    setLoadingCatalogFor(profile?.id ?? "new");
    try {
      const models = await modelProviders.chatgptModels();
      if (!models.length) throw new Error(l("账号没有可选模型。", "No models are available for this account."));
      setCatalog(models);
      setDraft({ id: profile?.id, name: profile?.name ?? "ChatGPT", provider: "chatgpt", model: profile?.model ?? models[0].id });
    } finally {
      catalogPending.current = false;
      setLoadingCatalogFor(null);
    }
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
  const scopeLabels: Record<ModelScope, string> = {
    analysis: l("股票分析", "Stock analysis"),
    agent: l("Agent 工作台", "Agent workspace"),
    selection: l("A 股选股", "A-share selection"),
  };
  const descriptions: Record<ModelScope, string> = {
    analysis: l("用于普通个股分析和技术面 AI 解读。", "Used for stock analysis and AI interpretation of technical indicators."),
    agent: l("用于手动研究、追问、计划草案和定时研究。无模型行情快照不受影响。", "Used for manual research, follow-ups, schedule drafts and scheduled research. Model-free quote snapshots are unchanged."),
    selection: l("用于生成筛选条件草案和复核候选股；规则筛选和排序不调用模型。", "Used for filter drafts and candidate reviews. Rule-based filtering and ranking do not use a model."),
  };
  const availabilityMessages = {
    noModel: l("尚未选择模型", "No model is selected"),
    chatgptDisconnected: l("ChatGPT 授权不可用，请重新连接", "ChatGPT authorization is unavailable; reconnect the account"),
    missingKey: l("API Key 未配置或无法读取", "The API key is missing or could not be read"),
  };
  function scopeSelect(scope: ModelScope) {
    const inherited = profiles.find(profile => profile.active);
    const error = availabilityError || (availability?.[scope] ? availabilityMessages[availability[scope]] : "");
    const status = error ? `${l("不可用", "Unavailable")}：${error}` : l("可用", "Available");
    const descriptionId = `${editorTitleId}-${scope}-help`;
    return <div className="model-scope">
      <div className="model-scope-title">
        <span>{scopeLabels[scope]}</span>
        {!checkingAvailability && (availability || availabilityError) && <span className="model-scope-status" role="img" aria-label={status} title={status}>{error ? "❌" : "✅"}</span>}
      </div>
      <small className="model-scope-description" id={descriptionId}>{descriptions[scope]}</small>
      <Select aria-label={scopeLabels[scope]} aria-describedby={descriptionId} value={assignments[scope] ?? ""} disabled={busy || loading || checkingAvailability} onChange={event => {
        const id = event.target.value;
        const profile = id ? profiles.find(item => item.id === id) : inherited;
        if (profile?.provider === "chatgpt") setActivating({ profile, assignment: { scope, profileId: id || null } });
        else void mutate(() => modelProviders.assign(scope, id || null));
      }}>
        <option value="">{l("跟随全局默认", "Follow global default")}{inherited ? ` · ${inherited.model}` : ""}</option>
        {profiles.map(profile => <option key={profile.id} value={profile.id} disabled={!profile.keyConfigured}>{profile.name} · {profile.model}{!profile.keyConfigured ? l("（未授权）", " (not authorized)") : ""}</option>)}
      </Select>
    </div>;
  }
  const loadingLabel = <><span className="model-spinner" aria-hidden="true" />{l("加载模型中…", "Loading models…")}</>;
  function profileList(provider: ModelProfile["provider"]) {
    const items = profiles.filter(profile => profile.provider === provider);
    if (!items.length) return null;
    return <ul className="model-profile-list">{items.map(profile => <li key={profile.id} className="model-profile-row model-provider-item">
        <div><strong>{profile.name}</strong> {profile.active && <span className="model-active"><span aria-hidden="true">✓</span> {l("全局默认", "Global default")}</span>}
          <p>{profile.model} · {profile.provider === "chatgpt" ? (profile.keyConfigured ? l("已授权", "Authorized") : l("未连接", "Disconnected")) : t(profile.keyConfigured ? "models.keySaved" : "models.keyMissing")}</p></div>
        <div className="model-actions">
          {!profile.active && <button type="button" className="secondary-btn" disabled={busy || (profile.provider === "chatgpt" && !profile.keyConfigured)} onClick={() => profile.provider === "chatgpt" ? setActivating({ profile }) : void mutate(() => modelProviders.activate(profile.id))}>{l("设为全局默认", "Set global default")}</button>}
          <button type="button" className="secondary-btn model-progress-button" aria-busy={loadingCatalogFor === profile.id || undefined} disabled={busy} onClick={() => {
            if (profile.provider === "chatgpt") { void chatgptAction(() => editChatgpt(profile)); return; }
            setError(""); setDraft({ id: profile.id, name: profile.name, provider: profile.provider, model: profile.model, apiKey: "" });
          }}>{loadingCatalogFor === profile.id ? loadingLabel : t("models.edit")}</button>
          <button type="button" className="secondary-btn" disabled={busy || Object.values(assignments).includes(profile.id)} title={Object.values(assignments).includes(profile.id) ? l("请先更改引用此配置的模块", "Change the modules using this profile first") : undefined} onClick={() => setDeleting(profile)}>{t("models.delete")}</button>
        </div>
      </li>)}</ul>;
  }
  return <div className="model-manager" aria-busy={busy || loading}>
    <p>{l("未单独指定模型的模块使用全局默认。已开始的请求不受切换影响。", "Modules without an override use the global default. In-flight requests are unchanged.")}</p>
    {profiles.some(profile => profile.provider === "chatgpt" && (profile.active || Object.values(assignments).includes(profile.id))) && <p>{l("使用 ChatGPT 的公开研究可启用 OpenAI 搜索，取决于模型和账号权限；私有研究不使用联网工具。", "Public research using ChatGPT can enable OpenAI search when supported by the model and account. Private research does not use web tools.")}</p>}
    <section className="model-provider" aria-label="DeepSeek">
      <div className="model-profile-row model-provider-header">
        <div><strong>DeepSeek</strong></div>
        <button type="button" className="secondary-btn" disabled={busy || loading} onClick={() => {
          setError(""); setNotice(""); setDraft({ name: "DeepSeek", provider: "deepseek", model: "", apiKey: "" });
        }}>{l("添加模型", "Add model")}</button>
      </div>
      {profileList("deepseek")}
    </section>
    <section className="model-provider" aria-label="ChatGPT">
      <div className="model-profile-row model-provider-header">
        <div><strong>ChatGPT</strong><p>{chatgptAccount ?? l("账号未连接", "Account not connected")}</p></div>
        <div className="model-actions">
          {chatgptAccount ? <>
            <button type="button" className="secondary-btn model-progress-button" aria-busy={loadingCatalogFor === "new" || undefined} disabled={busy || loading} onClick={() => void chatgptAction(() => editChatgpt())}>{loadingCatalogFor === "new" ? loadingLabel : l("添加模型", "Add model")}</button>
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => void chatgptAction(connectChatgpt)}>{l("重新连接", "Reconnect")}</button>
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => void chatgptAction(async () => {
              const revoked = await modelProviders.disconnectChatgpt();
              setChatgptAccount(null); setDraft(null); setCatalog([]);
              setProfiles(await modelProviders.list());
              await onChanged();
              setNotice(revoked ? l("已断开 ChatGPT。", "ChatGPT disconnected.") : l("已清除本机授权，但未确认远程撤销；可在 ChatGPT 设置中断开应用。", "Local credentials were cleared. Remote revocation was not confirmed; disconnect this app in ChatGPT settings."));
            })}>{l("断开连接", "Disconnect")}</button>
          </> : <button type="button" className="settings-btn" disabled={busy || loading} onClick={() => void chatgptAction(connectChatgpt)}>{l("使用 ChatGPT 登录", "Continue with ChatGPT")}</button>}
        </div>
      </div>
      {profileList("chatgpt")}
    </section>
    {connecting && <div className="model-profile-form">
      <p role="status">{l("请在浏览器完成授权。若浏览器打不开 127.0.0.1 页面，可在本次登录的 5 分钟内，把浏览器地址栏的完整地址粘贴到下方。地址含一次性授权码，请勿分享。", "Finish signing in in your browser. If it cannot open 127.0.0.1, paste the full address here within five minutes of starting sign-in. It contains a one-time code; do not share it.")}</p>
      <form className="model-callback-form" onSubmit={submitCallback}>
        <label>{l("浏览器回调地址", "Browser callback URL")}<input type="password" autoComplete="off" spellCheck={false} value={callbackUrl} onChange={e => setCallbackUrl(e.target.value)} /></label>
        <button type="submit" className="settings-btn" disabled={!callbackUrl.trim() || submittingCallback}>{l("完成登录", "Finish sign-in")}</button>
      </form>
    </div>}
    {loading ? <p>{t("models.loading")}</p> : profiles.length === 0 && <p>{t("models.empty")}</p>}
    {!loading && <section className="model-profile-form" aria-label={l("模块模型", "Module models")}>
      <div className="model-module-header">
        <h2>{l("模块模型", "Module models")}</h2>
        <button type="button" className="secondary-btn" disabled={busy || checkingAvailability} title={l("检查模型配置与授权，不发送推理请求", "Checks model configuration and credentials without sending a model request")} onClick={() => void checkAvailability()}>
          {checkingAvailability ? l("检测中…", "Checking…") : t("settings.checkAiProvider")}
        </button>
      </div>
      {scopeSelect("analysis")}
      {scopeSelect("agent")}
      {scopeSelect("selection")}
    </section>}
    {draft && <dialog ref={editor} className="dialog model-editor" aria-labelledby={editorTitleId} onCancel={event => {
      event.preventDefault();
      if (!busy) setDraft(null);
    }}>
    <form className="model-profile-form" onSubmit={submit}>
      <h2 id={editorTitleId}>{t(draft.id ? "models.editTitle" : "models.addTitle")} · {draft.provider === "chatgpt" ? "ChatGPT" : "DeepSeek"}</h2>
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
      {error && <p role="alert" className="model-error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </form></dialog>}
    {!draft && error && <p role="alert" className="model-error">{error}</p>}
    {!draft && notice && <p role="status">{notice}</p>}
    <ConfirmDialog open={activating !== null} title={`${activating?.assignment ? scopeLabels[activating.assignment.scope] : l("全局默认", "Global default")} → ${activating?.profile.model ?? "ChatGPT"}`} message={l("切换后，使用此配置的新请求（包括继承此配置的模块）会把输入发送给 OpenAI，可能包含已授权的计划价、持仓或成交记录，并占用 ChatGPT 套餐用量。当前运行不受影响。", "New requests using or inheriting this setting will send input to OpenAI. This may include authorized planned prices, positions or trades and will use your ChatGPT plan. In-flight requests are unchanged.")} confirmText={l("确认切换", "Confirm switch")} destructive={false} disabled={busy} onCancel={() => setActivating(null)} onConfirm={() => {
      if (activating) void mutate(() => activating.assignment ? modelProviders.assign(activating.assignment.scope, activating.assignment.profileId, true) : modelProviders.activate(activating.profile.id, true));
    }} />
    <ConfirmDialog open={deleting !== null} title={t("models.deleteTitle")} message={deleting?.provider === "chatgpt" ? l("仅删除此模型配置，保留 ChatGPT 授权。删除当前项后需重新选择模型，不会自动切换。", "This only removes the model profile, not ChatGPT authorization. Removing the active profile does not select a fallback.") : t("models.deleteMessage", { name: deleting?.name ?? "" })} confirmText={t("models.delete")} destructive disabled={busy} onCancel={() => { if (!busy) setDeleting(null); }} onConfirm={() => { if (deleting) void mutate(() => modelProviders.remove(deleting.id)); }} />
  </div>;
}
