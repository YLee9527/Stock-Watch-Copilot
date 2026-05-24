use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

const DISCLAIMER: &str = "仅供研究和复盘参考，不构成投资建议。";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExternalRequest {
    pub provider_id: String,
    pub mode: Option<String>,
    pub api_key: Option<String>,
    pub model: Option<String>,
    pub timeout_ms: Option<u64>,
    pub context: AiExternalContext,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExternalContext {
    pub target_type: String,
    pub target_id: String,
    pub title: String,
    pub summary: String,
    pub severity: String,
    pub reasons: Vec<String>,
    pub risks: Vec<String>,
    pub watch_points: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AiExternalOutput {
    pub title: String,
    pub summary: String,
    pub severity: String,
    pub reasons: Vec<String>,
    pub risks: Vec<String>,
    pub watch_points: Vec<String>,
    pub disclaimer: String,
}

#[tauri::command]
pub async fn ai_interpret_external(request: AiExternalRequest) -> Result<AiExternalOutput, String> {
    call_provider(request, false).await
}

#[tauri::command]
pub async fn ai_test_provider(request: AiExternalRequest) -> Result<AiExternalOutput, String> {
    call_provider(request, true).await
}

async fn call_provider(mut request: AiExternalRequest, health_check: bool) -> Result<AiExternalOutput, String> {
    let api_key = request
        .api_key
        .take()
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "AI provider API key is not configured.".to_string())?;
    let timeout = Duration::from_millis(request.timeout_ms.unwrap_or(20_000).clamp(3_000, 60_000));
    let provider = effective_provider(&request.provider_id, request.mode.as_deref())?;
    let context = if health_check {
        AiExternalContext {
            target_type: "review".to_string(),
            target_id: "health-check".to_string(),
            title: "Provider health check".to_string(),
            summary: "Return a compact JSON health check for this AI provider.".to_string(),
            severity: "info".to_string(),
            reasons: vec!["Connectivity check only.".to_string()],
            risks: Vec::new(),
            watch_points: vec!["Return valid JSON.".to_string()],
        }
    } else {
        request.context
    };

    match provider.as_str() {
        "openai" => call_openai(&api_key, &request.model.unwrap_or_else(|| "gpt-5.2".to_string()), timeout, context).await,
        "anthropic" => call_anthropic(&api_key, &request.model.unwrap_or_else(|| "claude-sonnet-4-20250514".to_string()), timeout, context).await,
        _ => Err("Unsupported AI provider mode.".to_string()),
    }
}

fn effective_provider(provider_id: &str, mode: Option<&str>) -> Result<String, String> {
    match provider_id {
        "openai" => Ok("openai".to_string()),
        "anthropic" => Ok("anthropic".to_string()),
        "codex" if mode == Some("api-key") => Ok("openai".to_string()),
        "claude-code" if mode == Some("api-key") => Ok("anthropic".to_string()),
        "codex" | "claude-code" => Err("CLI mode is a safe placeholder in this release.".to_string()),
        _ => Err("Unsupported AI provider.".to_string()),
    }
}

async fn call_openai(api_key: &str, model: &str, timeout: Duration, context: AiExternalContext) -> Result<AiExternalOutput, String> {
    let client = reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|_| "AI HTTP client initialization failed.".to_string())?;
    let mut headers = HeaderMap::new();
    headers.insert(AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {api_key}")).map_err(|_| "Invalid AI API key format.".to_string())?);
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    let response = client
        .post("https://api.openai.com/v1/responses")
        .headers(headers)
        .json(&json!({
            "model": model,
            "input": [
                { "role": "system", "content": system_prompt() },
                { "role": "user", "content": context_prompt(&context) }
            ],
            "text": {
                "format": {
                    "type": "json_schema",
                    "name": "stock_watch_ai_interpretation",
                    "strict": true,
                    "schema": output_schema()
                }
            }
        }))
        .send()
        .await
        .map_err(|_| "OpenAI provider request failed.".to_string())?;
    if !response.status().is_success() {
        return Err(format!("OpenAI provider returned HTTP {}.", response.status().as_u16()));
    }
    let value: Value = response.json().await.map_err(|_| "OpenAI provider returned invalid JSON.".to_string())?;
    let text = extract_openai_text(&value).ok_or_else(|| "OpenAI provider returned no structured text.".to_string())?;
    parse_and_validate_output(&text)
}

async fn call_anthropic(api_key: &str, model: &str, timeout: Duration, context: AiExternalContext) -> Result<AiExternalOutput, String> {
    let client = reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|_| "AI HTTP client initialization failed.".to_string())?;

    // Anthropic structured-output support has changed across API revisions and models.
    // We first attempt a schema-shaped request without relying on assistant prefill. If
    // the API rejects that request, we fall back to a strict JSON prompt and still run
    // the same server-side JSON/schema/wording validation before returning anything.
    let structured_body = anthropic_body(model, &context, Some(output_schema()));
    match send_anthropic(&client, api_key, structured_body).await {
        Ok(text) => parse_and_validate_output(&text),
        Err(_) => {
            let prompt_body = anthropic_body(model, &context, None);
            let text = send_anthropic(&client, api_key, prompt_body).await?;
            parse_and_validate_output(&text)
        }
    }
}

