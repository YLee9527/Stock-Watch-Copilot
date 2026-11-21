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
  localSelectionDraft: ["筛选条件草稿", "Screening condition drafts"],
  localScheduleDraft: ["定时计划草稿", "Schedule drafts"],
  localTitle: ["研究标题", "Research title"],
  localResearchResponse: ["研究报告格式识别", "Research response recognition"],
  weixinSummary: ["微信研究摘要", "WeChat research summary"],
} as const;

type PromptKey = keyof typeof labels;
type PromptEntry = {
  key: PromptKey;
  local: boolean;
  supplemental: boolean;
  prompt: string;
  defaultPrompt: string;
  maxChars: number | null;
};

const tabs = ["cloud", "local"] as const;
type Tab = (typeof tabs)[number];

export function ModelPromptSettings({ zh, onCloudAnalysisSaved }: {
  zh: boolean;
  onCloudAnalysisSaved?: (key: "stockAnalysis" | "technicalAnalysis", prompt: string) => void;
}) {
  const l = (cn: string, en: string) => zh ? cn : en;
  const language = zh ? "zh-CN" : "en-US";
  const [loadedLanguage, setLoadedLanguage] = useState<string>();
  const [entries, setEntries] = useState<PromptEntry[]>([]);
  const [tab, setTab] = useState<Tab>("cloud");
  const [error, setError] = useState("");
  const id = useId();
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    setError("");
    void invoke<PromptEntry[]>("model_prompts", { language }).then(items => {
      if (active) {
        setEntries(items);
        setLoadedLanguage(language);
      }
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [language]);

  async function save(entry: PromptEntry, prompt: string) {
    const { key } = entry;
    const saved = await invoke<string>("model_save_prompt", { key, prompt, language });
    setEntries(previous => previous.map(item => item.key === key ? { ...item, prompt: saved } : item));
    if (key === "stockAnalysis" || key === "technicalAnalysis") {
      onCloudAnalysisSaved?.(key, saved === entry.defaultPrompt ? "" : saved);
    }
  }

  if (!isTauri()) return <p>{l("请在桌面应用中管理提示词。", "Open the desktop app to manage prompts.")}</p>;
  if (error) return <p role="alert">{error}</p>;
  if (loadedLanguage !== language || !entries.length) return <p role="status">{l("正在读取提示词…", "Loading prompts…")}</p>;

  return <div className="model-prompt-library">
    <div className="model-prompt-tabs" role="tablist" aria-label={l("模型来源", "Model source")}>
      {tabs.map(item => <button
        key={item}
        ref={button => { tabButtons.current[item] = button; }}
        type="button"
        role="tab"
        id={`${id}-tab-${item}`}
        aria-controls={`${id}-panel-${item}`}
        aria-selected={tab === item}
        tabIndex={tab === item ? 0 : -1}
        onClick={() => setTab(item)}
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? "cloud" : event.key === "End" ? "local" : item === "cloud" ? "local" : "cloud";
          setTab(next);
          tabButtons.current[next]?.focus();
        }}
      >{item === "cloud" ? l("云端", "Cloud") : l("内置", "Local")}</button>)}
    </div>
    {tabs.map(item => <div
      key={item}
      className="model-prompt-cards"
      role="tabpanel"
      id={`${id}-panel-${item}`}
      aria-labelledby={`${id}-tab-${item}`}
      hidden={tab !== item}
    >
      {entries.filter(entry => entry.local === (item === "local")).map(entry => (
        <PromptCard key={entry.key} entry={entry} zh={zh} onSave={prompt => save(entry, prompt)} />
      ))}
    </div>)}
  </div>;
}

function PromptCard({ entry, zh, onSave }: {
  entry: PromptEntry;
  zh: boolean;
  onSave: (prompt: string) => Promise<void>;
}) {
  const l = (cn: string, en: string) => zh ? cn : en;
  const name = labels[entry.key][zh ? 0 : 1];
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const isDefault = entry.prompt === entry.defaultPrompt;
  const prompt = draft.trim();
  const count = Array.from(prompt).length;
  const canSave = !pending && prompt !== entry.prompt && (entry.supplemental || count > 0)
    && (entry.maxChars === null || count <= entry.maxChars);

  useEffect(() => {
    if (editing && expanded) editor.current?.focus();
  }, [editing, expanded]);

  function finishEditing() {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  }

  async function save(next: string, reset = false) {
    setPending(true);
    setNotice("");
    setError("");
    try {
      await onSave(next);
      if (editing) finishEditing();
      setNotice(reset ? l("已恢复默认。", "Default restored.") : l("已保存。", "Saved."));
    } catch (reason) {
      setError(String(reason));
    } finally {
      setPending(false);
    }
  }

  return <section className="model-prompt-card" aria-labelledby={`${id}-name`}>
    <div className="model-prompt-card-header">
      <h2 id={`${id}-name`}>
        <button type="button" className="model-prompt-disclosure" aria-controls={`${id}-content`}
          aria-expanded={expanded} onClick={() => setExpanded(previous => !previous)}>
          <span className="model-prompt-chevron" aria-hidden="true" />
          {name}
        </button>
      </h2>
      <span className="model-prompt-state">{isDefault ? l("默认", "Default") : l("已自定义", "Customized")}</span>
      <div className="model-prompt-actions">
        {!editing && <button ref={editButton} type="button" className="settings-btn" disabled={pending} onClick={() => {
          setDraft(entry.prompt);
          setExpanded(true);
          setEditing(true);
          setNotice("");
          setError("");
        }}>{l("编辑", "Edit")}</button>}
        <button type="button" className="settings-btn" disabled={pending || isDefault}
          onClick={() => void save(entry.defaultPrompt, true)}>{l("恢复默认", "Restore default")}</button>
      </div>
    </div>
    <div id={`${id}-content`} className="model-prompt-card-content" hidden={!expanded}>
      {editing ? <form className="model-prompt-form" onSubmit={event => {
        event.preventDefault();
        if (canSave) void save(prompt);
      }}>
        <textarea ref={editor} aria-label={name} value={draft} disabled={pending} onChange={event => setDraft(event.target.value)} />
        <div className="model-prompt-form-footer">
          {entry.maxChars !== null && <span className="model-prompt-state">{count} / {entry.maxChars}</span>}
          <div className="model-prompt-actions">
            <button className="settings-btn" type="button" disabled={pending} onClick={finishEditing}>{l("取消", "Cancel")}</button>
            <button className="settings-btn model-prompt-save" type="submit" disabled={!canSave}>{l("保存提示词", "Save prompt")}</button>
          </div>
        </div>
      </form> : <div className="model-prompt-preview" tabIndex={0}>{entry.prompt || l("使用应用默认指令", "Using built-in instructions")}</div>}
    </div>
    {notice && <p className="model-prompt-feedback" role="status">{notice}</p>}
    {error && <p className="model-prompt-feedback" role="alert">{error}</p>}
  </section>;
}
