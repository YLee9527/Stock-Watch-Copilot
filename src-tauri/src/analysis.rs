use std::time::{Duration, SystemTime, UNIX_EPOCH};

use keyring_core::{Entry, Error as KeyringError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::storage::{
    normalize_ai_analysis_timeout_ms, normalize_ai_analysis_provider_id, normalize_analysis_horizon,
    normalize_analysis_type, AiProviderStatusPayload, AppSettingsPayload, AppStorage,
    StockAnalysisReportPayload,
};

const OPENAI_COMPATIBLE_PROVIDER_ID: &str = "openai-compatible";
const KEYCHAIN_SERVICE: &str = "Stock Watch Copilot Pro";
const OPENAI_API_KEY_ACCOUNT: &str = "openai-compatible-api-key";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckAiProviderStatusRequest {
    provider_id: String,
    base_url: Option<String>,
    model: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveOpenAiCompatibleApiKeyRequest {
    api_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockAnalysisRequestPayload {
    stock_card_id: String,
    market: String,
    symbol: String,
    stock_name: String,
    current_quote: Option<Value>,
    quote_updated_at: Option<String>,
    planned_buy_price: Option<f64>,
    planned_sell_price: Option<f64>,
    near_price_threshold: f64,
    active_provider_id: String,
    recent_quote_cache: Vec<Value>,
    analysis_provider_id: String,
    analysis_type: String,
    analysis_horizon: String,
    analysis_depth: String,
    timeout_ms: i64,
    latest_analysis_result: Option<Value>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AiAnalysisOutput {
    quote_judgments: Vec<String>,
    news_judgments: Vec<String>,
    ai_reasoning: Vec<String>,
    reference_buy_range: PriceRange,
    reference_sell_range: PriceRange,
    risk_level: String,
    summary: String,
    key_reasons: Vec<String>,
    main_risks: Vec<String>,
    watch_points: Vec<String>,
    disclaimer: String,
    limitations: Vec<String>,
    news_snapshot: NewsSnapshot,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PriceRange {
    low: Option<f64>,
    high: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewsSnapshot {
    has_news_data: bool,
    news_data_updated_at: Option<String>,
    unavailable_reason: Option<String>,
    items: Vec<NewsItem>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewsItem {
    source_name: String,
    title: String,
    url: Option<String>,
    published_at: Option<String>,
    summary: String,
    relevance: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ChatCompletionResponse {
    choices: Vec<ChatCompletionChoice>,
}

#[derive(Debug, Deserialize)]
struct ChatCompletionChoice {
    message: ChatCompletionMessage,
}

#[derive(Debug, Deserialize)]
struct ChatCompletionMessage {
    content: Option<String>,
}

#[tauri::command]
pub fn check_ai_provider_status(
    storage: tauri::State<'_, AppStorage>,
    request: CheckAiProviderStatusRequest,
) -> Result<AiProviderStatusPayload, String> {
    let has_api_key = is_openai_compatible_api_key_configured_impl().unwrap_or(false);
    let status = check_openai_compatible_status(
        &request.provider_id,
        request.base_url.as_deref(),
        request.model.as_deref(),
        has_api_key,
    );
    storage.with_db(|db| db.save_ai_provider_status(status))
}

#[tauri::command]
pub fn save_openai_compatible_api_key(request: SaveOpenAiCompatibleApiKeyRequest) -> Result<bool, String> {
    let api_key = request.api_key.trim();
    if api_key.is_empty() {
        return Err("API key is empty".to_string());
    }
    openai_api_key_entry()?
        .set_password(api_key)
        .map_err(|error| format!("failed to save API key to keychain: {error}"))?;
    Ok(true)
}

#[tauri::command]
pub fn clear_openai_compatible_api_key() -> Result<bool, String> {
    let entry = openai_api_key_entry()?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(false),
        Err(error) => Err(format!("failed to clear API key from keychain: {error}")),
    }
}

#[tauri::command]
pub fn is_openai_compatible_api_key_configured() -> Result<bool, String> {
    is_openai_compatible_api_key_configured_impl()
}

#[tauri::command]
pub async fn run_stock_analysis(
    storage: tauri::State<'_, AppStorage>,
    request: StockAnalysisRequestPayload,
) -> Result<StockAnalysisReportPayload, String> {
    let started_at = now_iso();
    let report_id = create_analysis_id();
    let normalized_provider_id = normalize_ai_analysis_provider_id(&request.analysis_provider_id);
    let input_snapshot_json = serde_json::to_string(&request)
        .map_err(|error| format!("failed to encode analysis input snapshot: {error}"))?;

    if normalized_provider_id != OPENAI_COMPATIBLE_PROVIDER_ID {
        return save_failed_report(
            &storage,
            &request,
            report_id,
            started_at,
            input_snapshot_json,
            format!("AI provider is not implemented: {normalized_provider_id}"),
        );
    }

    let settings = storage.with_db(|db| db.load_app_settings())?;
    let api_key = match load_openai_compatible_api_key() {
        Ok(api_key) => api_key,
        Err(error) => {
            let status = check_openai_compatible_status(
                OPENAI_COMPATIBLE_PROVIDER_ID,
                Some(&settings.openai_compatible_base_url),
                Some(&settings.openai_compatible_model),
                false,
            );
            let _ = storage.with_db(|db| db.save_ai_provider_status(status));
            return save_failed_report(&storage, &request, report_id, started_at, input_snapshot_json, error);
        }
    };
    let provider_status = check_openai_compatible_status(
        OPENAI_COMPATIBLE_PROVIDER_ID,
        Some(&settings.openai_compatible_base_url),
        Some(&settings.openai_compatible_model),
        true,
    );
    if provider_status.status != "available" {
        let error = provider_status
            .error_message
            .clone()
            .unwrap_or_else(|| "OpenAI-compatible provider is unavailable".to_string());
        let _ = storage.with_db(|db| db.save_ai_provider_status(provider_status));
        return save_failed_report(&storage, &request, report_id, started_at, input_snapshot_json, error);
    }
    let _ = storage.with_db(|db| db.save_ai_provider_status(provider_status));

    let timeout_ms = normalize_ai_analysis_timeout_ms(request.timeout_ms);
    let output = run_openai_compatible_analysis(
        &settings,
        &api_key,
        &request,
        Duration::from_millis(timeout_ms as u64),
    )
    .await;

    match output {
        Ok(result) => save_success_report(
            &storage,
            &request,
            report_id,
            started_at,
            input_snapshot_json,
            result,
        ),
        Err(error) => save_failed_report(&storage, &request, report_id, started_at, input_snapshot_json, error),
    }
}

fn check_openai_compatible_status(
    provider_id: &str,
    base_url: Option<&str>,
    model: Option<&str>,
    has_api_key: bool,
) -> AiProviderStatusPayload {
    let checked_at = now_iso();
    let normalized_provider_id = normalize_ai_analysis_provider_id(provider_id);
    if normalized_provider_id != OPENAI_COMPATIBLE_PROVIDER_ID {
        return openai_status("unavailable", Some("Provider is not implemented".to_string()), checked_at);
    }
    if base_url.unwrap_or("").trim().is_empty() {
        return openai_status("unavailable", Some("Base URL is not configured".to_string()), checked_at);
    }
    if model.unwrap_or("").trim().is_empty() {
        return openai_status("unavailable", Some("Model is not configured".to_string()), checked_at);
    }
    if !has_api_key {
        return openai_status("unavailable", Some("API key is not configured".to_string()), checked_at);
    }

    openai_status("available", None, checked_at)
}

fn openai_status(status: &str, error_message: Option<String>, checked_at: String) -> AiProviderStatusPayload {
    AiProviderStatusPayload {
        provider_id: OPENAI_COMPATIBLE_PROVIDER_ID.to_string(),
        display_name: "OpenAI Compatible".to_string(),
        status: status.to_string(),
        version: None,
        executable_path: None,
        last_checked_at: Some(checked_at),
        error_message,
    }
}

fn openai_api_key_entry() -> Result<Entry, String> {
    keyring::use_native_store(false)
        .map_err(|error| format!("failed to initialize native keychain store: {error}"))?;
    Entry::new(KEYCHAIN_SERVICE, OPENAI_API_KEY_ACCOUNT)
        .map_err(|error| format!("failed to open API key keychain entry: {error}"))
}

fn is_openai_compatible_api_key_configured_impl() -> Result<bool, String> {
    match openai_api_key_entry()?.get_password() {
        Ok(api_key) => Ok(!api_key.trim().is_empty()),
        Err(KeyringError::NoEntry) => Ok(false),
        Err(error) => Err(format!("failed to read API key from keychain: {error}")),
    }
}

fn load_openai_compatible_api_key() -> Result<String, String> {
    match openai_api_key_entry()?.get_password() {
        Ok(api_key) if !api_key.trim().is_empty() => Ok(api_key),
        Ok(_) | Err(KeyringError::NoEntry) => Err("API key is not configured".to_string()),
        Err(error) => Err(format!("failed to read API key from keychain: {error}")),
    }
}

async fn run_openai_compatible_analysis(
    settings: &AppSettingsPayload,
    api_key: &str,
    request: &StockAnalysisRequestPayload,
    timeout: Duration,
) -> Result<AiAnalysisOutput, String> {
    let endpoint = normalize_chat_completions_url(&settings.openai_compatible_base_url)?;
    let body = build_chat_completion_request(&settings.openai_compatible_model, request)?;
    let client = reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|error| format!("failed to create OpenAI-compatible HTTP client: {error}"))?;
    let response = client
        .post(endpoint)
        .bearer_auth(api_key)
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|error| format!("OpenAI-compatible request failed: {error}"))?;
    let status = response.status();
    let raw = response
        .text()
        .await
        .map_err(|error| format!("failed to read OpenAI-compatible response: {error}"))?;
    if !status.is_success() {
        return Err(format!("OpenAI-compatible request failed with {status}: {}", trim_error_body(&raw)));
    }

    parse_chat_completion_output(&raw)
}

fn build_chat_completion_request(model: &str, request: &StockAnalysisRequestPayload) -> Result<Value, String> {
    let input_json = serde_json::to_string_pretty(request)
        .map_err(|error| format!("failed to encode analysis input: {error}"))?;
    let schema_json = serde_json::to_string_pretty(&analysis_output_schema())
        .map_err(|error| format!("failed to encode analysis schema: {error}"))?;
    Ok(json!({
        "model": model.trim(),
        "temperature": 0.2,
        "messages": [
            {
                "role": "system",
                "content": build_analysis_prompt(request)
            },
            {
                "role": "user",
                "content": format!(
                    "Input JSON:\n{}\n\nRequired JSON schema:\n{}\n\nReturn only valid JSON. Do not wrap it in Markdown.",
                    input_json,
                    schema_json
                )
            }
        ]
    }))
}

fn normalize_chat_completions_url(base_url: &str) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Base URL is not configured".to_string());
    }
    if trimmed.ends_with("/chat/completions") {
        return Ok(trimmed.to_string());
    }
    if trimmed.ends_with("/v1") {
        return Ok(format!("{trimmed}/chat/completions"));
    }
    Ok(format!("{trimmed}/v1/chat/completions"))
}

fn parse_chat_completion_output(raw: &str) -> Result<AiAnalysisOutput, String> {
    let response: ChatCompletionResponse = serde_json::from_str(raw)
        .map_err(|error| format!("OpenAI-compatible response JSON parse failed: {error}"))?;
    let content = response
        .choices
        .first()
        .and_then(|choice| choice.message.content.as_deref())
        .ok_or_else(|| "OpenAI-compatible response did not include assistant content".to_string())?;
    parse_analysis_output_text(content)
}

fn parse_analysis_output_text(raw: &str) -> Result<AiAnalysisOutput, String> {
    let json_text = extract_json_text(raw);
    let result: AiAnalysisOutput = serde_json::from_str(json_text)
        .map_err(|error| format!("AI output schema validation failed: {error}"))?;
    validate_analysis_output(&result)?;
    Ok(result)
}

fn extract_json_text(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(stripped) = trimmed.strip_prefix("```json") {
        return stripped.trim().trim_end_matches("```").trim();
    }
    if let Some(stripped) = trimmed.strip_prefix("```") {
        return stripped.trim().trim_end_matches("```").trim();
    }
    if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if start < end {
            return &trimmed[start..=end];
        }
    }
    trimmed
}

fn trim_error_body(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() > 1000 {
        format!("{}...", trimmed.chars().take(1000).collect::<String>())
    } else {
        trimmed.to_string()
    }
}

fn validate_analysis_output(result: &AiAnalysisOutput) -> Result<(), String> {
    if result.summary.trim().is_empty() {
        return Err("AI output schema validation failed: summary is empty".to_string());
    }
    if !matches!(
        result.risk_level.as_str(),
        "low" | "medium" | "high" | "veryHigh" | "unknown"
    ) {
        return Err("AI output schema validation failed: riskLevel is invalid".to_string());
    }
    let serialized = serde_json::to_string(result).unwrap_or_default();
    for forbidden in ["推荐买入", "推荐卖出", "必须买入", "必须卖出", "保证收益", "确定性收益"] {
        if serialized.contains(forbidden) {
            return Err(format!("AI output contains forbidden wording: {forbidden}"));
        }
    }
    Ok(())
}

fn save_success_report(
    storage: &tauri::State<'_, AppStorage>,
    request: &StockAnalysisRequestPayload,
    id: String,
    started_at: String,
    input_snapshot_json: String,
    result: AiAnalysisOutput,
) -> Result<StockAnalysisReportPayload, String> {
    let completed_at = now_iso();
    let news_snapshot_json = serde_json::to_string(&result.news_snapshot)
        .map_err(|error| format!("failed to encode news snapshot: {error}"))?;
    let result_json = serde_json::to_string(&result)
        .map_err(|error| format!("failed to encode AI analysis result: {error}"))?;
    let report = StockAnalysisReportPayload {
        id,
        stock_card_id: request.stock_card_id.clone(),
        market: request.market.clone(),
        symbol: request.symbol.clone(),
        stock_name: request.stock_name.clone(),
        analysis_provider: normalize_ai_analysis_provider_id(&request.analysis_provider_id),
        analysis_type: normalize_analysis_type(&request.analysis_type),
        analysis_horizon: normalize_analysis_horizon(&request.analysis_horizon),
        analysis_depth: normalize_analysis_type(&request.analysis_depth),
        input_snapshot_json,
        news_snapshot_json,
        result_json,
        summary: result.summary,
        risk_level: result.risk_level,
        reference_buy_low: result.reference_buy_range.low,
        reference_buy_high: result.reference_buy_range.high,
        reference_sell_low: result.reference_sell_range.low,
        reference_sell_high: result.reference_sell_range.high,
        has_news_data: result.news_snapshot.has_news_data,
        news_data_updated_at: result.news_snapshot.news_data_updated_at,
        quote_updated_at: request.quote_updated_at.clone(),
        analysis_started_at: started_at,
        analysis_completed_at: Some(completed_at.clone()),
        status: "success".to_string(),
        error_message: None,
        created_at: completed_at.clone(),
        updated_at: completed_at,
    };
    storage.with_db(|db| db.append_stock_analysis_report(report))
}

fn save_failed_report(
    storage: &tauri::State<'_, AppStorage>,
    request: &StockAnalysisRequestPayload,
    id: String,
    started_at: String,
    input_snapshot_json: String,
    error_message: String,
) -> Result<StockAnalysisReportPayload, String> {
    let completed_at = now_iso();
    let empty_news_snapshot = json!({
        "hasNewsData": false,
        "newsDataUpdatedAt": null,
        "unavailableReason": error_message,
        "items": []
    })
    .to_string();
    let report = StockAnalysisReportPayload {
        id,
        stock_card_id: request.stock_card_id.clone(),
        market: request.market.clone(),
        symbol: request.symbol.clone(),
        stock_name: request.stock_name.clone(),
        analysis_provider: normalize_ai_analysis_provider_id(&request.analysis_provider_id),
        analysis_type: normalize_analysis_type(&request.analysis_type),
        analysis_horizon: normalize_analysis_horizon(&request.analysis_horizon),
        analysis_depth: normalize_analysis_type(&request.analysis_depth),
        input_snapshot_json,
        news_snapshot_json: empty_news_snapshot,
        result_json: "{}".to_string(),
        summary: String::new(),
        risk_level: "unknown".to_string(),
        reference_buy_low: None,
        reference_buy_high: None,
        reference_sell_low: None,
        reference_sell_high: None,
        has_news_data: false,
        news_data_updated_at: None,
        quote_updated_at: request.quote_updated_at.clone(),
        analysis_started_at: started_at,
        analysis_completed_at: Some(completed_at.clone()),
        status: "failed".to_string(),
        error_message: Some(error_message),
        created_at: completed_at.clone(),
        updated_at: completed_at,
    };
    storage.with_db(|db| db.append_stock_analysis_report(report))
}

fn analysis_output_schema() -> Value {
    serde_json::from_str(
        r##"{
          "type": "object",
          "additionalProperties": false,
          "required": [
            "quoteJudgments",
            "newsJudgments",
            "aiReasoning",
            "referenceBuyRange",
            "referenceSellRange",
            "riskLevel",
            "summary",
            "keyReasons",
            "mainRisks",
            "watchPoints",
            "disclaimer",
            "limitations",
            "newsSnapshot"
          ],
          "properties": {
            "quoteJudgments": { "type": "array", "items": { "type": "string" } },
            "newsJudgments": { "type": "array", "items": { "type": "string" } },
            "aiReasoning": { "type": "array", "items": { "type": "string" } },
            "referenceBuyRange": { "$ref": "#/$defs/priceRange" },
            "referenceSellRange": { "$ref": "#/$defs/priceRange" },
            "riskLevel": { "type": "string", "enum": ["low", "medium", "high", "veryHigh", "unknown"] },
            "summary": { "type": "string" },
            "keyReasons": { "type": "array", "items": { "type": "string" } },
            "mainRisks": { "type": "array", "items": { "type": "string" } },
            "watchPoints": { "type": "array", "items": { "type": "string" } },
            "disclaimer": { "type": "string" },
            "limitations": { "type": "array", "items": { "type": "string" } },
            "newsSnapshot": {
              "type": "object",
              "additionalProperties": false,
              "required": ["hasNewsData", "newsDataUpdatedAt", "unavailableReason", "items"],
              "properties": {
                "hasNewsData": { "type": "boolean" },
                "newsDataUpdatedAt": { "type": ["string", "null"] },
                "unavailableReason": { "type": ["string", "null"] },
                "items": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["sourceName", "title", "url", "publishedAt", "summary", "relevance"],
                    "properties": {
                      "sourceName": { "type": "string" },
                      "title": { "type": "string" },
                      "url": { "type": ["string", "null"] },
                      "publishedAt": { "type": ["string", "null"] },
                      "summary": { "type": "string" },
                      "relevance": { "type": ["string", "null"] }
                    }
                  }
                }
              }
            }
          },
          "$defs": {
            "priceRange": {
              "type": "object",
              "additionalProperties": false,
              "required": ["low", "high"],
              "properties": {
                "low": { "type": ["number", "null"] },
                "high": { "type": ["number", "null"] }
              }
            }
          }
        }"##,
    )
    .expect("analysis output schema must be valid JSON")
}

