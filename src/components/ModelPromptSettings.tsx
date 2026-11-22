import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useId, useRef, useState } from "react";
import "./modelPromptSettings.css";

const labels = {
  stockAnalysis: ["股票 AI 分析", "Stock analysis"],
  technicalAnalysis: ["技术 AI 解读", "Technical analysis"],
  informationMarks: ["资讯影响标记", "News impact labels"],
  agentResearch: ["Agent 研究与追问", "Agent research and follow-ups"],
  selectionReview: ["选股候选核查", "Stock candidate review"],
  openAiSearch: ["OpenAI 联网检索", "OpenAI web search"],
  cloudSelectionDraft: ["筛选条件草稿", "Screening condition drafts"],
  cloudScheduleDraft: ["定时计划草稿", "Schedule drafts"],
  localTitle: ["研究标题", "Research title"],
  localResearchResponse: ["研究报告格式识别", "Research response recognition"],
  weixinSummary: ["微信研究摘要", "WeChat research summary"],
} as const;

type Feature = keyof typeof labels;
type Source = "cloud" | "local";
const localNotes: Partial<Record<Feature, [string, string]>> = {
  cloudSelectionDraft: ["可能误读单位、上下限或漏掉条件。请逐项核对原文和映射再应用。需要先启用已下载的内置模型。", "May misread units or bounds or omit conditions. Review every mapping before applying. Requires an enabled local model."],
  cloudScheduleDraft: ["可能误读星期、时间或微信发送方式。请核对草案后再保存。需要先启用已下载的内置模型。", "May misread weekdays, times or WeChat delivery options. Review before saving. Requires an enabled local model."],
  localTitle: ["标题可能较笼统。内置模型不可用或生成失败时，显示原研究问题。", "Titles may be less specific. If the local model is unavailable or fails, the original question is shown."],
  localResearchResponse: ["内置模型可能无法识别复杂包装。识别失败或不可用时保留原失败状态，供你手动重试。", "The local model may miss complex formatting. A failure or unavailable model leaves the report eligible for manual retry."],
  weixinSummary: ["可能遗漏报告重点。内置模型不可用或提取失败时，微信摘要使用报告开头的片段。", "May miss important points. If the local model is unavailable or fails, the summary uses an excerpt from the start of the report."],
};
const cloudNotes: Partial<Record<Feature, [string, string]>> = {
  localTitle: ["生成标题时会把研究问题的前 900 字发送给云端 Agent 模型，可能产生模型用量。", "Sends the first 900 characters of the research question to the cloud Agent model and may incur usage."],
  weixinSummary: ["会把符合微信发送条件的公开报告片段发送给云端 Agent 模型挑选摘要，可能产生模型用量。", "Sends excerpts from public reports eligible for WeChat delivery to the cloud Agent model and may incur usage."],
};

type Entry = {
  key: Feature;
  source: Source;
  switchable: boolean;
  supplemental: boolean;
  prompt: string;
  defaultPrompt: string;
  maxChars: number | null;
};
type Translate = (cn: string, en: string) => string;

