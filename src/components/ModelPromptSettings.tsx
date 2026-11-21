import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Select } from "./Select";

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

export function ModelPromptSettings({ zh, onCloudAnalysisSaved }: {
  zh: boolean;
  onCloudAnalysisSaved?: (key: "stockAnalysis" | "technicalAnalysis", prompt: string) => void;
}) {
  const l = (cn: string, en: string) => zh ? cn : en;
  const [entries, setEntries] = useState<PromptEntry[]>([]);
  const [key, setKey] = useState<PromptKey>("stockAnalysis");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void invoke<PromptEntry[]>("model_prompts").then(items => {
      if (!active) return;
      setEntries(items);
      const first = items[0];
      if (first) {
        setKey(first.key);
        setDraft(first.prompt);
      }
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, []);

  const entry = entries.find(item => item.key === key);
  const displayName = (item: PromptEntry) => `${item.local ? l("内置", "Local") : l("云端", "Cloud")} · ${labels[item.key][zh ? 0 : 1]}`;
  const prompt = draft.trim();
  const count = Array.from(prompt).length;
  const canSave = Boolean(entry && !busy && prompt !== entry.prompt &&
    (entry.supplemental || count > 0) && (entry.maxChars === null || count <= entry.maxChars));

  async function save() {
    if (!entry || !canSave) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await invoke<string>("model_save_prompt", { key, prompt });
      setEntries(previous => previous.map(item => item.key === key ? { ...item, prompt: saved } : item));
      setDraft(saved);
      if (key === "stockAnalysis" || key === "technicalAnalysis") {
        onCloudAnalysisSaved?.(key, saved === entry.defaultPrompt ? "" : saved);
      }
      setNotice(l("已保存，对之后发起的请求生效。", "Saved. Applies to future requests."));
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  if (!isTauri()) return <p>{l("请在桌面应用中管理提示词。", "Open the desktop app to manage prompts.")}</p>;
  return <>
    {!entry && !error && <p role="status">{l("正在读取提示词…", "Loading prompts…")}</p>}
    {entry && <section className="settings-prompt-editor">
      <label>
        {l("功能", "Feature")}{" "}
        <Select aria-label={l("提示词功能", "Prompt feature")} value={key} disabled={busy} onChange={event => {
          const next = entries.find(item => item.key === event.target.value);
          if (!next) return;
          setKey(next.key);
          setDraft(next.prompt);
          setNotice("");
          setError("");
        }}>
          {entries.map(item => <option key={item.key} value={item.key}>{displayName(item)}</option>)}
        </Select>
      </label>
      <p>{entry.supplemental
        ? l("可自定义任务重点和表达方式。应用会同时发送固定规则；留空使用默认指令。", "Customize the task focus and wording. The app includes its fixed rules. Leave blank to use the default instructions.")
        : l("编辑模型的任务指令。应用保留输入数据和输出格式要求。", "Edit the task instructions. The app supplies input data and output requirements.")}</p>
      <textarea aria-label={displayName(entry)} value={draft} disabled={busy} onChange={event => {
        setDraft(event.target.value);
        setNotice("");
      }} />
      {entry.maxChars !== null && <p>{count} / {entry.maxChars}</p>}
      <div className="settings-actions-row">
        <button className="settings-btn" type="button" disabled={busy || draft === entry.defaultPrompt} onClick={() => {
          setDraft(entry.defaultPrompt);
          setNotice("");
        }}>{l("恢复默认", "Restore default")}</button>
        <button className="settings-btn" type="button" disabled={!canSave} onClick={() => void save()}>
          {l("保存提示词", "Save prompt")}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
    </section>}
    {error && <p role="alert">{error}</p>}
  </>;
}