async fn send_anthropic(client: &reqwest::Client, api_key: &str, body: Value) -> Result<String, String> {
    let response = client
        .post("https://api.anthropic.com/v1/messages")
        .header("x-api-key", api_key)
        .header("anthropic-version", "2023-06-01")
        .header(CONTENT_TYPE, "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|_| "Anthropic provider request failed.".to_string())?;
    if !response.status().is_success() {
        return Err(format!("Anthropic provider returned HTTP {}.", response.status().as_u16()));
    }
    let value: Value = response.json().await.map_err(|_| "Anthropic provider returned invalid JSON.".to_string())?;
    extract_anthropic_text(&value).ok_or_else(|| "Anthropic provider returned no text content.".to_string())
}

fn anthropic_body(model: &str, context: &AiExternalContext, schema: Option<Value>) -> Value {
    let mut body = json!({
        "model": model,
        "max_tokens": 900,
        "system": system_prompt(),
        "messages": [
            { "role": "user", "content": context_prompt(context) }
        ]
    });
    if let Some(schema) = schema {
        body["output_config"] = json!({
            "format": {
                "type": "json_schema",
                "name": "stock_watch_ai_interpretation",
                "schema": schema
            }
        });
    }
    body
}

fn system_prompt() -> &'static str {
    "You are Stock Watch Copilot. Return only compact JSON. Do not give trading instructions. Use research/review wording only."
}

fn context_prompt(context: &AiExternalContext) -> String {
    format!(
        "Create a JSON interpretation with fields title, summary, severity, reasons, risks, watchPoints, disclaimer.\n\
         Severity must be info, watch, or risk. Disclaimer must be exactly: {DISCLAIMER}\n\
         Context: targetType={}; targetId={}; title={}; summary={}; severity={}; reasons={:?}; risks={:?}; watchPoints={:?}",
        context.target_type,
        context.target_id,
        trim(&context.title),
        trim(&context.summary),
        context.severity,
        context.reasons.iter().map(|item| trim(item)).collect::<Vec<_>>(),
        context.risks.iter().map(|item| trim(item)).collect::<Vec<_>>(),
        context.watch_points.iter().map(|item| trim(item)).collect::<Vec<_>>(),
    )
}

fn output_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["title", "summary", "severity", "reasons", "risks", "watchPoints", "disclaimer"],
        "properties": {
            "title": { "type": "string" },
            "summary": { "type": "string" },
            "severity": { "type": "string", "enum": ["info", "watch", "risk"] },
            "reasons": { "type": "array", "items": { "type": "string" } },
            "risks": { "type": "array", "items": { "type": "string" } },
            "watchPoints": { "type": "array", "items": { "type": "string" } },
            "disclaimer": { "type": "string" }
        }
    })
}

fn parse_and_validate_output(text: &str) -> Result<AiExternalOutput, String> {
    let cleaned = text.trim().trim_start_matches("```json").trim_start_matches("```").trim_end_matches("```").trim();
    let output: AiExternalOutput = serde_json::from_str(cleaned).map_err(|_| "AI output is not valid JSON.".to_string())?;
    validate_output(&output)?;
    Ok(output)
}

fn validate_output(output: &AiExternalOutput) -> Result<(), String> {
    if output.title.trim().is_empty() || output.summary.trim().is_empty() {
        return Err("AI output is missing required text fields.".to_string());
    }
    if !matches!(output.severity.as_str(), "info" | "watch" | "risk") {
        return Err("AI output severity is invalid.".to_string());
    }
    if !output.disclaimer.contains(DISCLAIMER) {
        return Err("AI output disclaimer is missing.".to_string());
    }
    let combined = format!(
        "{} {} {} {} {} {}",
        output.title,
        output.summary,
        output.reasons.join(" "),
        output.risks.join(" "),
        output.watch_points.join(" "),
        output.disclaimer
    )
    .to_lowercase();
    if forbidden_phrases().iter().any(|phrase| combined.contains(phrase)) {
        return Err("AI output contains disallowed investment wording.".to_string());
    }
    Ok(())
}

fn forbidden_phrases() -> Vec<String> {
    vec![
        format!("建议{}", "买入"),
        format!("建议{}", "卖出"),
        format!("精准{}", "买点"),
        format!("精准{}", "卖点"),
        format!("必{}", "涨"),
        format!("稳{}", "赚"),
        format!("抄{}", "底"),
        format!("满{}", "仓"),
        format!("牛{}", "股"),
        format!("buy {}", "recommendation"),
        format!("sell {}", "recommendation"),
        format!("guaranteed {}", "profit"),
        format!("exact entry {}", "point"),
        format!("must {}", "rise"),
    ]
}

fn extract_openai_text(value: &Value) -> Option<String> {
    if let Some(text) = value.get("output_text").and_then(Value::as_str) {
        return Some(text.to_string());
    }
    value
        .get("output")?
        .as_array()?
        .iter()
        .flat_map(|item| item.get("content").and_then(Value::as_array).into_iter().flatten())
        .find_map(|content| content.get("text").and_then(Value::as_str).map(str::to_string))
}

fn extract_anthropic_text(value: &Value) -> Option<String> {
    value
        .get("content")?
        .as_array()?
        .iter()
        .find_map(|content| content.get("text").and_then(Value::as_str).map(str::to_string))
}

fn trim(value: &str) -> String {
    value.chars().take(500).collect()
}
