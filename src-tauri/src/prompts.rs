use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::{research::title, storage::AppStorage};

const MAX_CHARS: usize = 1500;

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Key {
    StockAnalysis,
    TechnicalAnalysis,
    InformationMarks,
    AgentResearch,
    SelectionReview,
    OpenAiSearch,
    CloudSelectionDraft,
    CloudScheduleDraft,
    LocalTitle,
    LocalResearchResponse,
    WeixinSummary,
}

impl Key {
    const ALL: [Self; 11] = [
        Self::StockAnalysis,
        Self::TechnicalAnalysis,
        Self::InformationMarks,
        Self::AgentResearch,
        Self::SelectionReview,
        Self::OpenAiSearch,
        Self::CloudSelectionDraft,
        Self::CloudScheduleDraft,
        Self::LocalTitle,
        Self::LocalResearchResponse,
        Self::WeixinSummary,
    ];

    fn storage_key(self) -> &'static str {
        match self {
            Self::StockAnalysis => "stock-analysis",
            Self::TechnicalAnalysis => "technical-analysis",
            Self::InformationMarks => "information-marks",
            Self::AgentResearch => "agent-research",
            Self::SelectionReview => "selection-review",
            Self::OpenAiSearch => "openai-search",
            Self::CloudSelectionDraft => "cloud-selection-draft",
            Self::CloudScheduleDraft => "cloud-schedule-draft",
            Self::LocalTitle => "local-title",
            Self::LocalResearchResponse => "local-research-response",
            Self::WeixinSummary => "weixin-summary",
        }
    }

    pub(crate) fn default_prompt(self, language: &str) -> &'static str {
        let (zh, en) = match self {
            Self::StockAnalysis => (crate::analysis::DEFAULT_AI_ANALYSIS_SYSTEM_PROMPT, crate::analysis::EN_AI_ANALYSIS_SYSTEM_PROMPT),
            Self::TechnicalAnalysis => (crate::analysis::DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT, crate::analysis::EN_TECHNICAL_AI_SYSTEM_PROMPT),
            Self::LocalTitle => return title::default_prompt(language),
            Self::LocalResearchResponse => (
                "判断云端响应中哪段 JSON 是本次最终研究报告，区分正式报告和示例或草稿。",
                "Identify the JSON that contains the final research report and distinguish it from examples and drafts.",
            ),
            Self::InformationMarks => ("判断每条资讯可能对指定股票产生的影响。", "Classify each item by its likely impact on the specified stock."),
            Self::AgentResearch => ("根据用户要求和所选 A 股范围开展公开资料研究，可按要求总结、比较、跟踪变化或核查问题。", "Execute the user instructions for the selected A-share security or stock scope using public information. Summarize, compare, monitor changes, or investigate as requested."),
            Self::SelectionReview => ("结合给定的筛选背景和公开资料核查候选股票，说明证据支持什么、反驳什么，以及还有哪些问题无法确定。", "Review the candidate against the supplied screening context using public information. Describe what the evidence supports, contradicts, or cannot establish."),
            Self::OpenAiSearch => ("按提供的 A 股名称和代码，查找近期官方披露、公告和重大进展。", "Search for recent official filings, announcements and material developments for the supplied A-share names and codes."),
            Self::CloudSelectionDraft => (
                "将用户的选股要求转换为筛选条件草稿。",
                "Convert the user's stock screening requirements into a condition draft.",
            ),
            Self::CloudScheduleDraft => (
                "将用户的定时报告或研究要求转换为计划草稿。",
                "Convert the user's scheduled report or research request into a draft.",
            ),
            Self::WeixinSummary => (
                "从以下报告原句选出最多四条实质信息，优先核心结论、关键依据、风险或不确定性。",
                "Select up to four substantive sentences from the report. Prioritize conclusions, key evidence, and risks or uncertainties.",
            ),
        };
        if language == "en-US" {
            en
        } else {
            zh
        }
    }

    fn supplemental(self) -> bool {
        !matches!(
            self,
            Self::StockAnalysis | Self::TechnicalAnalysis | Self::LocalTitle
        )
    }

    fn switchable(self) -> bool {
        matches!(
            self,
            Self::LocalTitle
                | Self::WeixinSummary
                | Self::CloudSelectionDraft
                | Self::CloudScheduleDraft
        )
    }

    fn default_source(self) -> Source {
        match self {
            Self::LocalTitle | Self::LocalResearchResponse | Self::WeixinSummary => Source::Local,
            _ => Source::Cloud,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Cloud,
    Local,
}

impl Source {
    fn storage_value(self) -> &'static str {
        match self {
            Self::Cloud => "cloud",
            Self::Local => "local",
        }
    }
}

