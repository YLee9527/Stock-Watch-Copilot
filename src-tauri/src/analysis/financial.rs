use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::models::{self, Scope};
use crate::storage::{normalize_ai_analysis_timeout_ms, AppStorage};

use super::{
    assistant_content, extract_json_text, request_chat_completion, uses_deepseek_thinking_mode,
    ChatCompletionResponse,
};

const INSTRUCTIONS: &str = r#"Interpret only the supplied Eastmoney consolidated financial data.
The evidence dates are period ends. yearToDate means from the start of each year, quarter means a single quarter, annual means the full fiscal year. yearQuarters compares individual quarters of one year. Amounts are in CNY hundred millions, grossMargin and yoy are percentages. Use only the values and precomputed comparisons. Omitted fields are unknown. Recognize growth, deterioration, divergence and sparse data. Do not fill gaps, assume a continuous change across missing periods, invent a cause, forecast, or give trading advice. No filings text is supplied. Use qualitative wording with no numerals, dates, amounts, or ratios in your observation text. The application displays exact financial evidence separately. Each observation must cite the evidence IDs that support it. Return only JSON: {"observations":[{"text":"one short sentence in the requested language","evidenceIds":["F1"]}]}. Provide one to three observations."#;

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    instrument: String,
    output_language: String,
    scope: AnalysisScope,
    basis: Basis,
    evidence: Vec<Evidence>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum AnalysisScope {
    Report,
    Trend,
    YearQuarters,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum Basis {
    Annual,
    Quarter,
    YearToDate,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Evidence {
    id: String,
    end: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    revenue: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    net_profit: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    gross_margin: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    operating_cash_flow: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    revenue_yoy: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    profit_yoy: Option<f64>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Observation {
    text: String,
    evidence_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct Output {
    observations: Vec<Observation>,
}

#[derive(Debug, Serialize)]
pub struct Analysis {
    model: String,
    observations: Vec<Observation>,
}

fn validate_input(request: &Request) -> Result<(), &'static str> {
    let mut instrument = request.instrument.split(':');
    let valid_instrument = instrument.next() == Some("CN")
        && matches!(instrument.next(), Some("SH" | "SZ" | "BJ"))
        && instrument.next().is_some_and(|symbol| {
            symbol.len() == 6 && symbol.bytes().all(|ch| ch.is_ascii_digit())
        })
        && instrument.next().is_none();
    let valid_count = match request.scope {
        AnalysisScope::Report => (1..=2).contains(&request.evidence.len()),
        AnalysisScope::Trend => (2..=8).contains(&request.evidence.len()),
        AnalysisScope::YearQuarters => {
            (2..=4).contains(&request.evidence.len()) && matches!(request.basis, Basis::Quarter)
        }
    };
    if !valid_instrument
        || !valid_count
        || !matches!(request.output_language.as_str(), "zh-CN" | "en")
    {
        return Err("invalidInput");
    }
    let mut seen = [false; 8];
    let mut previous = "";
    let within_year = matches!(request.scope, AnalysisScope::YearQuarters);
    for item in &request.evidence {
        let id = item
            .id
            .strip_prefix('F')
            .filter(|id| id.len() == 1)
            .and_then(|id| id.parse::<usize>().ok())
            .and_then(|id| id.checked_sub(1))
            .filter(|id| *id < seen.len())
            .ok_or("invalidInput")?;
        let month_day = item.end.get(5..);
        let valid_year = item.end.get(..5).is_some_and(|prefix| {
            let year = prefix.as_bytes();
            (prefix.starts_with("19") || prefix.starts_with("20"))
                && year[2..4].iter().all(u8::is_ascii_digit)
                && year[4] == b'-'
        });
        let mismatched_period = !previous.is_empty()
            && if within_year {
                previous.get(..4) != item.end.get(..4)
            } else {
                previous.get(5..) != month_day
            };
        if std::mem::replace(&mut seen[id], true)
            || item.end.len() != 10
            || !valid_year
            || !matches!(month_day, Some("03-31" | "06-30" | "09-30" | "12-31"))
            || (matches!(request.basis, Basis::Annual) && month_day != Some("12-31"))
            || mismatched_period
            || previous >= item.end.as_str()
            || [item.revenue, item.net_profit, item.operating_cash_flow]
                .iter()
                .all(Option::is_none)
        {
            return Err("invalidInput");
        }
        previous = item.end.as_str();
    }
    Ok(())
}

fn parse_output(content: &str, evidence: &[Evidence]) -> Result<Vec<Observation>, &'static str> {
    if content.len() > 8_192 {
        return Err("invalidResponse");
    }
    let output: Output =
        serde_json::from_str(extract_json_text(content)).map_err(|_| "invalidResponse")?;
    if !(1..=3).contains(&output.observations.len())
        || output.observations.iter().any(|item| {
            let text = item.text.trim();
            text.is_empty()
                || text.chars().count() > 240
                || text.chars().any(char::is_numeric)
                || !(1..=8).contains(&item.evidence_ids.len())
                || item
                    .evidence_ids
                    .iter()
                    .any(|id| !evidence.iter().any(|reference| reference.id == *id))
        })
    {
        return Err("invalidResponse");
    }
    Ok(output.observations)
}

#[tauri::command]
pub async fn run_financial_ai_analysis(
    app: tauri::AppHandle,
    storage: tauri::State<'_, AppStorage>,
    request: Request,
) -> Result<Analysis, String> {
    validate_input(&request)?;
    let (route, timeout) = storage
        .with_db(|db| {
            let route = models::require_route(&db.connection, Scope::Analysis)?;
            let settings = db.load_app_settings()?;
            let millis = normalize_ai_analysis_timeout_ms(settings.ai_analysis_timeout_ms);
            Ok((route, Duration::from_millis(millis as u64)))
        })
        .map_err(|_| "modelUnavailable")?;
    let key = models::credential(&route.base, Ok(route.account))
        .await
        .map_err(|_| "modelUnavailable")?;
    let input = serde_json::to_string(&request).map_err(|_| "invalidInput")?;
    let mut body = json!({
        "model": route.model,
        "max_tokens": 640,
        "response_format": { "type": "json_object" },
        "messages": [
            { "role": "system", "content": INSTRUCTIONS },
            { "role": "user", "content": input }
        ]
    });
    let _activity = crate::model_activity::Request::cloud(&app, &route.base, &route.model);
    let content = if route.base == crate::chatgpt::BASE {
        crate::chatgpt::complete(&key, &body, timeout)
            .await
            .map_err(|_| "requestFailed")?
    } else {
        if uses_deepseek_thinking_mode(&route.base) {
            body["thinking"] = json!({ "type": "disabled" });
        }
        let raw = request_chat_completion(&route.base, &key, &body, timeout)
            .await
            .map_err(|_| "requestFailed")?;
        let response: ChatCompletionResponse =
            serde_json::from_str(&raw).map_err(|_| "invalidResponse")?;
        assistant_content(&response, "Financial AI").map_err(|_| "invalidResponse")?
    };
    Ok(Analysis {
        model: route.model,
        observations: parse_output(&content, &request.evidence)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Request {
        serde_json::from_value(json!({
            "instrument": "CN:SZ:002463", "outputLanguage": "zh-CN",
            "scope": "trend", "basis": "annual", "evidence": [
                {"id": "F1", "end": "2024-12-31", "revenue": 100},
                {"id": "F2", "end": "2025-12-31", "revenue": 130, "revenueYoy": 30}
            ]
        }))
        .unwrap()
    }

    #[test]
    fn validates_evidence_dates_and_scope() {
        let mut request = sample();
        assert!(validate_input(&request).is_ok());
        request.evidence[0].end = "2024-09-30".into();
        assert_eq!(validate_input(&request), Err("invalidInput"));
        request.evidence[0].end = "2024-12-31".into();
        request.evidence[1].id = "F1".into();
        assert_eq!(validate_input(&request), Err("invalidInput"));
    }

    #[test]
    fn validates_quarters_of_a_single_year() {
        let mut request = sample();
        request.scope = AnalysisScope::YearQuarters;
        request.basis = Basis::Quarter;
        request.evidence[0].end = "2025-03-31".into();
        assert!(validate_input(&request).is_ok());
        request.evidence[0].end = "2024-03-31".into();
        assert_eq!(validate_input(&request), Err("invalidInput"));
        request.evidence[0].end = "2025-03-31".into();
        request.basis = Basis::YearToDate;
        assert_eq!(validate_input(&request), Err("invalidInput"));
    }

    #[test]
    fn accepts_fenced_json_and_rejects_invalid_citations_or_amounts() {
        let sample = sample();
        let valid = r#"{"observations":[{"text":"营收增长。","evidenceIds":["F1","F2"]}]}"#;
        assert!(parse_output(&format!("```json\n{valid}\n```"), &sample.evidence).is_ok());
        for invalid in [
            valid.replace("F2", "F3"),
            valid.replace("营收增长", "营收增长30%"),
        ] {
            assert!(parse_output(&invalid, &sample.evidence).is_err());
        }
    }
}
