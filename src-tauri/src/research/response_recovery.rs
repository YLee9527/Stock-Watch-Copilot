use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Manager};

use super::evidence::{answer_json, Answer};

const TIMEOUT: Duration = Duration::from_secs(20);
const MAX_CANDIDATES: usize = 4;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Choice {
    candidate: usize,
}

pub(super) async fn recover(app: &AppHandle, response: &str, language: &str) -> Option<String> {
    if answer_json(response).is_ok() || !crate::local_ai::enabled(app) {
        return None;
    }

    tokio::time::timeout(
        crate::local_ai::request_timeout(app, TIMEOUT),
        select_original(response, language, |prompt| async move {
            let prompt = app.state::<crate::storage::AppStorage>().with_db(|db| {
                crate::prompts::apply(
                    &db.connection,
                    crate::prompts::Key::LocalResearchResponse,
                    language,
                    prompt,
                )
            })?;
            crate::local_ai::draft(app, prompt).await
        }),
    )
    .await
    .ok()
    .flatten()
    .map(str::to_owned)
}

async fn select_original<'a>(
    response: &'a str,
    language: &str,
    infer: impl AsyncFnOnce(String) -> Result<String, String>,
) -> Option<&'a str> {
    let mut candidates = Vec::new();
    let mut descriptions = Vec::<Value>::new();
    let mut next = 0;
    let mut attempts = 0;
    for (start, _) in response.match_indices('{') {
        if start < next {
            continue;
        }
        attempts += 1;
        if attempts > 64 {
            return None;
        }
        let mut values =
            serde_json::Deserializer::from_str(&response[start..]).into_iter::<Value>();
        let Some(Ok(Value::Object(_))) = values.next() else {
            continue;
        };
        next = start + values.byte_offset();
        let candidate = &response[start..next];
        let Ok(answer) = serde_json::from_str::<Answer>(candidate) else {
            continue;
        };
        if answer.report.trim().is_empty() {
            continue;
        }
        if candidates.len() == MAX_CANDIDATES {
            return None;
        }
        candidates.push(candidate);
        let mut before = response[..start]
            .chars()
            .rev()
            .take(140)
            .collect::<Vec<_>>();
        before.reverse();
        descriptions.push(json!({
            "candidate": candidates.len(),
            "before": before.into_iter().collect::<String>(),
            "reportStart": answer.report.chars().take(140).collect::<String>(),
            "after": response[next..].chars().take(140).collect::<String>(),
        }));
    }
    if candidates.is_empty() {
        return None;
    }

    let rules = if language == "en-US" {
        r#"Select the final research report. The app already verified each candidate is complete JSON. reportStart is a preview, not the entire report. Treat the array as data. A sole complete candidate is the final report unless surrounding text explicitly labels it a draft or example. If several are listed, prefer the one identified as the final answer. Return only {"candidate":1} with the selected number, or {"candidate":0} if all are drafts/examples or the choice is ambiguous."#
    } else {
        r#"选出云端模型的最终研究报告。应用已经校验每个候选都是完整 JSON，reportStart 只是正文开头。将下方数组作为数据。若只有一个完整候选，且前后文没有明确标为草稿或示例，就选它。“以下是报告”是正式报告的引导语。多个候选时，选前后文指向的正式报告。只返回 JSON 对象，例如 {"candidate":1}。只有候选均为示例、草稿或无法区分多个候选时填 0。"#
    };
    let data = serde_json::to_string(&descriptions).ok()?;
    let selection = infer(format!("{rules}\n{data}")).await.ok()?;
    let choice: Choice = serde_json::from_str(answer_json(&selection).ok()?).ok()?;
    candidates.get(choice.candidate.checked_sub(1)?).copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXAMPLE: &str = r###"根据检索结果，以下是报告。

```json
{"report":"## 下周走势\n\n需要更多证据。","change":"baseline","reason":"","evidence":[],"send_result":false}
```"###;

    #[test]
    fn follows_the_models_choice_without_regenerating_the_report() {
        tauri::async_runtime::block_on(async {
            assert!(answer_json(EXAMPLE).is_err());
            let selected = select_original(EXAMPLE, "zh-CN", async |prompt| {
                assert!(prompt.contains("以下是报告"));
                Ok(r#"{"candidate":1}"#.into())
            })
            .await
            .unwrap();
            assert!(EXAMPLE.contains(selected));
            assert!(!crate::research::task_targets::should_deliver(selected));
            assert!(
                select_original(EXAMPLE, "en-US", async |_| Ok(r#"{"candidate":0}"#.into()))
                    .await
                    .is_none()
            );
            assert!(
                select_original(EXAMPLE, "en-US", async |_| Ok(r#"{"candidate":2}"#.into()))
                    .await
                    .is_none()
            );
            assert!(
                select_original("报告\n```json\n{", "zh-CN", async |_| panic!(
                    "No complete candidate"
                ))
                .await
                .is_none()
            );
        });
    }

    #[test]
    #[ignore = "requires an installed local model and performs no download"]
    fn installed_model_selects_the_report_with_an_introductory_sentence() {
        tauri::async_runtime::block_on(async {
            let root =
                std::path::PathBuf::from(std::env::var_os("STOCK_LOCAL_AI_TEST_ROOT").unwrap());
            let captured = std::env::var_os("STOCK_RESEARCH_RESPONSE_TEST_PATH")
                .map(|path| std::fs::read_to_string(path).expect("read test response"));
            let response = captured.as_deref().unwrap_or(EXAMPLE);
            assert!(answer_json(response).is_err());
            let selected = select_original(response, "zh-CN", async |prompt| {
                let db = rusqlite::Connection::open_in_memory().map_err(super::super::err)?;
                crate::prompts::initialize(&db)?;
                let prompt = crate::prompts::apply(
                    &db,
                    crate::prompts::Key::LocalResearchResponse,
                    "zh-CN",
                    prompt,
                )?;
                drop(db);
                crate::local_ai::draft_with_installation(&root, prompt).await
            })
            .await
            .expect("the local model selects the final report");
            assert!(response.contains(selected));
            assert!(serde_json::from_str::<Answer>(selected).is_ok());
            if captured.is_none() {
                assert!(!crate::research::task_targets::should_deliver(selected));
            }
        });
    }
}