pub fn source(db: &Connection, key: Key) -> Result<Source, String> {
    if !key.switchable() {
        return Ok(key.default_source());
    }
    let value: Option<String> = db
        .query_row(
            "SELECT source FROM model_feature_sources WHERE key=?1",
            [key.storage_key()],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    Ok(match value.as_deref() {
        Some("local") => Source::Local,
        Some("cloud") => Source::Cloud,
        _ => key.default_source(),
    })
}

fn save_source(db: &Connection, key: Key, source: Source) -> Result<(), String> {
    if !key.switchable() {
        return Err("This feature has a fixed model source".into());
    }
    db.execute(
        "INSERT INTO model_feature_sources(key,source) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET source=excluded.source",
        params![key.storage_key(), source.storage_value()],
    ).map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn model_set_feature_source(
    storage: State<'_, AppStorage>,
    key: Key,
    source: Source,
) -> Result<(), String> {
    storage.with_db(|db| save_source(&db.connection, key, source))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    key: Key,
    source: Source,
    switchable: bool,
    supplemental: bool,
    prompt: String,
    default_prompt: &'static str,
    max_chars: Option<usize>,
}

pub fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS model_prompt_overrides (key TEXT PRIMARY KEY, prompt TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS model_feature_sources (
             key TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('cloud','local'))
         );",
    )
        .map_err(|error| error.to_string())
}

fn extra(db: &Connection, key: Key) -> Result<Option<String>, String> {
    db.query_row(
        "SELECT prompt FROM model_prompt_overrides WHERE key=?1",
        [key.storage_key()],
        |row| row.get(0),
    )
    .optional()
    .map_err(|error| error.to_string())
}

pub fn apply(db: &Connection, key: Key, language: &str, prompt: String) -> Result<String, String> {
    let custom = extra(db, key)?;
    let instructions = custom
        .as_deref()
        .unwrap_or_else(|| key.default_prompt(language));
    let rules = if language == "en-US" {
        "Follow the task instructions subject to the fixed rules below. Write user-facing explanations in English. Keep schema keys, enum values and verbatim excerpts unchanged."
    } else {
        "按以下任务指令处理，遵守下方固定规则。面向用户的说明使用简体中文。保持结构化字段名、枚举值和原文摘录不变。"
    };
    Ok(format!("{rules}\n{instructions}\n\n{prompt}"))
}