fn build_analysis_prompt(request: &StockAnalysisRequestPayload) -> String {
    format!(
        r#"You are producing AI Watch research assistance for one stock in Stock Watch Copilot Pro.

Boundaries:
- Do not execute trades, place orders, connect to brokers, or automate browser actions.
- Use only the provided single-stock context plus public information you can legitimately reason about.
- Try to include latest public information: company news, announcements, earnings, industry news, policy messages, macro market messages, related sector dynamics, and major risk events.
- If latest news is unavailable or cannot be verified, set newsSnapshot.hasNewsData=false and explain the unavailable reason in limitations and newsSnapshot.unavailableReason.
- Do not fabricate news, announcements, earnings, or market messages.
- Separate quoteJudgments, newsJudgments, and aiReasoning.
- Use these compliant terms only: reference buy range, reference sell range, AI Watch, research assistance, risk warning, watch points, planned price suggestion.
- Never use these Chinese phrases: 推荐买入, 推荐卖出, 必须买入, 必须卖出, 保证收益, 确定性收益.
- Include a disclaimer that the result is only research assistance, not investment advice, not a trading instruction, and the user must judge and bear risk.

Analysis settings:
- stock: {} {} {}
- analysisType: {}
- analysisHorizon: {}
- analysisDepth: {}

Return only JSON matching the supplied schema."#,
        request.market,
        request.symbol,
        request.stock_name,
        request.analysis_type,
        request.analysis_horizon,
        request.analysis_depth
    )
}

