use std::time::{Duration, SystemTime, UNIX_EPOCH};

use keyring::{Entry, Error as KeyringError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::storage::{
    normalize_ai_analysis_provider_id, normalize_ai_analysis_timeout_ms,
    normalize_analysis_horizon, normalize_analysis_type, AiProviderStatusPayload,
    AppSettingsPayload, AppStorage, StockAnalysisReportPayload, TechnicalAiReportPayload,
};

const OPENAI_COMPATIBLE_PROVIDER_ID: &str = "openai-compatible";
const KEYCHAIN_SERVICE: &str = "Stock Watch Copilot Pro";
const OPENAI_API_KEY_ACCOUNT: &str = "openai-compatible-api-key";
const DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT: &str = r#"You are the optional technical-analysis Copilot for Stock Watch Copilot Pro.

Use only the supplied quote, deterministic technicalAnalysis, technicalInterpretation, support/resistance zones, planned prices, and watch conditions.
Do not recalculate indicators, infer from a chart image, add news, invent prices, or introduce facts absent from the input.
Every substantive statement must cite one or more IDs from evidenceIds. Never return an unknown evidence ID.
Explain technical state and conditional observations only. Do not give buy/sell recommendations, trading instructions, certainty claims, future-return guarantees, or upward/downward probabilities.
Do not describe an internal score as a probability. Planned prices may only be described by their technical location.
The disclaimer must state that this is technical research assistance, not investment advice or a trading instruction."#;
const DEFAULT_AI_ANALYSIS_SYSTEM_PROMPT: &str = r#"You are producing AI Watch research assistance for one stock in Stock Watch Copilot Pro.

Boundaries:
- Do not execute trades, place orders, connect to brokers, or automate browser actions.
- Use only the provided single-stock context and the supplied newsSnapshot. Do not add public information from memory or outside the request.
- Treat newsSnapshot as authoritative. If it has no usable items, explain that limitation instead of inventing news.
- Do not fabricate news, announcements, earnings, or market messages.
- Separate quoteJudgments, newsJudgments, and aiReasoning.
- Use these compliant terms only: reference buy range, reference sell range, AI Watch, research assistance, risk warning, watch points, planned price suggestion.
- Never use these Chinese phrases: 推荐买入, 推荐卖出, 必须买入, 必须卖出, 保证收益, 确定性收益.
- Include a disclaimer that the result is only research assistance, not investment advice, not a trading instruction, and the user must judge and bear risk."#;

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

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPromptDefaultsPayload {
    ai_analysis_prompt: String,
    technical_ai_prompt: String,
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
    quote_provider_id: String,
    recent_quote_cache: Vec<Value>,
    analysis_provider_id: String,
    output_language: String,
    analysis_type: String,
    analysis_horizon: String,
    analysis_depth: String,
    timeout_ms: i64,
    #[serde(default = "unavailable_news_snapshot")]
    news_snapshot: NewsSnapshot,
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalAiRequestPayload {
    stock_card_id: String,
    market: String,
    symbol: String,
    stock_name: String,
    interval: String,
    chart_provider_id: String,
    analysis_provider_id: String,
    model: String,
    output_language: String,
    timeout_ms: i64,
    rules_version: String,
    ai_contract_version: String,
    source_fingerprint: String,
    analysis_input_fingerprint: String,
    ai_input_fingerprint: String,
    quote: Value,
    #[serde(default)]
    chart_image: Option<TechnicalAiChartImagePayload>,
    planned_buy_price: Option<f64>,
    planned_sell_price: Option<f64>,
    analysis: Value,
    interpretation: Value,
    evidence_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TechnicalAiChartImagePayload {
    mime_type: String,
    data_url: String,
    width: u32,
    height: u32,
    source_fingerprint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TechnicalAiStatement {
    text: String,
    evidence_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TechnicalAiOutput {
    summary: TechnicalAiStatement,
    reasons: Vec<TechnicalAiStatement>,
    planned_buy_commentary: Option<TechnicalAiStatement>,
    planned_sell_commentary: Option<TechnicalAiStatement>,
    watch_points: Vec<TechnicalAiStatement>,
    risks: Vec<TechnicalAiStatement>,
    limitations: Vec<String>,
    disclaimer: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PriceRange {
    low: Option<f64>,
    high: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewsSnapshot {
    has_news_data: bool,
    news_data_updated_at: Option<String>,
    unavailable_reason: Option<String>,
    items: Vec<NewsItem>,
    #[serde(default)]
    sources: Vec<NewsSourceSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewsItem {
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    cache_state: Option<String>,
    source_name: String,
    title: String,
    url: Option<String>,
    published_at: Option<String>,
    summary: String,
    relevance: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewsSourceSnapshot {
    category: String,
    state: String,
    fetched_at: Option<String>,
    error_message: Option<String>,
}

fn unavailable_news_snapshot() -> NewsSnapshot {
    NewsSnapshot {
        has_news_data: false,
        news_data_updated_at: None,
        unavailable_reason: Some("Latest news unavailable".to_string()),
        items: vec![],
        sources: vec![],
    }
}

#[derive(Debug, Deserialize)]
struct ChatCompletionResponse {
    choices: Vec<ChatCompletionChoice>,
}

#[derive(Debug, Deserialize)]
struct ChatCompletionChoice {
    message: ChatCompletionMessage,
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ChatCompletionMessage {
    content: Option<Value>,
    refusal: Option<String>,
    reasoning_content: Option<String>,
}

#[tauri::command]
pub fn check_ai_provider_status(
    storage: tauri::State<'_, AppStorage>,
    request: CheckAiProviderStatusRequest,
) -> Result<AiProviderStatusPayload, String> {
    let has_api_key = crate::models::active_key(&storage).is_ok_and(|key| !key.trim().is_empty());
    let status = check_openai_compatible_status(
        &request.provider_id,
        request.base_url.as_deref(),
        request.model.as_deref(),
        has_api_key,
    );
    storage.with_db(|db| db.save_ai_provider_status(status))
}

#[tauri::command]
pub fn save_openai_compatible_api_key(
    request: SaveOpenAiCompatibleApiKeyRequest,
) -> Result<bool, String> {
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
pub fn load_ai_prompt_defaults() -> AiPromptDefaultsPayload {
    AiPromptDefaultsPayload {
        ai_analysis_prompt: DEFAULT_AI_ANALYSIS_SYSTEM_PROMPT.to_string(),
        technical_ai_prompt: DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT.to_string(),
    }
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

    let (settings, key) = storage.with_db(|db| {
        let settings = db.load_app_settings()?;
        let key = crate::models::active_account(&db.connection)?
            .ok_or_else(|| "Select a model in Settings → Models".to_string())
            .and_then(|account| crate::models::read_key(&account));
        Ok((settings, key))
    })?;
    let api_key = match key {
        Ok(api_key) => api_key,
        Err(error) => {
            let status = check_openai_compatible_status(
                OPENAI_COMPATIBLE_PROVIDER_ID,
                Some(&settings.openai_compatible_base_url),
                Some(&settings.openai_compatible_model),
                false,
            );
            let _ = storage.with_db(|db| db.save_ai_provider_status(status));
            return save_failed_report(
                &storage,
                &request,
                report_id,
                started_at,
                input_snapshot_json,
                error,
            );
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
        return save_failed_report(
            &storage,
            &request,
            report_id,
            started_at,
            input_snapshot_json,
            error,
        );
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
        Err(error) => save_failed_report(
            &storage,
            &request,
            report_id,
            started_at,
            input_snapshot_json,
            error,
        ),
    }
}

#[tauri::command]
pub async fn run_technical_ai_analysis(
    storage: tauri::State<'_, AppStorage>,
    request: TechnicalAiRequestPayload,
) -> Result<TechnicalAiReportPayload, String> {
    let started_at = now_iso();
    let report_id = create_technical_analysis_id();
    let input_snapshot_json = technical_ai_input_snapshot_json(&request)?;
    let quote_snapshot_json = serde_json::to_string(&request.quote)
        .map_err(|error| format!("failed to encode technical AI quote: {error}"))?;
    let normalized_provider_id = normalize_ai_analysis_provider_id(&request.analysis_provider_id);
    if let Err(error) = validate_technical_ai_chart_image(request.chart_image.as_ref()) {
        return save_failed_technical_report(
            &storage,
            &request,
            report_id,
            started_at,
            quote_snapshot_json,
            input_snapshot_json,
            error,
        );
    }
    if normalized_provider_id != OPENAI_COMPATIBLE_PROVIDER_ID {
        return save_failed_technical_report(
            &storage,
            &request,
            report_id,
            started_at,
            quote_snapshot_json,
            input_snapshot_json,
            format!("AI provider is not implemented: {normalized_provider_id}"),
        );
    }
    let (settings, key) = storage.with_db(|db| {
        let settings = db.load_app_settings()?;
        let key = crate::models::active_account(&db.connection)?
            .ok_or_else(|| "Select a model in Settings → Models".to_string())
            .and_then(|account| crate::models::read_key(&account));
        Ok((settings, key))
    })?;
    let api_key = match key {
        Ok(value) => value,
        Err(error) => {
            return save_failed_technical_report(
                &storage,
                &request,
                report_id,
                started_at,
                quote_snapshot_json,
                input_snapshot_json,
                error,
            )
        }
    };
    let provider_status = check_openai_compatible_status(
        OPENAI_COMPATIBLE_PROVIDER_ID,
        Some(&settings.openai_compatible_base_url),
        Some(&settings.openai_compatible_model),
        true,
    );
    if provider_status.status != "available" {
        return save_failed_technical_report(
            &storage,
            &request,
            report_id,
            started_at,
            quote_snapshot_json,
            input_snapshot_json,
            provider_status
                .error_message
                .unwrap_or_else(|| "OpenAI-compatible provider is unavailable".to_string()),
        );
    }
    let timeout =
        Duration::from_millis(normalize_ai_analysis_timeout_ms(request.timeout_ms) as u64);
    match run_openai_compatible_technical_analysis(&settings, &api_key, &request, timeout).await {
        Ok(output) => save_success_technical_report(
            &storage,
            &request,
            report_id,
            started_at,
            quote_snapshot_json,
            input_snapshot_json,
            output,
        ),
        Err(error) => save_failed_technical_report(
            &storage,
            &request,
            report_id,
            started_at,
            quote_snapshot_json,
            input_snapshot_json,
            error,
        ),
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
        return openai_status(
            "unavailable",
            Some("Provider is not implemented".to_string()),
            checked_at,
        );
    }
    if base_url.unwrap_or("").trim().is_empty() {
        return openai_status(
            "unavailable",
            Some("Base URL is not configured".to_string()),
            checked_at,
        );
    }
    if model.unwrap_or("").trim().is_empty() {
        return openai_status(
            "unavailable",
            Some("Model is not configured".to_string()),
            checked_at,
        );
    }
    if !has_api_key {
        return openai_status(
            "unavailable",
            Some("API key is not configured".to_string()),
            checked_at,
        );
    }

    openai_status("available", None, checked_at)
}

fn openai_status(
    status: &str,
    error_message: Option<String>,
    checked_at: String,
) -> AiProviderStatusPayload {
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

async fn run_openai_compatible_analysis(
    settings: &AppSettingsPayload,
    api_key: &str,
    request: &StockAnalysisRequestPayload,
    timeout: Duration,
) -> Result<AiAnalysisOutput, String> {
    let endpoint = normalize_chat_completions_url(&settings.openai_compatible_base_url)?;
    let body = build_chat_completion_request(
        &settings.openai_compatible_model,
        request,
        &settings.ai_analysis_prompt,
    )?;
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
        return Err(format!(
            "OpenAI-compatible request failed with {status}: {}",
            trim_error_body(&raw)
        ));
    }

    parse_chat_completion_output(&raw)
}

async fn run_openai_compatible_technical_analysis(
    settings: &AppSettingsPayload,
    api_key: &str,
    request: &TechnicalAiRequestPayload,
    timeout: Duration,
) -> Result<TechnicalAiOutput, String> {
    let endpoint = normalize_chat_completions_url(&settings.openai_compatible_base_url)?;
    let input_json = technical_ai_input_snapshot_json(request)?;
    let schema_json = serde_json::to_string_pretty(&technical_ai_output_schema())
        .map_err(|error| format!("failed to encode technical AI schema: {error}"))?;
    let input_text = format!(
        "Input JSON:\n{}\n\nRequired JSON schema:\n{}\n\nReturn only valid JSON. Do not wrap it in Markdown.",
        input_json, schema_json
    );
    let user_content = match &request.chart_image {
        Some(image) => json!([
            { "type": "text", "text": input_text },
            { "type": "image_url", "image_url": { "url": image.data_url, "detail": "high" } }
        ]),
        None => json!(input_text),
    };
    let mut body = json!({
        "model": settings.openai_compatible_model.trim(),
        "temperature": 0.2,
        "max_tokens": 8192,
        "response_format": { "type": "json_object" },
        "messages": [
            { "role": "system", "content": build_technical_ai_prompt(request, &settings.technical_ai_prompt) },
            { "role": "user", "content": user_content }
        ]
    });
    if uses_deepseek_thinking_mode(&settings.openai_compatible_base_url) {
        body["thinking"] = json!({ "type": "disabled" });
    }
    let client = reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|error| format!("failed to create technical AI HTTP client: {error}"))?;
    let response = client
        .post(endpoint)
        .bearer_auth(api_key)
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|error| format!("technical AI request failed: {error}"))?;
    let status = response.status();
    let raw = response
        .text()
        .await
        .map_err(|error| format!("failed to read technical AI response: {error}"))?;
    if !status.is_success() {
        return Err(format!(
            "technical AI request failed with {status}: {}",
            trim_error_body(&raw)
        ));
    }
    parse_technical_ai_response(&raw, &request.evidence_ids)
}

fn parse_technical_ai_response(
    raw: &str,
    evidence_ids: &[String],
) -> Result<TechnicalAiOutput, String> {
    let response: ChatCompletionResponse = serde_json::from_str(raw)
        .map_err(|error| format!("technical AI response JSON parse failed: {error}"))?;
    let content = assistant_content(&response, "technical AI")?;
    let output: TechnicalAiOutput = serde_json::from_str(extract_json_text(&content))
        .map_err(|error| format!("technical AI output schema validation failed: {error}"))?;
    validate_technical_ai_output(&output, evidence_ids)?;
    Ok(output)
}

fn validate_technical_ai_output(
    output: &TechnicalAiOutput,
    evidence_ids: &[String],
) -> Result<(), String> {
    if output.summary.text.trim().is_empty() || output.disclaimer.trim().is_empty() {
        return Err("technical AI output requires summary and disclaimer".to_string());
    }
    let valid_evidence = |statement: &TechnicalAiStatement| {
        !statement.text.trim().is_empty()
            && !statement.evidence_ids.is_empty()
            && statement
                .evidence_ids
                .iter()
                .all(|id| evidence_ids.contains(id))
    };
    let statements = std::iter::once(&output.summary)
        .chain(output.reasons.iter())
        .chain(output.planned_buy_commentary.iter())
        .chain(output.planned_sell_commentary.iter())
        .chain(output.watch_points.iter())
        .chain(output.risks.iter());
    if !statements.clone().all(valid_evidence) {
        return Err("technical AI output contains empty or unknown evidence IDs".to_string());
    }
    let serialized = serde_json::to_string(output).unwrap_or_default();
    for forbidden in [
        "推荐买入",
        "推荐卖出",
        "必须买入",
        "必须卖出",
        "保证上涨",
        "保证下跌",
        "上涨概率",
        "下跌概率",
        "guaranteed return",
        "buy recommendation",
        "sell recommendation",
    ] {
        if serialized
            .to_lowercase()
            .contains(&forbidden.to_lowercase())
        {
            return Err(format!(
                "technical AI output contains forbidden wording: {forbidden}"
            ));
        }
    }
    Ok(())
}

fn build_technical_ai_prompt(
    request: &TechnicalAiRequestPayload,
    configured_prompt: &str,
) -> String {
    format!(
        r#"{}

{}

Stock: {} {} {}
Interval: {}
Technical rules: {}
AI contract: {}
Chart image: {}

Return only JSON matching the supplied schema."#,
        effective_system_prompt(configured_prompt, DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT),
        output_language_instruction(&request.output_language),
        request.market,
        request.symbol,
        request.stock_name,
        request.interval,
        request.rules_version,
        request.ai_contract_version,
        if request.chart_image.is_some() {
            "An attached chart image is supplementary context only. Ground every statement in the supplied analytical evidence IDs; do not infer unsupported facts from the image alone."
        } else {
            "No chart image is attached."
        },
    )
}

fn technical_ai_input_snapshot_json(request: &TechnicalAiRequestPayload) -> Result<String, String> {
    let mut value = serde_json::to_value(request)
        .map_err(|error| format!("failed to encode technical AI input: {error}"))?;
    if let Some(image) = value.get_mut("chartImage").and_then(Value::as_object_mut) {
        image.remove("dataUrl");
    }
    serde_json::to_string_pretty(&value)
        .map_err(|error| format!("failed to encode technical AI input: {error}"))
}

fn validate_technical_ai_chart_image(
    image: Option<&TechnicalAiChartImagePayload>,
) -> Result<(), String> {
    let Some(image) = image else {
        return Ok(());
    };
    if image.mime_type != "image/png" || !image.data_url.starts_with("data:image/png;base64,") {
        return Err("technical AI chart image must be a PNG data URL".to_string());
    }
    if image.width == 0 || image.height == 0 || image.width > 2048 || image.height > 2048 {
        return Err("technical AI chart image dimensions are invalid".to_string());
    }
    if image.data_url.len() > 6_000_000 {
        return Err("technical AI chart image exceeds the inline request limit".to_string());
    }
    if image.source_fingerprint.trim().is_empty() {
        return Err("technical AI chart image source fingerprint is missing".to_string());
    }
    Ok(())
}

fn technical_ai_output_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["summary", "reasons", "plannedBuyCommentary", "plannedSellCommentary", "watchPoints", "risks", "limitations", "disclaimer"],
        "properties": {
            "summary": { "$ref": "#/$defs/statement" },
            "reasons": { "type": "array", "items": { "$ref": "#/$defs/statement" } },
            "plannedBuyCommentary": { "anyOf": [{ "$ref": "#/$defs/statement" }, { "type": "null" }] },
            "plannedSellCommentary": { "anyOf": [{ "$ref": "#/$defs/statement" }, { "type": "null" }] },
            "watchPoints": { "type": "array", "items": { "$ref": "#/$defs/statement" } },
            "risks": { "type": "array", "items": { "$ref": "#/$defs/statement" } },
            "limitations": { "type": "array", "items": { "type": "string" } },
            "disclaimer": { "type": "string" }
        },
        "$defs": {
            "statement": {
                "type": "object",
                "additionalProperties": false,
                "required": ["text", "evidenceIds"],
                "properties": {
                    "text": { "type": "string" },
                    "evidenceIds": { "type": "array", "minItems": 1, "items": { "type": "string" } }
                }
            }
        }
    })
}

fn build_chat_completion_request(
    model: &str,
    request: &StockAnalysisRequestPayload,
    configured_prompt: &str,
) -> Result<Value, String> {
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
                "content": build_analysis_prompt(request, configured_prompt)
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
    let content = assistant_content(&response, "OpenAI-compatible")?;
    parse_analysis_output_text(&content)
}

fn assistant_content(response: &ChatCompletionResponse, context: &str) -> Result<String, String> {
    let choice = response
        .choices
        .first()
        .ok_or_else(|| format!("{context} response did not include any choices"))?;
    if let Some(refusal) = choice
        .message
        .refusal
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        return Err(format!(
            "{context} response was refused: {}",
            trim_error_body(refusal)
        ));
    }
    let content = match choice.message.content.as_ref() {
        Some(Value::String(value)) => value.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter_map(|part| {
                part.get("text")
                    .and_then(Value::as_str)
                    .or_else(|| part.get("content").and_then(Value::as_str))
            })
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    };
    if content.trim().is_empty() {
        let finish_reason = choice.finish_reason.as_deref().unwrap_or("unknown");
        let reasoning_state = if choice
            .message
            .reasoning_content
            .as_deref()
            .is_some_and(|value| !value.trim().is_empty())
        {
            "; reasoning content was present"
        } else {
            ""
        };
        return Err(format!(
            "{context} response content was empty (finish reason: {finish_reason}{reasoning_state})"
        ));
    }
    Ok(content)
}

fn uses_deepseek_thinking_mode(base_url: &str) -> bool {
    base_url
        .trim()
        .to_ascii_lowercase()
        .contains("api.deepseek.com")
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
    for forbidden in [
        "推荐买入",
        "推荐卖出",
        "必须买入",
        "必须卖出",
        "保证收益",
        "确定性收益",
    ] {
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
    let news_snapshot_json = serde_json::to_string(&request.news_snapshot)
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
        has_news_data: request.news_snapshot.has_news_data,
        news_data_updated_at: request.news_snapshot.news_data_updated_at.clone(),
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
    let news_snapshot_json = serde_json::to_string(&request.news_snapshot)
        .map_err(|error| format!("failed to encode news snapshot: {error}"))?;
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
        result_json: "{}".to_string(),
        summary: String::new(),
        risk_level: "unknown".to_string(),
        reference_buy_low: None,
        reference_buy_high: None,
        reference_sell_low: None,
        reference_sell_high: None,
        has_news_data: request.news_snapshot.has_news_data,
        news_data_updated_at: request.news_snapshot.news_data_updated_at.clone(),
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
            "limitations"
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
            "limitations": { "type": "array", "items": { "type": "string" } }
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

fn build_analysis_prompt(request: &StockAnalysisRequestPayload, configured_prompt: &str) -> String {
    format!(
        r#"{}

{}

Analysis settings:
- stock: {} {} {}
- analysisType: {}
- analysisHorizon: {}
- analysisDepth: {}

Return only JSON matching the supplied schema."#,
        effective_system_prompt(configured_prompt, DEFAULT_AI_ANALYSIS_SYSTEM_PROMPT),
        output_language_instruction(&request.output_language),
        request.market,
        request.symbol,
        request.stock_name,
        request.analysis_type,
        request.analysis_horizon,
        request.analysis_depth
    )
}

fn effective_system_prompt<'a>(
    configured_prompt: &'a str,
    default_prompt: &'static str,
) -> &'a str {
    let trimmed = configured_prompt.trim();
    if trimmed.is_empty() {
        default_prompt
    } else {
        trimmed
    }
}

fn output_language_instruction(language: &str) -> &'static str {
    if language == "en-US" {
        "Write every user-facing natural-language string in English. Keep JSON property names and schema-defined enum/code values unchanged."
    } else {
        "Write every user-facing natural-language string in Simplified Chinese. Keep JSON property names and schema-defined enum/code values unchanged."
    }
}

fn save_success_technical_report(
    storage: &tauri::State<'_, AppStorage>,
    request: &TechnicalAiRequestPayload,
    id: String,
    started_at: String,
    quote_snapshot_json: String,
    input_snapshot_json: String,
    output: TechnicalAiOutput,
) -> Result<TechnicalAiReportPayload, String> {
    let completed_at = now_iso();
    let result_json = serde_json::to_string(&output)
        .map_err(|error| format!("failed to encode technical AI output: {error}"))?;
    let report = technical_report_base(
        request,
        id,
        started_at,
        quote_snapshot_json,
        input_snapshot_json,
        result_json,
        output.summary.text,
        "success",
        None,
        Some(completed_at.clone()),
        completed_at,
    );
    storage.with_db(|db| db.append_technical_ai_report(report))
}

fn save_failed_technical_report(
    storage: &tauri::State<'_, AppStorage>,
    request: &TechnicalAiRequestPayload,
    id: String,
    started_at: String,
    quote_snapshot_json: String,
    input_snapshot_json: String,
    error: String,
) -> Result<TechnicalAiReportPayload, String> {
    let completed_at = now_iso();
    let report = technical_report_base(
        request,
        id,
        started_at,
        quote_snapshot_json,
        input_snapshot_json,
        "{}".to_string(),
        "Technical AI analysis failed".to_string(),
        "failed",
        Some(error),
        Some(completed_at.clone()),
        completed_at,
    );
    storage.with_db(|db| db.append_technical_ai_report(report))
}

#[allow(clippy::too_many_arguments)]
fn technical_report_base(
    request: &TechnicalAiRequestPayload,
    id: String,
    started_at: String,
    quote_snapshot_json: String,
    input_snapshot_json: String,
    result_json: String,
    summary: String,
    status: &str,
    error_message: Option<String>,
    analysis_completed_at: Option<String>,
    now: String,
) -> TechnicalAiReportPayload {
    TechnicalAiReportPayload {
        id,
        stock_card_id: request.stock_card_id.clone(),
        market: request.market.clone(),
        symbol: request.symbol.clone(),
        stock_name: request.stock_name.clone(),
        interval: request.interval.clone(),
        chart_provider_id: request.chart_provider_id.clone(),
        analysis_provider_id: request.analysis_provider_id.clone(),
        model: request.model.clone(),
        rules_version: request.rules_version.clone(),
        ai_contract_version: request.ai_contract_version.clone(),
        source_fingerprint: request.source_fingerprint.clone(),
        analysis_input_fingerprint: request.analysis_input_fingerprint.clone(),
        ai_input_fingerprint: request.ai_input_fingerprint.clone(),
        quote_snapshot_json,
        input_snapshot_json,
        result_json,
        summary,
        status: status.to_string(),
        error_message,
        analysis_started_at: started_at,
        analysis_completed_at,
        created_at: now.clone(),
        updated_at: now,
    }
}

fn create_analysis_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    format!("analysis-{nanos}")
}

fn create_technical_analysis_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    format!("technical-analysis-{nanos}")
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
            check_openai_compatible_status("openai-compatible", None, Some("gpt-test"), true)
                .status,
            "unavailable"
        );
        assert_eq!(
            check_openai_compatible_status(
                "openai-compatible",
                Some("https://api.example.com/v1"),
                None,
                true
            )
            .status,
            "unavailable"
        );
        assert_eq!(
            check_openai_compatible_status(
                "openai-compatible",
                Some("https://api.example.com/v1"),
                Some("gpt-test"),
                false
            )
            .status,
            "unavailable"
        );
        assert_eq!(
            check_openai_compatible_status(
                "openai-compatible",
                Some("https://api.example.com/v1"),
                Some("gpt-test"),
                true
            )
            .status,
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
    fn selects_report_language_at_generation_time() {
        assert!(output_language_instruction("zh-CN").contains("Simplified Chinese"));
        assert!(output_language_instruction("en-US").contains("English"));
        assert!(output_language_instruction("unsupported").contains("Simplified Chinese"));
    }

    #[test]
    fn disables_thinking_only_for_official_deepseek_endpoints() {
        assert!(uses_deepseek_thinking_mode("https://api.deepseek.com/v1"));
        assert!(!uses_deepseek_thinking_mode("https://api.openai.com/v1"));
    }

    #[test]
    fn uses_custom_prompt_or_falls_back_to_the_default() {
        assert_eq!(
            effective_system_prompt("  custom prompt  ", DEFAULT_AI_ANALYSIS_SYSTEM_PROMPT),
            "custom prompt"
        );
        assert_eq!(
            effective_system_prompt("", DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT),
            DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT
        );
        let defaults = load_ai_prompt_defaults();
        assert_eq!(
            defaults.ai_analysis_prompt,
            DEFAULT_AI_ANALYSIS_SYSTEM_PROMPT
        );
        assert_eq!(
            defaults.technical_ai_prompt,
            DEFAULT_TECHNICAL_AI_SYSTEM_PROMPT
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

    #[test]
    fn validates_grounded_technical_ai_output() {
        let output = sample_technical_output("trend:short");
        assert!(validate_technical_ai_output(&output, &["trend:short".to_string()]).is_ok());
    }

    #[test]
    fn rejects_unknown_technical_ai_evidence() {
        let output = sample_technical_output("invented:evidence");
        assert!(validate_technical_ai_output(&output, &["trend:short".to_string()]).is_err());
    }

    #[test]
    fn rejects_forbidden_technical_ai_wording() {
        let mut output = sample_technical_output("trend:short");
        output.summary.text = "上涨概率为 80%".to_string();
        assert!(validate_technical_ai_output(&output, &["trend:short".to_string()]).is_err());
    }

    #[test]
    fn reports_empty_technical_ai_content_with_finish_reason() {
        let response = json!({
            "choices": [{
                "message": { "content": "" },
                "finish_reason": "length"
            }]
        })
        .to_string();

        let error =
            parse_technical_ai_response(&response, &["trend:short".to_string()]).unwrap_err();
        assert!(error.contains("content was empty"));
        assert!(error.contains("finish reason: length"));
        assert!(!error.contains("EOF while parsing"));
    }

    #[test]
    fn parses_technical_ai_content_parts() {
        let output = serde_json::to_string(&sample_technical_output("trend:short")).unwrap();
        let response = json!({
            "choices": [{
                "message": {
                    "content": [{ "type": "text", "text": output }]
                },
                "finish_reason": "stop"
            }]
        })
        .to_string();

        let parsed = parse_technical_ai_response(&response, &["trend:short".to_string()]).unwrap();
        assert_eq!(parsed.summary.text, "趋势偏强，但仍需关注条件变化。");
    }

    #[test]
    fn technical_ai_snapshot_redacts_chart_image_data() {
        let request = sample_technical_request(Some(TechnicalAiChartImagePayload {
            mime_type: "image/png".to_string(),
            data_url: "data:image/png;base64,secret-image-data".to_string(),
            width: 1200,
            height: 720,
            source_fingerprint: "chart-source".to_string(),
        }));

        let snapshot = technical_ai_input_snapshot_json(&request).unwrap();

        assert!(!snapshot.contains("secret-image-data"));
        assert!(snapshot.contains("chart-source"));
    }

    #[test]
    fn validates_chart_image_shape() {
        let valid = TechnicalAiChartImagePayload {
            mime_type: "image/png".to_string(),
            data_url: "data:image/png;base64,abc".to_string(),
            width: 1200,
            height: 720,
            source_fingerprint: "chart-source".to_string(),
        };
        assert!(validate_technical_ai_chart_image(Some(&valid)).is_ok());
        assert!(
            validate_technical_ai_chart_image(Some(&TechnicalAiChartImagePayload {
                mime_type: "image/svg+xml".to_string(),
                ..valid
            }))
            .is_err()
        );
    }

    fn sample_technical_request(
        chart_image: Option<TechnicalAiChartImagePayload>,
    ) -> TechnicalAiRequestPayload {
        TechnicalAiRequestPayload {
            stock_card_id: "card".to_string(),
            market: "SZ".to_string(),
            symbol: "000001".to_string(),
            stock_name: "测试".to_string(),
            interval: "1d".to_string(),
            chart_provider_id: "sina".to_string(),
            analysis_provider_id: "openai-compatible".to_string(),
            model: "deepseek-flash".to_string(),
            output_language: "zh-CN".to_string(),
            timeout_ms: 90_000,
            rules_version: "rules".to_string(),
            ai_contract_version: "contract".to_string(),
            source_fingerprint: "chart-source".to_string(),
            analysis_input_fingerprint: "input".to_string(),
            ai_input_fingerprint: "ai-input".to_string(),
            quote: json!({}),
            chart_image,
            planned_buy_price: None,
            planned_sell_price: None,
            analysis: json!({}),
            interpretation: json!({}),
            evidence_ids: vec!["trend:short".to_string()],
        }
    }

    fn sample_technical_output(evidence_id: &str) -> TechnicalAiOutput {
        let statement = TechnicalAiStatement {
            text: "趋势偏强，但仍需关注条件变化。".to_string(),
            evidence_ids: vec![evidence_id.to_string()],
        };
        TechnicalAiOutput {
            summary: statement.clone(),
            reasons: vec![statement.clone()],
            planned_buy_commentary: None,
            planned_sell_commentary: None,
            watch_points: vec![statement.clone()],
            risks: vec![statement],
            limitations: vec![],
            disclaimer: "仅用于技术研究辅助，不构成投资建议或交易指令。".to_string(),
        }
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
            disclaimer: "research assistance only; not investment advice or a trading instruction"
                .to_string(),
            limitations: vec!["limited data".to_string()],
        }
    }
}