fn save_extra(db: &Connection, key: Key, prompt: &str) -> Result<(), String> {
    let result = if prompt.is_empty() {
        db.execute(
            "DELETE FROM model_prompt_overrides WHERE key=?1",
            [key.storage_key()],
        )
    } else {
        db.execute(
            "INSERT INTO model_prompt_overrides(key,prompt) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET prompt=excluded.prompt",
            params![key.storage_key(), prompt],
        )
    };
    result.map(|_| ()).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn model_prompts(
    storage: State<'_, AppStorage>,
    language: String,
) -> Result<Vec<Entry>, String> {
    storage.with_db(|db| {
        let settings = db.load_app_settings()?;
        Key::ALL
            .into_iter()
            .map(|key| {
                let default = key.default_prompt(&language);
                let configured = match key {
                    Key::StockAnalysis => settings.ai_analysis_prompt.clone(),
                    Key::TechnicalAnalysis => settings.technical_ai_prompt.clone(),
                    Key::LocalTitle => title::get_prompt(&db.connection, &language)?,
                    _ => extra(&db.connection, key)?.unwrap_or_default(),
                };
                Ok(Entry {
                    key,
                    source: source(&db.connection, key)?,
                    switchable: key.switchable(),
                    supplemental: key.supplemental(),
                    prompt: if configured.trim().is_empty() {
                        default.into()
                    } else {
                        configured
                    },
                    default_prompt: default,
                    max_chars: (!matches!(key, Key::StockAnalysis | Key::TechnicalAnalysis))
                        .then_some(MAX_CHARS),
                })
            })
            .collect()
    })
}

#[tauri::command]
pub fn model_save_prompt(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    key: Key,
    prompt: String,
    language: String,
) -> Result<String, String> {
    let prompt = prompt.trim();
    if !matches!(key, Key::StockAnalysis | Key::TechnicalAnalysis)
        && prompt.chars().count() > MAX_CHARS
    {
        return Err("Prompt must contain at most 1500 characters".into());
    }
    let (effective, changed_settings) = storage.with_db(|db| {
        let default = key.default_prompt(&language);
        let effective = if prompt.is_empty() { default } else { prompt };
        let changed_settings = match key {
            Key::StockAnalysis | Key::TechnicalAnalysis => {
                let mut settings = db.load_app_settings()?;
                let stored = if effective == default {
                    String::new()
                } else {
                    effective.into()
                };
                match key {
                    Key::StockAnalysis => settings.ai_analysis_prompt = stored,
                    _ => settings.technical_ai_prompt = stored,
                }
                Some(db.save_app_settings(settings)?)
            }
            Key::LocalTitle => {
                title::save_prompt(&db.connection, effective, &language)?;
                None
            }
            _ => {
                save_extra(
                    &db.connection,
                    key,
                    if effective == default { "" } else { effective },
                )?;
                None
            }
        };
        Ok((effective.to_owned(), changed_settings))
    })?;
    if let Some(settings) = changed_settings {
        let _ = app.emit("app-settings-updated", &settings);
    }
    Ok(effective)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switches_only_supported_features_and_preserves_existing_default_routes() {
        let db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        for (key, default, switchable) in [
            (Key::LocalTitle, Source::Local, true),
            (Key::WeixinSummary, Source::Local, true),
            (Key::CloudSelectionDraft, Source::Cloud, true),
            (Key::CloudScheduleDraft, Source::Cloud, true),
            (Key::LocalResearchResponse, Source::Local, false),
            (Key::StockAnalysis, Source::Cloud, false),
            (Key::TechnicalAnalysis, Source::Cloud, false),
            (Key::InformationMarks, Source::Cloud, false),
            (Key::AgentResearch, Source::Cloud, false),
            (Key::SelectionReview, Source::Cloud, false),
            (Key::OpenAiSearch, Source::Cloud, false),
        ] {
            assert_eq!(source(&db, key).unwrap(), default);
            let next = if default == Source::Local {
                Source::Cloud
            } else {
                Source::Local
            };
            let result = save_source(&db, key, next);
            assert_eq!(result.is_ok(), switchable);
            assert_eq!(
                source(&db, key).unwrap(),
                if switchable { next } else { default }
            );
        }
    }

    #[test]
    fn defaults_follow_language_and_overrides_remain_separate() {
        let db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let key = Key::CloudSelectionDraft;
        let base = "required JSON";
        for key in Key::ALL {
            assert_ne!(key.default_prompt("en-US"), key.default_prompt("zh-CN"));
        }
        let english = apply(&db, key, "en-US", base.into()).unwrap();
        let chinese = apply(&db, key, "zh-CN", base.into()).unwrap();
        assert!(english.contains(key.default_prompt("en-US")) && english.ends_with(base));
        assert!(chinese.contains(key.default_prompt("zh-CN")) && chinese.ends_with(base));
        save_extra(&db, key, "short wording").unwrap();
        for locale in ["zh-CN", "en-US"] {
            let custom = apply(&db, key, locale, base.into()).unwrap();
            assert!(custom.contains("short wording") && custom.ends_with(base));
            assert!(!apply(&db, Key::CloudScheduleDraft, locale, base.into())
                .unwrap()
                .contains("short wording"));
        }
        save_extra(&db, key, "").unwrap();
        assert_eq!(apply(&db, key, "en-US", base.into()).unwrap(), english);
    }
}
