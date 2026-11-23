use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

#[path = "evidence_text.rs"]
mod document_text;

#[derive(Deserialize, Serialize, Debug)]
pub struct Citation {
    pub url: String,
    pub excerpt: String,
    #[serde(default)]
    pub published: String,
    #[serde(default)]
    pub period: String,
}
#[derive(Deserialize)]
pub struct Answer {
    pub report: String,
    pub change: String,
    pub reason: String,
    pub evidence: Vec<Citation>,
    #[serde(default)]
    pub supporting_evidence: Vec<usize>,
    #[serde(default)]
    pub selection_review: Option<crate::selection::review::DraftReview>,
}
pub const FORMAT: &str = r#"Output only JSON {"send_result":true,"report":"Markdown report in the task language: start every answer with a short, specific title on the first line using ##. Name the subject and angle of the answer, and include the report date for time-based reports. Use ### for sections, concise paragraphs, lists, comparison tables where useful, source links and limitations. Bold key conclusions and figures with **text**; highlight only 1-3 essential takeaways using ==text==. Keep evidence, assumptions and risks distinct; never use raw HTML or color to imply certainty","change":"baseline|unchanged|stronger|weaker|invalidated","reason":"one sentence","supporting_evidence":[0],"evidence":[{"url":"https://...","excerpt":"verbatim supporting passage","published":"publication date","period":"reporting period"}]}. Set send_result=false only when the user explicitly requested conditional delivery and the evidence does not meet that condition; still produce and save the report explaining the decision. Never suppress delivery on your own. Compare against the previous report only if available. supporting_evidence contains zero-based indices of the passages that directly support the changed judgment. Omit indices when no passage supports it. A headline alone is a lead. Within the same research request, determine whether each material source is a financial report, another announcement, an analyst report, news, other material or uncertain. Use document content when available; title-only judgments remain preliminary. An earnings forecast, performance briefing or analyst report is not itself a financial statement. Include this concise document-type judgment in the report, without asking the user to classify documents. If a financial report is readable, analyze relevant facts with period, accounting scope and units; missing or unreadable fields remain unknown. Do not infer original disclosure, verified numeric accuracy or historical availability merely from your classification."#;
fn permitted(raw: &str) -> bool {
    let Ok(u) = reqwest::Url::parse(raw) else {
        return false;
    };
    u.scheme() == "https"
        && u.username().is_empty()
        && u.password().is_none()
        && u.port().is_none()
        && u.host_str().is_some_and(|h| {
            ["sse.com.cn", "szse.cn", "bse.cn", "cninfo.com.cn"]
                .iter()
                .any(|d| h == *d || h.ends_with(&format!(".{d}")))
        })
}
async fn check(client: &reqwest::Client, c: &Citation) -> bool {
    if !permitted(&c.url) || !(12..=1600).contains(&c.excerpt.chars().count()) {
        return false;
    }
    let Ok(mut response) = client.get(&c.url).send().await else {
        return false;
    };
    if !response.status().is_success() {
        return false;
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_owned();
    if !document_text::supported_type(&content_type)
        || response
            .content_length()
            .is_some_and(|size| size > 2_000_000)
    {
        return false;
    }
    let mut bytes = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) if bytes.len() + chunk.len() <= 2_000_000 => {
                bytes.extend_from_slice(&chunk)
            }
            Ok(None) => break,
            _ => return false,
        }
    }
    let Some(text) = document_text::extract(&content_type, &bytes) else {
        return false;
    };
    let normalize = |s: &str| s.split_whitespace().collect::<String>();
    normalize(&text).contains(&normalize(&c.excerpt))
}
const INVALID_RESPONSE: &str = "Invalid research response format; request can be retried";

pub(super) fn answer_json(text: &str) -> Result<&str, String> {
    let text = text.trim();
    let is_object = |raw: &str| matches!(serde_json::from_str::<Value>(raw), Ok(Value::Object(_)));
    if is_object(text) {
        return Ok(text);
    }
    if let Some(wrapped) = text
        .strip_prefix("```")
        .and_then(|body| body.strip_suffix("```"))
    {
        let body = wrapped.strip_prefix("json").unwrap_or(wrapped);
        if is_object(body) {
            return Ok(body.trim());
        }
    }

    Err(INVALID_RESPONSE.into())
}