fn create_analysis_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    format!("analysis-{nanos}")
}

fn now_iso() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default();
    format_unix_millis(millis)
}

fn format_unix_millis(millis: u128) -> String {
    millis.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openai_status_requires_base_url_model_and_key() {
        assert_eq!(
            check_openai_compatible_status("openai-compatible", None, Some("gpt-test"), true).status,
            "unavailable"
        );
        assert_eq!(
            check_openai_compatible_status("openai-compatible", Some("https://api.example.com/v1"), None, true).status,
            "unavailable"
        );
        assert_eq!(
            check_openai_compatible_status("openai-compatible", Some("https://api.example.com/v1"), Some("gpt-test"), false).status,
            "unavailable"
        );
        assert_eq!(
            check_openai_compatible_status("openai-compatible", Some("https://api.example.com/v1"), Some("gpt-test"), true).status,
            "available"
        );
    }

    #[test]
    fn normalizes_chat_completions_url() {
        assert_eq!(
            normalize_chat_completions_url("https://api.example.com").unwrap(),
            "https://api.example.com/v1/chat/completions"
        );
        assert_eq!(
            normalize_chat_completions_url("https://api.example.com/v1").unwrap(),
            "https://api.example.com/v1/chat/completions"
        );
        assert_eq!(
            normalize_chat_completions_url("https://api.example.com/v1/chat/completions").unwrap(),
            "https://api.example.com/v1/chat/completions"
        );
    }

    #[test]
    fn parses_chat_completion_json_output() {
        let output = serde_json::to_string(&sample_output("参考买入区间")).unwrap();
        let response = json!({
            "choices": [
                {
                    "message": {
                        "content": output
                    }
                }
            ]
        })
        .to_string();

        let result = parse_chat_completion_output(&response).unwrap();

        assert_eq!(result.summary, "参考买入区间");
    }

    #[test]
    fn rejects_malformed_chat_completion_output() {
        let response = json!({
            "choices": [
                {
                    "message": {
                        "content": "not json"
                    }
                }
            ]
        })
        .to_string();

        assert!(parse_chat_completion_output(&response).is_err());
    }

    #[test]
    fn validates_forbidden_analysis_wording() {
        let result = sample_output("推荐买入");

        assert!(validate_analysis_output(&result).is_err());
    }

    #[test]
    fn validates_successful_analysis_output() {
        let result = sample_output("参考买入区间");

        assert!(validate_analysis_output(&result).is_ok());
    }

    fn sample_output(summary: &str) -> AiAnalysisOutput {
        AiAnalysisOutput {
            quote_judgments: vec!["quote".to_string()],
            news_judgments: vec!["news unavailable".to_string()],
            ai_reasoning: vec!["reasoning".to_string()],
            reference_buy_range: PriceRange {
                low: Some(100.0),
                high: Some(110.0),
            },
            reference_sell_range: PriceRange {
                low: Some(130.0),
                high: Some(140.0),
            },
            risk_level: "unknown".to_string(),
            summary: summary.to_string(),
            key_reasons: vec!["reason".to_string()],
            main_risks: vec!["risk".to_string()],
            watch_points: vec!["watch".to_string()],
            disclaimer: "research assistance only; not investment advice or a trading instruction".to_string(),
            limitations: vec!["limited data".to_string()],
            news_snapshot: NewsSnapshot {
                has_news_data: false,
                news_data_updated_at: None,
                unavailable_reason: Some("unavailable".to_string()),
                items: vec![],
            },
        }
    }
}
