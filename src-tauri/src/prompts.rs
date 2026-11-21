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
    LocalSelectionDraft,
    LocalScheduleDraft,
    LocalTitle,
    WeixinSummary,
}

impl Key {
    const ALL: [Self; 12] = [
        Self::StockAnalysis,
        Self::TechnicalAnalysis,
        Self::InformationMarks,
        Self::AgentResearch,
        Self::SelectionReview,
        Self::OpenAiSearch,
        Self::CloudSelectionDraft,
        Self::CloudScheduleDraft,
        Self::LocalTitle,
        Self::LocalSelectionDraft,
        Self::LocalScheduleDraft,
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
            Self::LocalSelectionDraft => "local-selection-draft",
            Self::LocalScheduleDraft => "local-schedule-draft",
            Self::LocalTitle => "local-title",
            Self::WeixinSummary => "weixin-summary",
        }
    }

    fn default_prompt(self) -> &'static str {
        match self {
            Self::StockAnalysis => crate::analysis::DEFAULT_AI_ANALYSIS_SYSTEM_PROMPT,
            Self::TechnicalAnalysis => crate::analysis::DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT,
            Self::LocalTitle => title::DEFAULT_PROMPT,
            Self::InformationMarks => "Classify each item by its likely impact on the specified stock.",
            Self::AgentResearch => "Execute the user instructions for the selected A-share security or stock scope using public information. Summarize, compare, monitor changes, or investigate as requested.",
            Self::SelectionReview => "Review the candidate against the supplied screening context using public information. Describe what the evidence supports, contradicts, or cannot establish.",
            Self::OpenAiSearch => "Search for recent official filings, announcements and material developments for the supplied A-share names and codes.",
            Self::CloudSelectionDraft | Self::LocalSelectionDraft =>
                "Convert the user's stock screening requirements into a condition draft.",
            Self::CloudScheduleDraft | Self::LocalScheduleDraft =>
                "Convert the user's scheduled report or research request into a draft.",
            Self::WeixinSummary =>
                "从以下报告原句选出最多四条实质信息，优先核心结论、关键依据、风险或不确定性。",
        }
    }

    fn supplemental(self) -> bool {
        !matches!(
            self,
            Self::StockAnalysis | Self::TechnicalAnalysis | Self::LocalTitle
        )
    }

    fn local(self) -> bool {
        matches!(
            self,
            Self::LocalTitle
                | Self::LocalSelectionDraft
                | Self::LocalScheduleDraft
                | Self::WeixinSummary
        )
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    key: Key,
    local: bool,
    supplemental: bool,
    prompt: String,
    default_prompt: &'static str,
    max_chars: Option<usize>,
}

pub fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS model_prompt_overrides (key TEXT PRIMARY KEY, prompt TEXT NOT NULL)")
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

pub fn apply(db: &Connection, key: Key, prompt: String) -> Result<String, String> {
    let Some(custom) = extra(db, key)? else {
        return Ok(prompt);
    };
    Ok(format!(
        "Task instructions (subject to the fixed rules below):\n{custom}\n\n{prompt}"
    ))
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
pub fn model_prompts(storage: State<'_, AppStorage>) -> Result<Vec<Entry>, String> {
    storage.with_db(|db| {
        let settings = db.load_app_settings()?;
        Key::ALL
            .into_iter()
            .map(|key| {
                let default = key.default_prompt();
                let configured = match key {
                    Key::StockAnalysis => settings.ai_analysis_prompt.clone(),
                    Key::TechnicalAnalysis => settings.technical_ai_prompt.clone(),
                    Key::LocalTitle => title::get_prompt(&db.connection)?,
                    _ => extra(&db.connection, key)?.unwrap_or_default(),
                };
                Ok(Entry {
                    key,
                    local: key.local(),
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
) -> Result<String, String> {
    let prompt = prompt.trim();
    if !matches!(key, Key::StockAnalysis | Key::TechnicalAnalysis)
        && prompt.chars().count() > MAX_CHARS
    {
        return Err("Prompt must contain at most 1500 characters".into());
    }
    let (effective, changed_settings) = storage.with_db(|db| {
        let default = key.default_prompt();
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
                title::save_prompt(&db.connection, effective)?;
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
    fn overrides_are_independent_and_reset_restores_the_original_prompt() {
        let db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let base = "required JSON";
        save_extra(&db, Key::LocalScheduleDraft, "short wording").unwrap();
        assert!(apply(&db, Key::LocalScheduleDraft, base.into())
            .unwrap()
            .ends_with(base));
        assert!(apply(&db, Key::LocalScheduleDraft, base.into())
            .unwrap()
            .contains("short wording"));
        assert_eq!(
            apply(&db, Key::CloudScheduleDraft, base.into()).unwrap(),
            base
        );
        save_extra(&db, Key::LocalScheduleDraft, "").unwrap();
        assert_eq!(
            apply(&db, Key::LocalScheduleDraft, base.into()).unwrap(),
            base
        );
    }
}