fn titled_report(report: String, language: &str) -> String {
    let first_line = report
        .lines()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("");
    let heading_level = first_line.bytes().take_while(|byte| *byte == b'#').count();
    let title = &first_line[heading_level..];
    if (1..=6).contains(&heading_level)
        && title.starts_with(char::is_whitespace)
        && !title
            .trim_matches(|c: char| c.is_whitespace() || c == '#')
            .is_empty()
    {
        return report;
    }
    for marker in ["**", "__"] {
        if let Some(title) = first_line
            .trim()
            .strip_prefix(marker)
            .and_then(|line| line.strip_suffix(marker))
        {
            let title = title.trim();
            if !title.is_empty() {
                return report.replacen(first_line, &format!("## {title}"), 1);
            }
        }
    }
    let title = if language == "zh-CN" {
        "研究报告"
    } else {
        "Research report"
    };
    format!("## {title}\n\n{}", report.trim_start_matches(['\n', '\r']))
}

#[test]
fn keeps_or_supplies_a_report_title() {
    assert_eq!(
        titled_report("## 持仓盘前观察\n\n正文".into(), "zh-CN"),
        "## 持仓盘前观察\n\n正文"
    );
    assert_eq!(
        titled_report("**盘前观察**\n\n## 一、背景".into(), "zh-CN"),
        "## 盘前观察\n\n## 一、背景"
    );
    assert_eq!(
        titled_report("结论\n\n### 来源".into(), "zh-CN"),
        "## 研究报告\n\n结论\n\n### 来源"
    );
    assert_eq!(
        titled_report("### ###\nAnalysis".into(), "en-US"),
        "## Research report\n\n### ###\nAnalysis"
    );
}

pub async fn evaluate(
    text: String,
    prior: bool,
    private: bool,
    language: &str,
    review_input: Option<&crate::selection::review::Input>,
) -> Result<(String, String, String, String, Option<String>), String> {
    let parsed: Answer =
        serde_json::from_str(answer_json(&text)?).map_err(|_| INVALID_RESPONSE.to_string())?;
    if parsed.report.trim().is_empty() {
        return Err("Research report is empty".into());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(super::err)?;
    let mut sources = Vec::new();
    let mut verified_indices = Vec::new();
    for (index, c) in parsed.evidence.into_iter().take(8).enumerate() {
        let verified = !private && check(&client, &c).await;
        if verified {
            verified_indices.push(index);
        }
        sources.push(serde_json::json!({"url":c.url,"excerpt":c.excerpt,"published":c.published,"period":c.period,"verified":verified,"sourceCheckVersion":"document-text-1"}));
    }
    let changed = prior
        && !parsed.supporting_evidence.is_empty()
        && parsed
            .supporting_evidence
            .iter()
            .all(|i| verified_indices.contains(i))
        && !parsed.reason.trim().is_empty()
        && matches!(
            parsed.change.as_str(),
            "stronger" | "weaker" | "invalidated"
        );
    let selection_review = if let Some(input) = review_input {
        let draft = parsed
            .selection_review
            .ok_or("selection_review_missing_structured_output")?;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(super::err)?
            .as_millis() as i64;
        Some(
            serde_json::to_string(&crate::selection::review::evaluate(
                input, draft, &sources, now,
            )?)
            .map_err(super::err)?,
        )
    } else {
        None
    };
    Ok((
        titled_report(parsed.report, language),
        if changed {
            parsed.change
        } else {
            String::new()
        },
        if changed {
            parsed.reason
        } else {
            String::new()
        },
        serde_json::Value::Array(sources).to_string(),
        selection_review,
    ))
}
#[test]
fn verify_source_host_before_request() {
    assert!(permitted("https://www.szse.cn/a"));
    for url in [
        "http://www.sse.com.cn/a",
        "https://cninfo.com.cn.evil.test/a",
        "https://127.0.0.1/a",
        "https://user@www.sse.com.cn/a",
        "https://www.sse.com.cn:444/a",
    ] {
        assert!(!permitted(url));
    }
}