export function ModelApplicationSettings({ zh, onCloudAnalysisSaved }: {
  zh: boolean;
  onCloudAnalysisSaved?: (key: "stockAnalysis" | "technicalAnalysis", prompt: string) => void;
}) {
  const l: Translate = (cn, en) => zh ? cn : en;
  const language = zh ? "zh-CN" : "en-US";
  const [loadedLanguage, setLoadedLanguage] = useState<string>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    setError("");
    void invoke<Entry[]>("model_prompts", { language }).then(items => {
      if (active) {
        setEntries(items);
        setLoadedLanguage(language);
      }
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [language]);

  async function save(entry: Entry, prompt: string) {
    const { key } = entry;
    const saved = await invoke<string>("model_save_prompt", { key, prompt, language });
    setEntries(previous => previous.map(item => item.key === key ? { ...item, prompt: saved } : item));
    if (key === "stockAnalysis" || key === "technicalAnalysis") {
      onCloudAnalysisSaved?.(key, saved === entry.defaultPrompt ? "" : saved);
    }
  }

  async function switchSource(key: Feature, source: Source) {
    await invoke("model_set_feature_source", { key, source });
    setEntries(previous => previous.map(item => item.key === key ? { ...item, source } : item));
  }

  if (!isTauri()) return <p>{l("请在桌面应用中管理模型应用。", "Open the desktop app to manage model applications.")}</p>;
  if (error) return <p role="alert">{error}</p>;
  if (loadedLanguage !== language || !entries.length) return <p role="status">{l("正在读取模型应用…", "Loading model applications…")}</p>;

  return <div className="model-prompt-cards">
    {entries.map(entry => <FeatureCard key={entry.key} entry={entry} l={l} zh={zh}
      onSave={prompt => save(entry, prompt)} onSource={source => switchSource(entry.key, source)} />)}
  </div>;
}

function FeatureCard({ entry, l, zh, onSave, onSource }: {
  entry: Entry;
  l: Translate;
  zh: boolean;
  onSave: (prompt: string) => Promise<void>;
  onSource: (source: Source) => Promise<void>;
}) {
  const name = labels[entry.key][zh ? 0 : 1];
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const editButton = useRef<HTMLButtonElement>(null);
  const sourceLabel = (source: Source) => source === "local" ? l("内置模型", "Local model") : l("云端模型", "Cloud model");
  const note = (entry.source === "local" ? localNotes : cloudNotes)[entry.key]?.[zh ? 0 : 1];
  const isDefault = entry.prompt === entry.defaultPrompt;

  async function mutate(action: () => Promise<void>, message: string) {
    setPending(true);
    setNotice("");
    setError("");
    try {
      await action();
      setNotice(message);
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    } finally {
      setPending(false);
    }
  }

  function finishEditing() {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  }

  return <section className="model-prompt-card" aria-labelledby={`${id}-name`}>
    <div className="model-prompt-card-header">
      <h2 id={`${id}-name`}>
        <button type="button" className="model-prompt-disclosure" aria-controls={`${id}-content`}
          aria-expanded={expanded} onClick={() => setExpanded(previous => !previous)}>
          <span className="model-prompt-chevron" aria-hidden="true" />{name}
        </button>
      </h2>
      <span className="model-prompt-state">{isDefault ? l("默认", "Default") : l("已自定义", "Customized")}</span>
    </div>
    <div id={`${id}-content`} className="model-prompt-card-content" hidden={!expanded}>
      <div className="model-prompt-preview" tabIndex={0}>{entry.prompt}</div>
    </div>
    <div className="model-prompt-card-footer">
      <div className="model-prompt-actions">
        <button ref={editButton} type="button" className="settings-btn" disabled={pending} onClick={() => {
          setError(""); setNotice(""); setEditing(true);
        }}>{l("编辑", "Edit")}</button>
        <button type="button" className="settings-btn" disabled={pending || isDefault}
          onClick={() => void mutate(() => onSave(entry.defaultPrompt), l("已恢复默认。", "Default restored."))}>{l("恢复默认", "Restore default")}</button>
      </div>
      {entry.switchable ? <div className="model-prompt-source" role="group" aria-label={l("模型来源", "Model source")}>
        {(["cloud", "local"] as const).map(source => <button key={source} type="button" disabled={pending}
          aria-pressed={entry.source === source} onClick={() => {
            if (source !== entry.source) void mutate(() => onSource(source), l("已更新模型来源。", "Model source updated."));
          }}>{sourceLabel(source)}</button>)}
      </div> : <span className="model-prompt-source-fixed">{sourceLabel(entry.source)} · {l("固定", "Fixed")}</span>}
    </div>
    <div aria-live="polite">{note && <p className="model-prompt-note">{note}</p>}</div>
    {notice && <p className="model-prompt-feedback" role="status">{notice}</p>}
    {error && !editing && <p className="model-prompt-feedback" role="alert">{error}</p>}
    {editing && <PromptEditor entry={entry} name={name} l={l} pending={pending} error={error}
      onClose={finishEditing} onSave={async prompt => {
        if (await mutate(() => onSave(prompt), l("已保存。", "Saved."))) finishEditing();
      }} />}
  </section>;
}

function PromptEditor({ entry, name, l, pending, error, onClose, onSave }: {
  entry: Entry;
  name: string;
  l: Translate;
  pending: boolean;
  error: string;
  onClose: () => void;
  onSave: (prompt: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [draft, setDraft] = useState(entry.prompt);
  const prompt = draft.trim();
  const count = Array.from(prompt).length;
  const canSave = !pending && prompt !== entry.prompt && (entry.supplemental || count > 0)
    && (entry.maxChars === null || count <= entry.maxChars);
  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    return () => current?.close();
  }, []);

  return <dialog className="dialog model-prompt-editor" ref={dialog} aria-labelledby={titleId} onCancel={event => {
    event.preventDefault();
    if (!pending) onClose();
  }}>
    <form className="model-prompt-form" onSubmit={event => {
      event.preventDefault();
      if (canSave) void onSave(prompt);
    }}>
      <h2 id={titleId}>{l("编辑提示词", "Edit prompt")} · {name}</h2>
      <textarea autoFocus aria-label={name} value={draft} disabled={pending} onChange={event => setDraft(event.target.value)} />
      {error && <p className="model-prompt-feedback" role="alert">{error}</p>}
      <div className="model-prompt-form-footer">
        {entry.maxChars !== null && <span className="model-prompt-state">{count} / {entry.maxChars}</span>}
        <div className="model-prompt-actions">
          <button className="settings-btn" type="button" disabled={pending} onClick={onClose}>{l("取消", "Cancel")}</button>
          <button className="settings-btn model-prompt-save" type="submit" disabled={!canSave}>{l("保存提示词", "Save prompt")}</button>
        </div>
      </div>
    </form>
  </dialog>;
}
