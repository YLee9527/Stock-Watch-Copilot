use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use rusqlite::{
    params, params_from_iter,
    types::{Value as SqlValue, ValueRef},
    Connection, OptionalExtension, Row,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map as JsonMap, Value as JsonValue};
use sha2::{Digest, Sha256};
use tauri::Emitter;

const INITIAL_SCHEMA_VERSION: &str = "001_initial_storage";
const ALERT_SCHEMA_VERSION: &str = "002_alert_notifications";
const FLOATING_WINDOW_SCHEMA_VERSION: &str = "003_floating_windows_background";
const SHARED_FLOATING_WINDOW_SCHEMA_VERSION: &str = "004_shared_floating_window_state";
const FLOATING_WINDOW_POSITION_SCHEMA_VERSION: &str = "005_floating_window_initial_position";
const AI_ANALYSIS_SCHEMA_VERSION: &str = "006_ai_analysis";
const OPENAI_COMPATIBLE_ANALYSIS_SCHEMA_VERSION: &str = "007_openai_compatible_analysis";
const TRADING_SCHEMA_VERSION: &str = "008_stock_trading";
const CHART_PROVIDER_SCHEMA_VERSION: &str = "009_chart_provider_settings";
const TECHNICAL_AI_SCHEMA_VERSION: &str = "010_technical_ai_reports";
const AI_PROMPT_SETTINGS_SCHEMA_VERSION: &str = "011_ai_prompt_settings";
const TECHNICAL_AI_CHART_IMAGE_SETTINGS_SCHEMA_VERSION: &str =
    "012_technical_ai_chart_image_settings";
const LEGACY_LOCAL_STORAGE_VERSION: &str = "legacy_local_storage_v1";
const AGENT_DATA_RESET_VERSION: &str = "013_agent_cards_and_trades_only";
const AUTO_REFRESH_MODE_SCHEMA_VERSION: &str = "015_auto_refresh_mode";
const TASK_NOTIFICATION_SCHEMA_VERSION: &str = "014_task_notification_settings";
const SETTINGS_ID: &str = "default";
const SHARED_FLOATING_WINDOW_ID: &str = "default";
const BACKUP_FORMAT: &str = "stock-watch-copilot-pro-backup";
const BACKUP_FORMAT_VERSION: u32 = 8;
const BACKUP_TABLES: &[&str] = &[
    "stock_lanes",
    "stock_cards",
    "app_settings",
    "alert_states",
    "alert_events",
    "floating_stock_windows",
    "stock_analysis_reports",
    "technical_ai_reports",
    "stock_trades",
    "technical_alert_subscriptions",
    "technical_alert_subscription_revisions",
    "technical_alert_events",
    "stock_review_entries",
    "chart_display_preferences",
    "selection_runs",
    "selection_configs",
    "selection_company_leads",
    "removed_card_archives",
    "research_tasks",
    "research_runs",
    "research_tool_events",
    "selection_condition_drafts",
    "selection_review_batches",
    "selection_review_items",
    "selection_studies",
    "selection_study_inputs",
];
const BACKUP_EXCLUDED_SETTINGS_COLUMNS: &[&str] = &["launch_at_login_enabled", "codex_cli_path"];

pub struct AppStorage {
    db: Mutex<StorageDb>,
    backup_dir: PathBuf,
}

impl AppStorage {
    pub fn new(path: &Path) -> Result<Self, String> {
        Ok(Self {
            db: Mutex::new(StorageDb::open(path)?),
            backup_dir: path
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join("backups"),
        })
    }

    pub(crate) fn with_db<T>(
        &self,
        operation: impl FnOnce(&mut StorageDb) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut db = self
            .db
            .lock()
            .map_err(|_| "storage lock poisoned".to_string())?;
        operation(&mut db)
    }
}

pub struct StorageDb {
    pub(crate) connection: Connection,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadBusinessStateResponse {
    pub state: Option<BusinessStatePayload>,
    pub legacy_imported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BusinessStatePayload {
    pub schema_version: Option<u32>,
    pub lanes: Vec<StockLanePayload>,
    pub cards: Vec<StockCardPayload>,
    pub settings: AppSettingsPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockLanePayload {
    pub id: String,
    pub name: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default = "default_row_version")]
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockCardPayload {
    pub id: String,
    pub lane_id: String,
    pub market: String,
    pub symbol: String,
    pub name: Option<String>,
    #[serde(default)]
    pub instrument_id: Option<String>,
    pub planned_buy_price: Option<f64>,
    pub planned_sell_price: Option<f64>,
    #[serde(default)]
    pub planned_buy_quantity: Option<String>,
    #[serde(default)]
    pub planned_sell_quantity: Option<String>,
    #[serde(default, skip_serializing)]
    pub pinned: bool,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default = "default_row_version")]
    pub row_version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AutoRefreshMode {
    Off,
    On,
    Smart,
}

impl AutoRefreshMode {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "off" => Some(Self::Off),
            "on" => Some(Self::On),
            "smart" => Some(Self::Smart),
            _ => None,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::On => "on",
            Self::Smart => "smart",
        }
    }

    fn from_legacy(enabled: bool) -> Self {
        if enabled {
            Self::On
        } else {
            Self::Off
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsPayload {
    pub quote_provider_id: String,
    pub quote_fallback_provider_ids: Vec<String>,
    pub chart_provider_id: String,
    pub chart_fallback_provider_ids: Vec<String>,
    pub refresh_interval_ms: i64,
    pub auto_refresh_enabled: bool,
    #[serde(default)]
    pub auto_refresh_mode: Option<AutoRefreshMode>,
    pub request_timeout_ms: i64,
    pub near_price_threshold: f64,
    pub notifications_enabled: bool,
    pub notification_cooldown_ms: i64,
    pub notify_near_buy_enabled: bool,
    pub notify_near_sell_enabled: bool,
    #[serde(default = "default_notify_task_completed_enabled")]
    pub notify_task_completed_enabled: bool,
    pub max_batch_size: i64,
    pub enable_quote_fallback: bool,
    pub enable_chart_fallback: bool,
    pub enable_cache_fallback: bool,
    pub stale_after_ms: i64,
    pub launch_at_login_enabled: bool,
    #[serde(default = "default_floating_window_initial_position")]
    pub floating_window_initial_position: String,
    #[serde(default = "default_ai_analysis_provider_id")]
    pub ai_analysis_provider_id: String,
    #[serde(default, skip_serializing)]
    pub codex_cli_path: String,
    #[serde(default)]
    pub openai_compatible_base_url: String,
    #[serde(default)]
    pub openai_compatible_model: String,
    #[serde(default)]
    pub ai_analysis_prompt: String,
    #[serde(default)]
    pub technical_ai_prompt: String,
    #[serde(default)]
    pub technical_ai_include_chart_image: bool,
    #[serde(default = "default_ai_analysis_timeout_ms")]
    pub ai_analysis_timeout_ms: i64,
    #[serde(default = "default_analysis_type")]
    pub default_analysis_type: String,
    #[serde(default = "default_analysis_horizon")]
    pub default_analysis_horizon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloatingStockWindowPayload {
    pub stock_card_id: String,
    pub is_pinned: bool,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedFloatingWindowStatePayload {
    pub is_visible: bool,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloatingStockWindowGeometryPayload {
    pub stock_card_id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteCachePayload {
    pub market: String,
    pub symbol: String,
    pub provider_id: String,
    pub name: String,
    pub price: Option<f64>,
    pub change_amount: Option<f64>,
    pub change_percent: Option<f64>,
    pub open: Option<f64>,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub previous_close: Option<f64>,
    pub turnover_amount: Option<f64>,
    pub volume: Option<f64>,
    pub quote_updated_at: String,
    pub cached_at: String,
    pub stale: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertStatePayload {
    pub stock_card_id: String,
    pub alert_kind: String,
    pub target_price: f64,
    pub last_state: String,
    pub last_notified_at: Option<String>,
    pub last_entered_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertEventPayload {
    pub id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub alert_kind: String,
    pub target_price: f64,
    pub current_price: f64,
    pub message: String,
    pub notified_at: String,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageOverviewPayload {
    pub lane_count: usize,
    pub card_count: usize,
    pub alert_state_count: i64,
    pub alert_event_count: i64,
    pub floating_window_count: usize,
    pub database_bytes: Option<u64>,
    pub quote_cache_count: i64,
    pub counts: BackupCounts,
    pub latest_recovery: Option<RecoveryBackup>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryBackup {
    path: String,
    created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderStatusPayload {
    pub provider_id: String,
    pub display_name: String,
    pub status: String,
    pub version: Option<String>,
    pub executable_path: Option<String>,
    pub last_checked_at: Option<String>,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockAnalysisReportPayload {
    pub id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub stock_name: String,
    pub analysis_provider: String,
    pub analysis_type: String,
    pub analysis_horizon: String,
    pub analysis_depth: String,
    pub input_snapshot_json: String,
    pub news_snapshot_json: String,
    pub result_json: String,
    pub summary: String,
    pub risk_level: String,
    pub reference_buy_low: Option<f64>,
    pub reference_buy_high: Option<f64>,
    pub reference_sell_low: Option<f64>,
    pub reference_sell_high: Option<f64>,
    pub has_news_data: bool,
    pub news_data_updated_at: Option<String>,
    pub quote_updated_at: Option<String>,
    pub analysis_started_at: String,
    pub analysis_completed_at: Option<String>,
    pub status: String,
    pub error_message: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalAiReportPayload {
    pub id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub stock_name: String,
    pub interval: String,
    pub chart_provider_id: String,
    pub analysis_provider_id: String,
    pub model: String,
    pub rules_version: String,
    pub ai_contract_version: String,
    pub source_fingerprint: String,
    pub analysis_input_fingerprint: String,
    pub ai_input_fingerprint: String,
    pub quote_snapshot_json: String,
    pub input_snapshot_json: String,
    pub result_json: String,
    pub summary: String,
    pub status: String,
    pub error_message: Option<String>,
    pub analysis_started_at: String,
    pub analysis_completed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzedStockPayload {
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub stock_name: String,
    pub latest_report_id: String,
    pub latest_analysis_completed_at: Option<String>,
    pub risk_level: String,
    pub has_news_data: bool,
    pub report_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupManifestV1 {
    pub format: String,
    pub format_version: u32,
    pub exported_at: String,
    pub source_app_version: String,
    pub data: BackupDataPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupDataPayload {
    pub tables: BTreeMap<String, Vec<JsonMap<String, JsonValue>>>,
    pub ui_preferences: JsonValue,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCounts {
    pub lanes: usize,
    pub cards: usize,
    pub alerts: usize,
    pub alert_events: usize,
    pub trades: usize,
    pub reviews: usize,
    pub analysis_reports: usize,
    pub technical_analysis_reports: usize,
    pub technical_alerts: usize,
    pub floating_windows: usize,
    pub selection_runs: usize,
    pub research_tasks: usize,
    pub research_runs: usize,
    pub condition_drafts: usize,
    pub review_batches: usize,
    pub studies: usize,
    pub study_inputs: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPreview {
    pub format_version: u32,
    pub exported_at: String,
    pub source_app_version: String,
    pub counts: BackupCounts,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInspection {
    preview: BackupPreview,
    current_counts: BackupCounts,
    fingerprint: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupExportResult {
    pub path: String,
    pub preview: BackupPreview,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportResult {
    pub recovery_backup_path: String,
    pub preview: BackupPreview,
    pub ui_preferences: JsonValue,
}

#[derive(Debug, Clone)]
struct BackupColumn {
    name: String,
    sql_type: String,
    not_null: bool,
}

fn sanitize_ui_preferences(value: JsonValue) -> JsonValue {
    let Some(source) = value.as_object() else {
        return JsonValue::Object(JsonMap::new());
    };
    let mut portable = JsonMap::new();
    for key in [
        "theme",
        "language",
        "compactCardMode",
        "collapsedLaneIds",
        "lastSearchKeyword",
        "lastActiveFilter",
    ] {
        if let Some(value) = source.get(key) {
            portable.insert(key.to_string(), value.clone());
        }
    }
    JsonValue::Object(portable)
}

fn validate_ui_preferences(value: &JsonValue) -> Result<(), String> {
    let object = value
        .as_object()
        .ok_or_else(|| "backup UI preferences must be an object".to_string())?;
    let allowed = [
        "theme",
        "language",
        "compactCardMode",
        "collapsedLaneIds",
        "lastSearchKeyword",
        "lastActiveFilter",
    ]
    .into_iter()
    .collect::<HashSet<_>>();
    if object.keys().any(|key| !allowed.contains(key.as_str())) {
        return Err("backup UI preferences contain unsupported fields".to_string());
    }
    if object.get("theme").is_some_and(|value| !value.is_string())
        || object
            .get("language")
            .is_some_and(|value| !value.is_string())
        || object
            .get("compactCardMode")
            .is_some_and(|value| !value.is_boolean())
        || object
            .get("lastSearchKeyword")
            .is_some_and(|value| !value.is_string())
        || object
            .get("lastActiveFilter")
            .is_some_and(|value| !value.is_string())
        || object.get("collapsedLaneIds").is_some_and(|value| {
            !value
                .as_array()
                .is_some_and(|items| items.iter().all(JsonValue::is_string))
        })
    {
        return Err("backup UI preferences have invalid values".to_string());
    }
    Ok(())
}

fn validate_backup_header(manifest: &BackupManifestV1) -> Result<(), String> {
    if manifest.format != BACKUP_FORMAT {
        return Err("this file is not a Guanyan Desk backup".to_string());
    }
    if manifest.format_version > BACKUP_FORMAT_VERSION {
        return Err("this backup was created by a newer app version".to_string());
    }
    if !matches!(manifest.format_version, 1..=BACKUP_FORMAT_VERSION) {
        return Err("this backup format version is not supported".to_string());
    }
    if manifest.exported_at.trim().is_empty() || manifest.source_app_version.trim().is_empty() {
        return Err("backup metadata is incomplete".to_string());
    }
    Ok(())
}

fn backup_rows<'a>(
    manifest: &'a BackupManifestV1,
    table: &str,
) -> Result<&'a Vec<JsonMap<String, JsonValue>>, String> {
    // Format 1 predates selection. Restoring it deliberately restores an empty selection history.
    static EMPTY: Vec<JsonMap<String, JsonValue>> = Vec::new();
    if !manifest.data.tables.contains_key(table)
        && ((manifest.format_version < backup_table_version(table))
            || (manifest.format_version == 2
                && matches!(table, "selection_configs" | "selection_company_leads")))
    {
        return Ok(&EMPTY);
    }
    manifest
        .data
        .tables
        .get(table)
        .ok_or_else(|| format!("backup is missing table: {table}"))
}

fn backup_table_version(table: &str) -> u32 {
    if matches!(table, "selection_studies" | "selection_study_inputs") {
        6
    } else if matches!(table, "selection_review_batches" | "selection_review_items") {
        5
    } else if table == "selection_condition_drafts" {
        4
    } else if crate::research::backup::TABLES.contains(&table) {
        3
    } else if table.starts_with("selection_") {
        2
    } else {
        1
    }
}

fn validate_json_column_value(
    table: &str,
    row_index: usize,
    column: &BackupColumn,
    value: &JsonValue,
) -> Result<(), String> {
    if value.is_null() {
        return if column.not_null {
            Err(format!(
                "backup {table} row {} has an empty required field: {}",
                row_index + 1,
                column.name
            ))
        } else {
            Ok(())
        };
    }
    let valid = match column.sql_type.to_ascii_uppercase().as_str() {
        kind if kind.contains("INT") => value.as_i64().is_some(),
        kind if kind.contains("REAL") || kind.contains("FLOA") || kind.contains("DOUB") => {
            value.as_f64().is_some_and(f64::is_finite)
        }
        kind if kind.contains("TEXT") || kind.contains("CHAR") || kind.contains("CLOB") => {
            value.is_string()
        }
        _ => false,
    };
    if valid {
        Ok(())
    } else {
        Err(format!(
            "backup {table} row {} has an invalid {} value",
            row_index + 1,
            column.name
        ))
    }
}

fn json_value_from_sql(value: ValueRef<'_>) -> Result<JsonValue, String> {
    match value {
        ValueRef::Null => Ok(JsonValue::Null),
        ValueRef::Integer(value) => Ok(JsonValue::from(value)),
        ValueRef::Real(value) if value.is_finite() => serde_json::Number::from_f64(value)
            .map(JsonValue::Number)
            .ok_or_else(|| "failed to encode a numeric backup value".to_string()),
        ValueRef::Real(_) => Err("database contains a non-finite numeric value".to_string()),
        ValueRef::Text(value) => String::from_utf8(value.to_vec())
            .map(JsonValue::String)
            .map_err(|_| "database contains invalid text data".to_string()),
        ValueRef::Blob(_) => Err("backup does not support binary user data".to_string()),
    }
}

fn json_value_to_sql(value: &JsonValue) -> Result<SqlValue, String> {
    match value {
        JsonValue::Null => Ok(SqlValue::Null),
        JsonValue::String(value) => Ok(SqlValue::Text(value.clone())),
        JsonValue::Number(value) => value
            .as_i64()
            .map(SqlValue::Integer)
            .or_else(|| value.as_f64().map(SqlValue::Real))
            .ok_or_else(|| "backup contains an unsupported numeric value".to_string()),
        _ => Err("backup contains an unsupported database value".to_string()),
    }
}

// Only known omissions from older formats receive defaults. Unknown fields and explicit nulls stay invalid.
fn legacy_backup_column_default(version: u32, table: &str, column: &str) -> Option<JsonValue> {
    if version < 8 && table == "app_settings" && column == "auto_refresh_mode" {
        return Some(JsonValue::String(String::new()));
    }
    if table == "stock_cards" && matches!(column, "planned_buy_quantity" | "planned_sell_quantity")
    {
        return Some(JsonValue::Null);
    }
    if version < 5 && table == "research_runs" && column == "selection_review" {
        return Some(JsonValue::Null);
    }
    if version <= 6 {
        return match (table, column) {
            ("research_tasks", "target_json" | "delivery_json")
            | ("research_runs", "delivery_json") => Some(JsonValue::Null),
            ("research_tasks" | "research_runs", "task_mode") => {
                Some(JsonValue::String("research".into()))
            }
            ("research_runs", "notify_on_finish") => Some(JsonValue::from(0)),
            ("research_runs", "delivery_decision")
            | ("app_settings", "notify_task_completed_enabled") => Some(JsonValue::from(1)),
            _ => None,
        };
    }
    None
}

fn restore_row_for_import(
    table: &str,
    source: &JsonMap<String, JsonValue>,
    target_columns: &[BackupColumn],
    local_settings: &JsonMap<String, JsonValue>,
    format_version: u32,
) -> Result<JsonMap<String, JsonValue>, String> {
    let mut restored = source.clone();
    for column in target_columns {
        if restored.contains_key(&column.name) {
            continue;
        }
        let value = if table == "app_settings"
            && BACKUP_EXCLUDED_SETTINGS_COLUMNS.contains(&column.name.as_str())
        {
            local_settings
                .get(&column.name)
                .cloned()
                .ok_or_else(|| format!("local setting is unavailable: {}", column.name))?
        } else if table == "app_settings"
            && column.name == "auto_refresh_mode"
            && format_version < 8
        {
            JsonValue::from(legacy_refresh_mode(source).as_str())
        } else if let Some(value) =
            legacy_backup_column_default(format_version, table, &column.name)
        {
            value
        } else if table == "floating_stock_windows" {
            match column.name.as_str() {
                "x" | "y" => JsonValue::from(0.0),
                "width" => JsonValue::from(260.0),
                "height" => JsonValue::from(108.0),
                _ => {
                    return Err(format!(
                        "backup cannot restore required floating-window field: {}",
                        column.name
                    ))
                }
            }
        } else {
            return Err(format!(
                "backup is missing required {table} field: {}",
                column.name
            ));
        };
        restored.insert(column.name.clone(), value);
    }
    Ok(restored)
}

fn insert_json_row(
    tx: &rusqlite::Transaction<'_>,
    table: &str,
    columns: &[BackupColumn],
    row: &JsonMap<String, JsonValue>,
) -> Result<(), String> {
    let names = columns
        .iter()
        .map(|column| column.name.as_str())
        .collect::<Vec<_>>();
    let placeholders = (1..=columns.len())
        .map(|index| format!("?{index}"))
        .collect::<Vec<_>>();
    let values = columns
        .iter()
        .map(|column| {
            row.get(&column.name)
                .ok_or_else(|| format!("backup is missing required {table} field: {}", column.name))
                .and_then(json_value_to_sql)
        })
        .collect::<Result<Vec<_>, _>>()?;
    tx.execute(
        &format!(
            "INSERT INTO {table} ({}) VALUES ({})",
            names.join(", "),
            placeholders.join(", ")
        ),
        params_from_iter(values),
    )
    .map_err(|error| format!("failed to restore {table}: {error}"))?;
    Ok(())
}

fn validate_backup_ids_and_references(manifest: &BackupManifestV1) -> Result<(), String> {
    let lane_ids =
        validate_unique_string_key(backup_rows(manifest, "stock_lanes")?, "stock_lanes", "id")?;
    let card_ids =
        validate_unique_string_key(backup_rows(manifest, "stock_cards")?, "stock_cards", "id")?;
    validate_unique_string_key(backup_rows(manifest, "alert_events")?, "alert_events", "id")?;
    validate_unique_string_key(
        backup_rows(manifest, "stock_analysis_reports")?,
        "stock_analysis_reports",
        "id",
    )?;
    validate_unique_string_key(
        backup_rows(manifest, "technical_ai_reports")?,
        "technical_ai_reports",
        "id",
    )?;
    validate_unique_string_key(backup_rows(manifest, "stock_trades")?, "stock_trades", "id")?;
    let subscription_ids = validate_unique_string_key(
        backup_rows(manifest, "technical_alert_subscriptions")?,
        "technical_alert_subscriptions",
        "id",
    )?;
    let revision_ids = validate_unique_string_key(
        backup_rows(manifest, "technical_alert_subscription_revisions")?,
        "technical_alert_subscription_revisions",
        "id",
    )?;
    validate_unique_string_key(
        backup_rows(manifest, "technical_alert_events")?,
        "technical_alert_events",
        "id",
    )?;
    validate_unique_string_key(
        backup_rows(manifest, "stock_review_entries")?,
        "stock_review_entries",
        "id",
    )?;

    validate_unique_composite_key(
        backup_rows(manifest, "alert_states")?,
        "alert_states",
        &["stock_card_id", "alert_kind", "target_price"],
    )?;
    validate_unique_composite_key(
        backup_rows(manifest, "floating_stock_windows")?,
        "floating_stock_windows",
        &["stock_card_id"],
    )?;
    validate_unique_composite_key(
        backup_rows(manifest, "chart_display_preferences")?,
        "chart_display_preferences",
        &["stock_card_id", "interval"],
    )?;

    for row in backup_rows(manifest, "stock_cards")? {
        validate_reference(row, "stock_cards", "lane_id", &lane_ids)?;
    }
    for table in [
        "alert_states",
        "alert_events",
        "floating_stock_windows",
        "stock_analysis_reports",
        "technical_ai_reports",
        "stock_trades",
        "technical_alert_subscriptions",
        "technical_alert_events",
        "stock_review_entries",
        "chart_display_preferences",
    ] {
        for row in backup_rows(manifest, table)? {
            validate_reference(row, table, "stock_card_id", &card_ids)?;
        }
    }
    for row in backup_rows(manifest, "technical_alert_subscription_revisions")? {
        validate_reference(
            row,
            "technical_alert_subscription_revisions",
            "subscription_id",
            &subscription_ids,
        )?;
    }
    for row in backup_rows(manifest, "technical_alert_subscriptions")? {
        validate_reference(
            row,
            "technical_alert_subscriptions",
            "current_revision_id",
            &revision_ids,
        )?;
    }
    for row in backup_rows(manifest, "technical_alert_events")? {
        validate_reference(
            row,
            "technical_alert_events",
            "subscription_id",
            &subscription_ids,
        )?;
        validate_reference(row, "technical_alert_events", "revision_id", &revision_ids)?;
    }
    let settings = backup_rows(manifest, "app_settings")?;
    if settings.len() != 1 || settings[0].get("id").and_then(JsonValue::as_str) != Some(SETTINGS_ID)
    {
        return Err("backup must contain exactly one application settings record".to_string());
    }
    Ok(())
}

fn validate_backup_numeric_values(manifest: &BackupManifestV1) -> Result<(), String> {
    for row in backup_rows(manifest, "stock_cards")? {
        validate_optional_positive_number(row, "stock_cards", "planned_buy_price")?;
        validate_optional_positive_number(row, "stock_cards", "planned_sell_price")?;
        for (quantity, price) in [
            ("planned_buy_quantity", "planned_buy_price"),
            ("planned_sell_quantity", "planned_sell_price"),
        ] {
            if let Some(value) = row.get(quantity).filter(|value| !value.is_null()) {
                let parsed = value
                    .as_str()
                    .and_then(|text| text.parse::<rust_decimal::Decimal>().ok());
                if parsed.is_none_or(|value| value <= rust_decimal::Decimal::ZERO)
                    || row.get(price).is_none_or(JsonValue::is_null)
                {
                    return Err(format!("backup stock_cards contains an invalid {quantity}"));
                }
            }
        }
    }
    for table in ["alert_states", "alert_events"] {
        for row in backup_rows(manifest, table)? {
            validate_positive_number(row, table, "target_price")?;
        }
    }
    for row in backup_rows(manifest, "alert_events")? {
        validate_positive_number(row, "alert_events", "current_price")?;
    }
    for row in backup_rows(manifest, "stock_trades")? {
        for key in ["quantity", "unit_price", "amount"] {
            let value = row
                .get(key)
                .and_then(JsonValue::as_str)
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|value| value.is_finite() && *value > 0.0);
            if value.is_none() {
                return Err(format!("backup stock_trades contains an invalid {key}"));
            }
        }
    }
    Ok(())
}

fn validate_optional_positive_number(
    row: &JsonMap<String, JsonValue>,
    table: &str,
    key: &str,
) -> Result<(), String> {
    if row.get(key).is_some_and(JsonValue::is_null) {
        return Ok(());
    }
    validate_positive_number(row, table, key)
}

fn validate_positive_number(
    row: &JsonMap<String, JsonValue>,
    table: &str,
    key: &str,
) -> Result<(), String> {
    if row
        .get(key)
        .and_then(JsonValue::as_f64)
        .is_some_and(|value| value.is_finite() && value > 0.0)
    {
        Ok(())
    } else {
        Err(format!("backup {table} contains an invalid {key}"))
    }
}

fn validate_unique_string_key(
    rows: &[JsonMap<String, JsonValue>],
    table: &str,
    key: &str,
) -> Result<HashSet<String>, String> {
    let mut values = HashSet::new();
    for row in rows {
        let value = row
            .get(key)
            .and_then(JsonValue::as_str)
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| format!("backup {table} contains an invalid {key}"))?;
        if !values.insert(value.to_string()) {
            return Err(format!("backup {table} contains a duplicate {key}"));
        }
    }
    Ok(values)
}

fn validate_unique_composite_key(
    rows: &[JsonMap<String, JsonValue>],
    table: &str,
    keys: &[&str],
) -> Result<(), String> {
    let mut values = HashSet::new();
    for row in rows {
        let value = keys
            .iter()
            .map(|key| {
                row.get(*key)
                    .map(JsonValue::to_string)
                    .ok_or_else(|| format!("backup {table} is missing {key}"))
            })
            .collect::<Result<Vec<_>, _>>()?
            .join("\u{1f}");
        if !values.insert(value) {
            return Err(format!("backup {table} contains a duplicate record"));
        }
    }
    Ok(())
}

fn validate_reference(
    row: &JsonMap<String, JsonValue>,
    table: &str,
    key: &str,
    valid_ids: &HashSet<String>,
) -> Result<(), String> {
    let value = row
        .get(key)
        .and_then(JsonValue::as_str)
        .ok_or_else(|| format!("backup {table} contains an invalid {key}"))?;
    if valid_ids.contains(value) {
        Ok(())
    } else {
        Err(format!(
            "backup {table} references a missing record through {key}"
        ))
    }
}

fn legacy_refresh_mode(row: &JsonMap<String, JsonValue>) -> AutoRefreshMode {
    let enabled = row.get("auto_refresh_enabled").is_some_and(|value| {
        value
            .as_bool()
            .unwrap_or_else(|| int_to_bool(value.as_i64().unwrap_or_default()))
    });
    AutoRefreshMode::from_legacy(enabled)
}

fn backup_counts(count: impl Fn(&str) -> usize) -> BackupCounts {
    BackupCounts {
        lanes: count("stock_lanes"),
        cards: count("stock_cards"),
        alerts: count("alert_states") + count("technical_alert_subscriptions"),
        alert_events: count("alert_events") + count("technical_alert_events"),
        trades: count("stock_trades"),
        reviews: count("stock_review_entries"),
        analysis_reports: count("stock_analysis_reports"),
        technical_analysis_reports: count("technical_ai_reports"),
        technical_alerts: count("technical_alert_subscriptions"),
        floating_windows: count("floating_stock_windows"),
        selection_runs: count("selection_runs"),
        research_tasks: count("research_tasks"),
        research_runs: count("research_runs"),
        condition_drafts: count("selection_condition_drafts"),
        review_batches: count("selection_review_batches"),
        studies: count("selection_studies"),
        study_inputs: count("selection_study_inputs"),
    }
}

fn backup_preview(manifest: &BackupManifestV1) -> BackupPreview {
    BackupPreview {
        format_version: manifest.format_version,
        exported_at: manifest.exported_at.clone(),
        source_app_version: manifest.source_app_version.clone(),
        counts: backup_counts(|table| {
            manifest
                .data
                .tables
                .get(table)
                .map(Vec::len)
                .unwrap_or_default()
        }),
    }
}

fn read_backup_manifest(
    path: &str,
    expected_fingerprint: Option<&str>,
) -> Result<(BackupManifestV1, String), String> {
    let bytes = fs::read(path).map_err(|error| format!("failed to read backup file: {error}"))?;
    let fingerprint = format!("{:x}", Sha256::digest(&bytes));
    if expected_fingerprint.is_some_and(|expected| expected != fingerprint) {
        return Err("backup file changed after inspection".into());
    }
    let manifest = serde_json::from_slice(&bytes)
        .map_err(|error| format!("backup JSON is invalid: {error}"))?;
    Ok((manifest, fingerprint))
}

fn write_backup_manifest(path: &Path, manifest: &BackupManifestV1) -> Result<(), String> {
    let content = serde_json::to_vec_pretty(manifest)
        .map_err(|error| format!("failed to encode backup JSON: {error}"))?;
    let parent = path
        .parent()
        .ok_or_else(|| "backup path has no parent directory".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("failed to create backup directory: {error}"))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "backup path has an invalid file name".to_string())?;
    let temporary = parent.join(format!(".{file_name}.tmp"));
    fs::write(&temporary, content)
        .map_err(|error| format!("failed to write backup file: {error}"))?;
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("failed to finalize backup file: {error}")
    })
}

fn recovery_backup_path(backup_dir: &Path) -> PathBuf {
    backup_dir.join(format!("stock-watch-copilot-recovery-{}.json", now_iso()))
}

fn latest_recovery_backup(dir: &Path) -> Option<RecoveryBackup> {
    fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            if !entry.file_type().ok()?.is_file() {
                return None;
            }
            let name = entry.file_name();
            let created_at = name
                .to_str()?
                .strip_prefix("stock-watch-copilot-recovery-")?
                .strip_suffix(".json")?
                .parse()
                .ok()?;
            Some(RecoveryBackup {
                path: entry.path().to_string_lossy().into_owned(),
                created_at,
            })
        })
        .max_by_key(|file| file.created_at)
}

impl StorageDb {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("failed to create app data dir: {error}"))?;
        }

        let connection = Connection::open(path)
            .map_err(|error| format!("failed to open sqlite database: {error}"))?;
        let mut db = Self { connection };
        db.run_migrations()?;
        Ok(db)
    }

    pub fn export_backup_manifest(
        &self,
        ui_preferences: JsonValue,
    ) -> Result<BackupManifestV1, String> {
        let mut tables = BTreeMap::new();
        for table in BACKUP_TABLES {
            let columns = self.backup_manifest_columns(table)?;
            let mut rows = self.read_table_rows_as_json(table, &columns)?;
            if *table == "app_settings" {
                for row in &mut rows {
                    if row.get("auto_refresh_mode").and_then(JsonValue::as_str) == Some("") {
                        let mode = legacy_refresh_mode(row);
                        row.insert("auto_refresh_mode".into(), JsonValue::from(mode.as_str()));
                    }
                }
            }
            tables.insert((*table).to_string(), rows);
        }

        Ok(BackupManifestV1 {
            format: BACKUP_FORMAT.to_string(),
            format_version: BACKUP_FORMAT_VERSION,
            exported_at: now_iso(),
            source_app_version: env!("CARGO_PKG_VERSION").to_string(),
            data: BackupDataPayload {
                tables,
                ui_preferences: sanitize_ui_preferences(ui_preferences),
            },
        })
    }

    pub fn validate_backup(&self, manifest: &BackupManifestV1) -> Result<(), String> {
        validate_backup_header(manifest)?;
        validate_ui_preferences(&manifest.data.ui_preferences)?;

        let expected_tables = BACKUP_TABLES
            .iter()
            .copied()
            .filter(|table| manifest.format_version >= backup_table_version(table))
            .collect::<HashSet<_>>();
        let actual_tables = manifest
            .data
            .tables
            .keys()
            .map(String::as_str)
            .collect::<HashSet<_>>();
        let optional_v2 = ["selection_configs", "selection_company_leads"]
            .into_iter()
            .filter(|_| manifest.format_version == 2)
            .collect::<HashSet<_>>();
        if !actual_tables.is_subset(&expected_tables)
            || !expected_tables
                .difference(&actual_tables)
                .all(|t| optional_v2.contains(t))
        {
            return Err("backup does not contain the complete supported data set".to_string());
        }

        for table in BACKUP_TABLES {
            let rows = backup_rows(manifest, table)?;
            if *table == "selection_runs" {
                crate::selection::repository::validate_backup(rows)?;
            }
            if *table == "selection_configs" {
                crate::selection::preferences::validate_backup(rows)?;
            }
            if *table == "selection_company_leads" {
                crate::selection::company_leads::validate_backup(
                    &self.connection,
                    rows,
                    backup_rows(manifest, "selection_runs")?,
                )?;
            }
            if *table == "selection_condition_drafts" {
                crate::selection::drafts::validate_backup(rows)?;
            }
            let columns = self.backup_manifest_columns(table)?;
            let expected_columns = columns
                .iter()
                .map(|column| column.name.as_str())
                .collect::<HashSet<_>>();
            for (row_index, row) in rows.iter().enumerate() {
                let actual_columns = row.keys().map(String::as_str).collect::<HashSet<_>>();
                let missing_have_legacy_defaults =
                    expected_columns.difference(&actual_columns).all(|name| {
                        legacy_backup_column_default(manifest.format_version, table, name).is_some()
                    });
                if !actual_columns.is_subset(&expected_columns) || !missing_have_legacy_defaults {
                    return Err(format!(
                        "backup {table} row {} has unsupported fields",
                        row_index + 1
                    ));
                }
                for column in &columns {
                    let legacy_default =
                        legacy_backup_column_default(manifest.format_version, table, &column.name);
                    let value = row
                        .get(&column.name)
                        .or(legacy_default.as_ref())
                        .unwrap_or(&JsonValue::Null);
                    validate_json_column_value(table, row_index, column, value)?;
                }
            }
        }

        crate::research::backup::validate(&self.connection, &manifest.data.tables)?;
        crate::selection::batches::validate_backup(&manifest.data.tables)?;
        crate::selection::studies::validate_backup(&manifest.data.tables)?;
        validate_backup_ids_and_references(manifest)?;
        for row in backup_rows(manifest, "app_settings")? {
            if let Some(mode) = row.get("auto_refresh_mode") {
                if mode.as_str().and_then(AutoRefreshMode::parse).is_none() {
                    return Err("backup has an invalid auto refresh mode".into());
                }
            }
        }
        validate_backup_numeric_values(manifest)
    }

    pub fn import_backup(&mut self, manifest: &BackupManifestV1) -> Result<(), String> {
        self.validate_backup(manifest)?;
        let target_columns = BACKUP_TABLES
            .iter()
            .map(|table| {
                self.table_columns(table)
                    .map(|columns| ((*table).to_string(), columns))
            })
            .collect::<Result<BTreeMap<_, _>, _>>()?;
        let local_settings = self.read_local_settings_for_backup()?;
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start backup import transaction: {error}"))?;

        for table in BACKUP_TABLES.iter().rev() {
            tx.execute(&format!("DELETE FROM {table}"), [])
                .map_err(|error| format!("failed to clear {table} during import: {error}"))?;
        }

        for table in BACKUP_TABLES {
            let columns = target_columns
                .get(*table)
                .expect("all target columns loaded");
            for source_row in backup_rows(manifest, table)? {
                let row = restore_row_for_import(
                    table,
                    source_row,
                    columns,
                    &local_settings,
                    manifest.format_version,
                )?;
                insert_json_row(&tx, table, columns, &row)?;
            }
        }

        crate::research::backup::after_restore(&tx)?;
        crate::weixin::after_restore(&tx)?;
        tx.execute("UPDATE selection_condition_drafts SET status='interrupted',error='Restored draft outcome unknown; retry explicitly' WHERE status IN ('queued','running')",[]).map_err(|e|e.to_string())?;
        tx.commit()
            .map_err(|error| format!("failed to commit backup import: {error}"))
    }

    fn table_columns(&self, table: &str) -> Result<Vec<BackupColumn>, String> {
        let mut statement = self
            .connection
            .prepare(&format!("PRAGMA table_info({table})"))
            .map_err(|error| format!("failed to inspect {table}: {error}"))?;
        let rows = statement
            .query_map([], |row| {
                Ok(BackupColumn {
                    name: row.get(1)?,
                    sql_type: row.get(2)?,
                    not_null: row.get::<_, i64>(3)? != 0,
                })
            })
            .map_err(|error| format!("failed to inspect {table} columns: {error}"))?;
        let columns = rows
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read {table} columns: {error}"))?;
        if columns.is_empty() {
            return Err(format!("backup table is unavailable: {table}"));
        }
        Ok(columns)
    }

    fn backup_manifest_columns(&self, table: &str) -> Result<Vec<BackupColumn>, String> {
        let mut columns = self.table_columns(table)?;
        if table == "app_settings" {
            columns
                .retain(|column| !BACKUP_EXCLUDED_SETTINGS_COLUMNS.contains(&column.name.as_str()));
        }
        if table == "floating_stock_windows" {
            let portable = ["stock_card_id", "is_pinned", "created_at", "updated_at"];
            columns.retain(|column| portable.contains(&column.name.as_str()));
        }
        Ok(columns)
    }

    fn read_table_rows_as_json(
        &self,
        table: &str,
        columns: &[BackupColumn],
    ) -> Result<Vec<JsonMap<String, JsonValue>>, String> {
        let column_names = columns
            .iter()
            .map(|column| column.name.as_str())
            .collect::<Vec<_>>();
        let mut statement = self
            .connection
            .prepare(&format!("SELECT {} FROM {table}", column_names.join(", ")))
            .map_err(|error| format!("failed to prepare {table} export: {error}"))?;
        let mut rows = statement
            .query([])
            .map_err(|error| format!("failed to export {table}: {error}"))?;
        let mut result = Vec::new();
        while let Some(row) = rows
            .next()
            .map_err(|error| format!("failed to read {table} export row: {error}"))?
        {
            let mut object = JsonMap::new();
            for (index, column) in columns.iter().enumerate() {
                object.insert(
                    column.name.clone(),
                    json_value_from_sql(row.get_ref(index).map_err(|error| error.to_string())?)?,
                );
            }
            result.push(object);
        }
        Ok(result)
    }

    fn read_local_settings_for_backup(&self) -> Result<JsonMap<String, JsonValue>, String> {
        let columns = self.table_columns("app_settings")?;
        let rows = self.read_table_rows_as_json("app_settings", &columns)?;
        rows.into_iter()
            .find(|row| row.get("id").and_then(JsonValue::as_str) == Some(SETTINGS_ID))
            .ok_or_else(|| "local application settings are missing".to_string())
    }

    pub fn load_business_state(
        &mut self,
        legacy_state: Option<BusinessStatePayload>,
    ) -> Result<LoadBusinessStateResponse, String> {
        self.load_business_state_with_defaults(legacy_state, None)
    }

    pub fn load_business_state_with_defaults(
        &mut self,
        legacy_state: Option<BusinessStatePayload>,
        initial_settings: Option<AppSettingsPayload>,
    ) -> Result<LoadBusinessStateResponse, String> {
        // Legacy import must run before initializing settings, otherwise a fresh
        // settings row would incorrectly make an existing legacy board ineligible.
        let legacy_imported = self.import_legacy_if_eligible(legacy_state)?;
        if let Some(settings) = initial_settings {
            self.write_app_settings(settings, false)?;
        }
        let state = if self.business_tables_have_data()? {
            Some(BusinessStatePayload {
                schema_version: Some(2),
                lanes: self.load_lanes()?,
                cards: self.load_cards()?,
                settings: self.load_settings()?,
            })
        } else {
            None
        };

        Ok(LoadBusinessStateResponse {
            state,
            legacy_imported,
        })
    }

    pub fn save_business_state(&mut self, state: BusinessStatePayload) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start save transaction: {error}"))?;

        tx.execute("DELETE FROM stock_lanes", [])
            .map_err(|error| format!("failed to clear stock_lanes: {error}"))?;
        tx.execute("DELETE FROM stock_cards", [])
            .map_err(|error| format!("failed to clear stock_cards: {error}"))?;
        tx.execute("DELETE FROM app_settings", [])
            .map_err(|error| format!("failed to clear app_settings: {error}"))?;

        for lane in state.lanes {
            tx.execute(
                "INSERT INTO stock_lanes (id, name, sort_order, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![lane.id, lane.name, lane.sort_order, lane.created_at, lane.updated_at],
            )
            .map_err(|error| format!("failed to insert stock lane: {error}"))?;
        }

        for card in state.cards {
            let name = card_name(&card);
            tx.execute(
                "INSERT INTO stock_cards (
                    id, lane_id, market, symbol, name, instrument_id, planned_buy_price, planned_sell_price,
                    pinned, sort_order, created_at, updated_at, planned_buy_quantity, planned_sell_quantity
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    card.id,
                    card.lane_id,
                    card.market,
                    card.symbol,
                    name,
                    card.instrument_id,
                    card.planned_buy_price,
                    card.planned_sell_price,
                    bool_to_int(card.pinned),
                    card.sort_order,
                    card.created_at,
                    card.updated_at,
                    card.planned_buy_quantity,
                    card.planned_sell_quantity
                ],
            )
            .map_err(|error| format!("failed to insert stock card: {error}"))?;
        }

        tx.execute(
            "DELETE FROM stock_trades
             WHERE stock_card_id NOT IN (SELECT id FROM stock_cards)",
            [],
        )
        .map_err(|error| format!("failed to remove orphaned stock trades: {error}"))?;

        let quote_fallback_provider_ids =
            serde_json::to_string(&state.settings.quote_fallback_provider_ids)
                .map_err(|error| format!("failed to encode fallback providers: {error}"))?;
        let chart_fallback_provider_ids =
            serde_json::to_string(&state.settings.chart_fallback_provider_ids)
                .map_err(|error| format!("failed to encode chart fallback providers: {error}"))?;
        tx.execute(
            "INSERT INTO app_settings (
                id, active_provider_id, fallback_provider_ids, chart_provider_id, chart_fallback_provider_ids, refresh_interval_ms,
                auto_refresh_enabled, request_timeout_ms, near_price_threshold,
                notifications_enabled, notification_cooldown_ms, notify_near_buy_enabled,
                notify_near_sell_enabled, max_batch_size, enable_fallback, enable_chart_fallback, enable_cache_fallback,
                stale_after_ms, launch_at_login_enabled, floating_window_initial_position,
                ai_analysis_provider_id, codex_cli_path, openai_compatible_base_url,
                openai_compatible_model, ai_analysis_prompt, technical_ai_prompt, ai_analysis_timeout_ms,
                default_analysis_type, default_analysis_horizon, technical_ai_include_chart_image, updated_at, notify_task_completed_enabled, auto_refresh_mode
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33)",
            params![
                SETTINGS_ID,
                state.settings.quote_provider_id,
                quote_fallback_provider_ids,
                state.settings.chart_provider_id,
                chart_fallback_provider_ids,
                state.settings.refresh_interval_ms,
                bool_to_int(state.settings.auto_refresh_enabled),
                state.settings.request_timeout_ms,
                state.settings.near_price_threshold,
                bool_to_int(state.settings.notifications_enabled),
                state.settings.notification_cooldown_ms,
                bool_to_int(state.settings.notify_near_buy_enabled),
                bool_to_int(state.settings.notify_near_sell_enabled),
                state.settings.max_batch_size,
                bool_to_int(state.settings.enable_quote_fallback),
                bool_to_int(state.settings.enable_chart_fallback),
                bool_to_int(state.settings.enable_cache_fallback),
                state.settings.stale_after_ms,
                bool_to_int(state.settings.launch_at_login_enabled),
                normalize_floating_window_initial_position(&state.settings.floating_window_initial_position),
                normalize_ai_analysis_provider_id(&state.settings.ai_analysis_provider_id),
                state.settings.codex_cli_path,
                state.settings.openai_compatible_base_url,
                state.settings.openai_compatible_model,
                state.settings.ai_analysis_prompt,
                state.settings.technical_ai_prompt,
                normalize_ai_analysis_timeout_ms(state.settings.ai_analysis_timeout_ms),
                normalize_analysis_type(&state.settings.default_analysis_type),
                normalize_analysis_horizon(&state.settings.default_analysis_horizon),
                bool_to_int(state.settings.technical_ai_include_chart_image),
                now_iso(),
                bool_to_int(state.settings.notify_task_completed_enabled),
                state.settings.auto_refresh_mode
                    .unwrap_or_else(|| AutoRefreshMode::from_legacy(state.settings.auto_refresh_enabled)).as_str()
            ],
        )
        .map_err(|error| format!("failed to insert app settings: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit business state: {error}"))
    }

    pub fn save_stock_lanes(
        &mut self,
        mut lanes: Vec<StockLanePayload>,
    ) -> Result<Vec<StockLanePayload>, String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        for lane in &mut lanes {
            let current: Option<i64> = tx
                .query_row(
                    "SELECT row_version FROM stock_lanes WHERE id=?1",
                    params![lane.id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|error| error.to_string())?;
            if let Some(version) = current {
                if lane.row_version != version {
                    return Err(format!("row_version_conflict:lane:{}", lane.id));
                }
                let changed = tx.execute("UPDATE stock_lanes SET name=?2,sort_order=?3,updated_at=?4,row_version=row_version+1 WHERE id=?1 AND row_version=?5",params![lane.id,lane.name,lane.sort_order,lane.updated_at,version]).map_err(|error| error.to_string())?;
                if changed == 0 {
                    return Err(format!("row_version_conflict:lane:{}", lane.id));
                }
                lane.row_version = version + 1;
            } else {
                lane.row_version = 1;
                tx.execute("INSERT INTO stock_lanes(id,name,sort_order,created_at,updated_at,row_version) VALUES(?1,?2,?3,?4,?5,1)",params![lane.id,lane.name,lane.sort_order,lane.created_at,lane.updated_at]).map_err(|error| error.to_string())?;
            }
        }
        tx.commit().map_err(|error| error.to_string())?;
        Ok(lanes)
    }

    pub fn save_stock_cards(
        &mut self,
        mut cards: Vec<StockCardPayload>,
    ) -> Result<Vec<StockCardPayload>, String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        for card in &mut cards {
            let current: Option<i64> = tx
                .query_row(
                    "SELECT row_version FROM stock_cards WHERE id=?1",
                    params![card.id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|error| error.to_string())?;
            if let Some(version) = current {
                if card.row_version != version {
                    return Err(format!("row_version_conflict:card:{}", card.id));
                }
                let changed = tx.execute("UPDATE stock_cards SET lane_id=?2,market=?3,symbol=?4,name=?5,instrument_id=?6,sort_order=?7,updated_at=?8,row_version=row_version+1 WHERE id=?1 AND row_version=?9",params![card.id,card.lane_id,card.market,card.symbol,card_name(card),card.instrument_id,card.sort_order,card.updated_at,version]).map_err(|error| error.to_string())?;
                if changed == 0 {
                    return Err(format!("row_version_conflict:card:{}", card.id));
                }
                card.row_version = version + 1;
            } else {
                card.row_version = 1;
                tx.execute("INSERT INTO stock_cards(id,lane_id,market,symbol,name,instrument_id,planned_buy_price,planned_sell_price,pinned,sort_order,created_at,updated_at,row_version,planned_buy_quantity,planned_sell_quantity) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,0,?9,?10,?11,1,?12,?13)",params![card.id,card.lane_id,card.market,card.symbol,card_name(card),card.instrument_id,card.planned_buy_price,card.planned_sell_price,card.sort_order,card.created_at,card.updated_at,card.planned_buy_quantity,card.planned_sell_quantity]).map_err(|error| error.to_string())?;
            }
        }
        tx.commit().map_err(|error| error.to_string())?;
        Ok(cards)
    }

    pub fn load_app_settings(&self) -> Result<AppSettingsPayload, String> {
        let mut settings = self.load_settings()?;
        crate::models::apply_active(&self.connection, &mut settings)?;
        Ok(settings)
    }

    pub fn save_app_settings(
        &mut self,
        settings: AppSettingsPayload,
    ) -> Result<AppSettingsPayload, String> {
        self.write_app_settings(settings, true)
    }

    fn write_app_settings(
        &mut self,
        settings: AppSettingsPayload,
        overwrite_existing: bool,
    ) -> Result<AppSettingsPayload, String> {
        let quote_fallback_provider_ids =
            serde_json::to_string(&settings.quote_fallback_provider_ids)
                .map_err(|error| format!("failed to encode fallback providers: {error}"))?;
        let chart_fallback_provider_ids =
            serde_json::to_string(&settings.chart_fallback_provider_ids)
                .map_err(|error| format!("failed to encode chart fallback providers: {error}"))?;
        self.connection
            .execute(
                "INSERT INTO app_settings (
                    id, active_provider_id, fallback_provider_ids, chart_provider_id, chart_fallback_provider_ids, refresh_interval_ms,
                    auto_refresh_enabled, request_timeout_ms, near_price_threshold,
                    notifications_enabled, notification_cooldown_ms, notify_near_buy_enabled,
                    notify_near_sell_enabled, max_batch_size, enable_fallback, enable_chart_fallback, enable_cache_fallback,
                    stale_after_ms, launch_at_login_enabled, floating_window_initial_position,
                    ai_analysis_provider_id, codex_cli_path, openai_compatible_base_url,
                    openai_compatible_model, ai_analysis_prompt, technical_ai_prompt, ai_analysis_timeout_ms,
                    default_analysis_type, default_analysis_horizon, technical_ai_include_chart_image, updated_at, notify_task_completed_enabled, auto_refresh_mode
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33)
                ON CONFLICT(id) DO UPDATE SET
                    active_provider_id = excluded.active_provider_id,
                    fallback_provider_ids = excluded.fallback_provider_ids,
                    chart_provider_id = excluded.chart_provider_id,
                    chart_fallback_provider_ids = excluded.chart_fallback_provider_ids,
                    refresh_interval_ms = excluded.refresh_interval_ms,
                    auto_refresh_enabled = excluded.auto_refresh_enabled,
                    request_timeout_ms = excluded.request_timeout_ms,
                    near_price_threshold = excluded.near_price_threshold,
                    notifications_enabled = excluded.notifications_enabled,
                    notification_cooldown_ms = excluded.notification_cooldown_ms,
                    notify_near_buy_enabled = excluded.notify_near_buy_enabled,
                    notify_near_sell_enabled = excluded.notify_near_sell_enabled,
                    max_batch_size = excluded.max_batch_size,
                    enable_fallback = excluded.enable_fallback,
                    enable_chart_fallback = excluded.enable_chart_fallback,
                    enable_cache_fallback = excluded.enable_cache_fallback,
                    stale_after_ms = excluded.stale_after_ms,
                    launch_at_login_enabled = excluded.launch_at_login_enabled,
                    floating_window_initial_position = excluded.floating_window_initial_position,
                    ai_analysis_provider_id = excluded.ai_analysis_provider_id,
                    codex_cli_path = excluded.codex_cli_path,
                    openai_compatible_base_url = excluded.openai_compatible_base_url,
                    openai_compatible_model = excluded.openai_compatible_model,
                    ai_analysis_prompt = excluded.ai_analysis_prompt,
                    technical_ai_prompt = excluded.technical_ai_prompt,
                    ai_analysis_timeout_ms = excluded.ai_analysis_timeout_ms,
                    default_analysis_type = excluded.default_analysis_type,
                    default_analysis_horizon = excluded.default_analysis_horizon,
                    technical_ai_include_chart_image = excluded.technical_ai_include_chart_image,
                    notify_task_completed_enabled = excluded.notify_task_completed_enabled,
                    auto_refresh_mode = excluded.auto_refresh_mode,
                    updated_at = excluded.updated_at WHERE ?34=1",
                params![
                    SETTINGS_ID,
                    settings.quote_provider_id,
                    quote_fallback_provider_ids,
                    settings.chart_provider_id,
                    chart_fallback_provider_ids,
                    settings.refresh_interval_ms,
                    bool_to_int(settings.auto_refresh_enabled),
                    settings.request_timeout_ms,
                    settings.near_price_threshold,
                    bool_to_int(settings.notifications_enabled),
                    settings.notification_cooldown_ms,
                    bool_to_int(settings.notify_near_buy_enabled),
                    bool_to_int(settings.notify_near_sell_enabled),
                    settings.max_batch_size,
                    bool_to_int(settings.enable_quote_fallback),
                    bool_to_int(settings.enable_chart_fallback),
                    bool_to_int(settings.enable_cache_fallback),
                    settings.stale_after_ms,
                    bool_to_int(settings.launch_at_login_enabled),
                    normalize_floating_window_initial_position(&settings.floating_window_initial_position),
                    normalize_ai_analysis_provider_id(&settings.ai_analysis_provider_id),
                    settings.codex_cli_path,
                    settings.openai_compatible_base_url,
                    settings.openai_compatible_model,
                    settings.ai_analysis_prompt,
                    settings.technical_ai_prompt,
                    normalize_ai_analysis_timeout_ms(settings.ai_analysis_timeout_ms),
                    normalize_analysis_type(&settings.default_analysis_type),
                    normalize_analysis_horizon(&settings.default_analysis_horizon),
                    bool_to_int(settings.technical_ai_include_chart_image),
                    now_iso(),
                    bool_to_int(settings.notify_task_completed_enabled),
                    settings.auto_refresh_mode
                        .unwrap_or_else(|| AutoRefreshMode::from_legacy(settings.auto_refresh_enabled)).as_str(),
                    bool_to_int(overwrite_existing)
                ],
            )
            .map_err(|error| format!("failed to save app settings: {error}"))?;

        self.load_settings()
    }

    pub fn toggle_auto_refresh_enabled(&mut self) -> Result<AppSettingsPayload, String> {
        let mut settings = self.load_settings()?;
        let mode = settings
            .auto_refresh_mode
            .unwrap_or_else(|| AutoRefreshMode::from_legacy(settings.auto_refresh_enabled));
        settings.auto_refresh_enabled = mode == AutoRefreshMode::Off;
        settings.auto_refresh_mode =
            Some(AutoRefreshMode::from_legacy(settings.auto_refresh_enabled));
        self.save_app_settings(settings)
    }

    pub fn load_quote_cache(&self) -> Result<Vec<QuoteCachePayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT market, symbol, provider_id, name, price, change_amount, change_percent,
                    open, high, low, previous_close, turnover_amount, volume, quote_updated_at,
                    cached_at, stale, error
                FROM quote_cache
                ORDER BY cached_at ASC",
            )
            .map_err(|error| format!("failed to prepare quote cache query: {error}"))?;

        let rows = statement
            .query_map([], |row| {
                Ok(QuoteCachePayload {
                    market: row.get(0)?,
                    symbol: row.get(1)?,
                    provider_id: row.get(2)?,
                    name: row.get(3)?,
                    price: row.get(4)?,
                    change_amount: row.get(5)?,
                    change_percent: row.get(6)?,
                    open: row.get(7)?,
                    high: row.get(8)?,
                    low: row.get(9)?,
                    previous_close: row.get(10)?,
                    turnover_amount: row.get(11)?,
                    volume: row.get(12)?,
                    quote_updated_at: row.get(13)?,
                    cached_at: row.get(14)?,
                    stale: int_to_bool(row.get::<_, i64>(15)?),
                    error: row.get(16)?,
                })
            })
            .map_err(|error| format!("failed to load quote cache: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read quote cache row: {error}"))
    }

    pub fn save_quote_cache(&mut self, quotes: Vec<QuoteCachePayload>) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start quote cache transaction: {error}"))?;

        for quote in quotes {
            tx.execute(
                "INSERT INTO quote_cache (
                    market, symbol, provider_id, name, price, change_amount, change_percent,
                    open, high, low, previous_close, turnover_amount, volume, quote_updated_at,
                    cached_at, stale, error
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
                ON CONFLICT(market, symbol, provider_id) DO UPDATE SET
                    name = excluded.name,
                    price = excluded.price,
                    change_amount = excluded.change_amount,
                    change_percent = excluded.change_percent,
                    open = excluded.open,
                    high = excluded.high,
                    low = excluded.low,
                    previous_close = excluded.previous_close,
                    turnover_amount = excluded.turnover_amount,
                    volume = excluded.volume,
                    quote_updated_at = excluded.quote_updated_at,
                    cached_at = excluded.cached_at,
                    stale = excluded.stale,
                    error = excluded.error",
                params![
                    quote.market,
                    quote.symbol,
                    quote.provider_id,
                    quote.name,
                    quote.price,
                    quote.change_amount,
                    quote.change_percent,
                    quote.open,
                    quote.high,
                    quote.low,
                    quote.previous_close,
                    quote.turnover_amount,
                    quote.volume,
                    quote.quote_updated_at,
                    quote.cached_at,
                    bool_to_int(quote.stale),
                    quote.error
                ],
            )
            .map_err(|error| format!("failed to upsert quote cache: {error}"))?;
        }

        tx.commit()
            .map_err(|error| format!("failed to commit quote cache: {error}"))
    }

    pub fn load_alert_states(&self) -> Result<Vec<AlertStatePayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT stock_card_id, alert_kind, target_price, last_state, last_notified_at,
                    last_entered_at, updated_at
                FROM alert_states
                ORDER BY updated_at ASC",
            )
            .map_err(|error| format!("failed to prepare alert_states query: {error}"))?;

        let rows = statement
            .query_map([], |row| {
                Ok(AlertStatePayload {
                    stock_card_id: row.get(0)?,
                    alert_kind: row.get(1)?,
                    target_price: row.get(2)?,
                    last_state: row.get(3)?,
                    last_notified_at: row.get(4)?,
                    last_entered_at: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            })
            .map_err(|error| format!("failed to load alert states: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read alert state row: {error}"))
    }

    pub fn save_alert_states(&mut self, states: Vec<AlertStatePayload>) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start alert state transaction: {error}"))?;

        for state in states {
            tx.execute(
                "INSERT INTO alert_states (
                    stock_card_id, alert_kind, target_price, last_state, last_notified_at,
                    last_entered_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(stock_card_id, alert_kind, target_price) DO UPDATE SET
                    last_state = excluded.last_state,
                    last_notified_at = excluded.last_notified_at,
                    last_entered_at = excluded.last_entered_at,
                    updated_at = excluded.updated_at",
                params![
                    state.stock_card_id,
                    state.alert_kind,
                    state.target_price,
                    state.last_state,
                    state.last_notified_at,
                    state.last_entered_at,
                    state.updated_at
                ],
            )
            .map_err(|error| format!("failed to upsert alert state: {error}"))?;
        }

        tx.commit()
            .map_err(|error| format!("failed to commit alert states: {error}"))
    }

    pub fn append_alert_events(&mut self, events: Vec<AlertEventPayload>) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start alert event transaction: {error}"))?;

        for event in events {
            tx.execute(
                "INSERT INTO alert_events (
                    id, stock_card_id, market, symbol, alert_kind, target_price, current_price,
                    message, notified_at, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    event.id,
                    event.stock_card_id,
                    event.market,
                    event.symbol,
                    event.alert_kind,
                    event.target_price,
                    event.current_price,
                    event.message,
                    event.notified_at,
                    event.created_at
                ],
            )
            .map_err(|error| format!("failed to insert alert event: {error}"))?;
        }

        tx.commit()
            .map_err(|error| format!("failed to commit alert events: {error}"))
    }

    pub fn save_ai_provider_status(
        &mut self,
        status: AiProviderStatusPayload,
    ) -> Result<AiProviderStatusPayload, String> {
        let updated_at = now_iso();
        self.connection
            .execute(
                "INSERT INTO ai_provider_status_cache (
                    provider_id, display_name, status, version, executable_path,
                    last_checked_at, error_message, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                ON CONFLICT(provider_id) DO UPDATE SET
                    display_name = excluded.display_name,
                    status = excluded.status,
                    version = excluded.version,
                    executable_path = excluded.executable_path,
                    last_checked_at = excluded.last_checked_at,
                    error_message = excluded.error_message,
                    updated_at = excluded.updated_at",
                params![
                    status.provider_id,
                    status.display_name,
                    status.status,
                    status.version,
                    status.executable_path,
                    status.last_checked_at,
                    status.error_message,
                    updated_at
                ],
            )
            .map_err(|error| format!("failed to save AI provider status: {error}"))?;
        self.load_ai_provider_status(&status.provider_id)?
            .ok_or_else(|| "AI provider status row is missing after save".to_string())
    }

    pub fn load_ai_provider_status(
        &self,
        provider_id: &str,
    ) -> Result<Option<AiProviderStatusPayload>, String> {
        self.connection
            .query_row(
                "SELECT provider_id, display_name, status, version, executable_path,
                    last_checked_at, error_message
                FROM ai_provider_status_cache
                WHERE provider_id = ?1",
                params![provider_id],
                |row| {
                    Ok(AiProviderStatusPayload {
                        provider_id: row.get(0)?,
                        display_name: row.get(1)?,
                        status: row.get(2)?,
                        version: row.get(3)?,
                        executable_path: row.get(4)?,
                        last_checked_at: row.get(5)?,
                        error_message: row.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(|error| format!("failed to load AI provider status: {error}"))
    }

    pub fn append_stock_analysis_report(
        &mut self,
        report: StockAnalysisReportPayload,
    ) -> Result<StockAnalysisReportPayload, String> {
        self.connection
            .execute(
                "INSERT INTO stock_analysis_reports (
                    id, stock_card_id, market, symbol, stock_name, analysis_provider,
                    analysis_type, analysis_horizon, analysis_depth, input_snapshot_json,
                    news_snapshot_json, result_json, summary, risk_level, reference_buy_low,
                    reference_buy_high, reference_sell_low, reference_sell_high, has_news_data,
                    news_data_updated_at, quote_updated_at, analysis_started_at,
                    analysis_completed_at, status, error_message, created_at, updated_at
                ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                    ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27
                )",
                params![
                    report.id,
                    report.stock_card_id,
                    report.market,
                    report.symbol,
                    report.stock_name,
                    report.analysis_provider,
                    report.analysis_type,
                    report.analysis_horizon,
                    report.analysis_depth,
                    report.input_snapshot_json,
                    report.news_snapshot_json,
                    report.result_json,
                    report.summary,
                    report.risk_level,
                    report.reference_buy_low,
                    report.reference_buy_high,
                    report.reference_sell_low,
                    report.reference_sell_high,
                    bool_to_int(report.has_news_data),
                    report.news_data_updated_at,
                    report.quote_updated_at,
                    report.analysis_started_at,
                    report.analysis_completed_at,
                    report.status,
                    report.error_message,
                    report.created_at,
                    report.updated_at
                ],
            )
            .map_err(|error| format!("failed to insert stock analysis report: {error}"))?;
        self.load_stock_analysis_report_required(&report.id)
    }

    pub fn load_latest_stock_analysis_report(
        &self,
        stock_card_id: &str,
    ) -> Result<Option<StockAnalysisReportPayload>, String> {
        self.connection
            .query_row(
                &stock_analysis_report_select_sql(
                    "WHERE stock_card_id = ?1 AND status = 'success'
                    ORDER BY analysis_completed_at DESC
                    LIMIT 1",
                ),
                params![stock_card_id],
                stock_analysis_report_from_row,
            )
            .optional()
            .map_err(|error| format!("failed to load latest stock analysis report: {error}"))
    }

    pub fn load_stock_analysis_reports(
        &self,
        stock_card_id: &str,
    ) -> Result<Vec<StockAnalysisReportPayload>, String> {
        let sql = stock_analysis_report_select_sql(
            "WHERE stock_card_id = ?1 AND status = 'success'
            ORDER BY analysis_completed_at DESC",
        );
        let mut statement = self
            .connection
            .prepare(&sql)
            .map_err(|error| format!("failed to prepare stock analysis reports query: {error}"))?;
        let rows = statement
            .query_map(params![stock_card_id], stock_analysis_report_from_row)
            .map_err(|error| format!("failed to load stock analysis reports: {error}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read stock analysis report row: {error}"))
    }

    pub fn load_analyzed_stocks(&self) -> Result<Vec<AnalyzedStockPayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "
                WITH ranked AS (
                    SELECT
                        stock_card_id,
                        market,
                        symbol,
                        stock_name,
                        id AS latest_report_id,
                        analysis_completed_at AS latest_analysis_completed_at,
                        risk_level,
                        has_news_data,
                        COUNT(*) OVER (PARTITION BY stock_card_id) AS report_count,
                        ROW_NUMBER() OVER (
                            PARTITION BY stock_card_id
                            ORDER BY analysis_completed_at DESC, created_at DESC, id DESC
                        ) AS row_number
                    FROM stock_analysis_reports
                    WHERE status = 'success'
                )
                SELECT
                    stock_card_id,
                    market,
                    symbol,
                    stock_name,
                    latest_report_id,
                    latest_analysis_completed_at,
                    risk_level,
                    has_news_data,
                    report_count
                FROM ranked
                WHERE row_number = 1
                ORDER BY latest_analysis_completed_at DESC, stock_name ASC
                ",
            )
            .map_err(|error| format!("failed to prepare analyzed stocks query: {error}"))?;
        let rows = statement
            .query_map([], |row| {
                Ok(AnalyzedStockPayload {
                    stock_card_id: row.get(0)?,
                    market: row.get(1)?,
                    symbol: row.get(2)?,
                    stock_name: row.get(3)?,
                    latest_report_id: row.get(4)?,
                    latest_analysis_completed_at: row.get(5)?,
                    risk_level: row.get(6)?,
                    has_news_data: int_to_bool(row.get::<_, i64>(7)?),
                    report_count: row.get(8)?,
                })
            })
            .map_err(|error| format!("failed to load analyzed stocks: {error}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read analyzed stock row: {error}"))
    }

    pub fn append_technical_ai_report(
        &mut self,
        report: TechnicalAiReportPayload,
    ) -> Result<TechnicalAiReportPayload, String> {
        self.connection
            .execute(
                "INSERT INTO technical_ai_reports (
                    id, stock_card_id, market, symbol, stock_name, interval,
                    chart_provider_id, analysis_provider_id, model, rules_version,
                    ai_contract_version, source_fingerprint, analysis_input_fingerprint,
                    ai_input_fingerprint, quote_snapshot_json, input_snapshot_json,
                    result_json, summary, status, error_message, analysis_started_at,
                    analysis_completed_at, created_at, updated_at
                ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12,
                    ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24
                )",
                params![
                    report.id,
                    report.stock_card_id,
                    report.market,
                    report.symbol,
                    report.stock_name,
                    report.interval,
                    report.chart_provider_id,
                    report.analysis_provider_id,
                    report.model,
                    report.rules_version,
                    report.ai_contract_version,
                    report.source_fingerprint,
                    report.analysis_input_fingerprint,
                    report.ai_input_fingerprint,
                    report.quote_snapshot_json,
                    report.input_snapshot_json,
                    report.result_json,
                    report.summary,
                    report.status,
                    report.error_message,
                    report.analysis_started_at,
                    report.analysis_completed_at,
                    report.created_at,
                    report.updated_at
                ],
            )
            .map_err(|error| format!("failed to insert technical AI report: {error}"))?;
        self.load_technical_ai_report_required(&report.id)
    }

    pub fn load_latest_technical_ai_report(
        &self,
        stock_card_id: &str,
        interval: &str,
    ) -> Result<Option<TechnicalAiReportPayload>, String> {
        self.connection
            .query_row(
                &technical_ai_report_select_sql(
                    "WHERE stock_card_id = ?1 AND interval = ?2 AND status = 'success'
                    ORDER BY analysis_completed_at DESC, created_at DESC, id DESC LIMIT 1",
                ),
                params![stock_card_id, interval],
                technical_ai_report_from_row,
            )
            .optional()
            .map_err(|error| format!("failed to load latest technical AI report: {error}"))
    }

    pub fn load_technical_ai_reports(
        &self,
        stock_card_id: &str,
        interval: &str,
    ) -> Result<Vec<TechnicalAiReportPayload>, String> {
        let sql = technical_ai_report_select_sql(
            "WHERE stock_card_id = ?1 AND interval = ?2
            ORDER BY analysis_started_at DESC, created_at DESC, id DESC",
        );
        let mut statement = self
            .connection
            .prepare(&sql)
            .map_err(|error| format!("failed to prepare technical AI reports query: {error}"))?;
        let rows = statement
            .query_map(
                params![stock_card_id, interval],
                technical_ai_report_from_row,
            )
            .map_err(|error| format!("failed to load technical AI reports: {error}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read technical AI report: {error}"))
    }

    fn load_technical_ai_report_required(
        &self,
        id: &str,
    ) -> Result<TechnicalAiReportPayload, String> {
        self.connection
            .query_row(
                &technical_ai_report_select_sql("WHERE id = ?1"),
                params![id],
                technical_ai_report_from_row,
            )
            .map_err(|error| format!("failed to load technical AI report: {error}"))
    }

    fn load_stock_analysis_report_required(
        &self,
        id: &str,
    ) -> Result<StockAnalysisReportPayload, String> {
        self.connection
            .query_row(
                &stock_analysis_report_select_sql("WHERE id = ?1"),
                params![id],
                stock_analysis_report_from_row,
            )
            .map_err(|error| format!("failed to load stock analysis report: {error}"))
    }

    pub fn load_floating_stock_windows(&self) -> Result<Vec<FloatingStockWindowPayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT stock_card_id, is_pinned, x, y, width, height, created_at, updated_at
                FROM floating_stock_windows
                ORDER BY updated_at ASC",
            )
            .map_err(|error| format!("failed to prepare floating window query: {error}"))?;

        let rows = statement
            .query_map([], |row| {
                Ok(FloatingStockWindowPayload {
                    stock_card_id: row.get(0)?,
                    is_pinned: int_to_bool(row.get::<_, i64>(1)?),
                    x: row.get(2)?,
                    y: row.get(3)?,
                    width: row.get(4)?,
                    height: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            })
            .map_err(|error| format!("failed to load floating windows: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read floating window row: {error}"))
    }

    pub fn load_pinned_floating_stock_windows(
        &self,
    ) -> Result<Vec<FloatingStockWindowPayload>, String> {
        self.load_floating_stock_windows().map(|windows| {
            windows
                .into_iter()
                .filter(|window| window.is_pinned)
                .collect()
        })
    }

    pub fn pinned_floating_stock_window_count(&self) -> Result<usize, String> {
        self.load_pinned_floating_stock_windows()
            .map(|windows| windows.len())
    }

    pub fn load_shared_floating_window_state(
        &self,
    ) -> Result<Option<SharedFloatingWindowStatePayload>, String> {
        self.connection
            .query_row(
                "SELECT is_visible, x, y, width, height, updated_at
                FROM floating_window_state
                WHERE id = ?1",
                params![SHARED_FLOATING_WINDOW_ID],
                |row| {
                    Ok(SharedFloatingWindowStatePayload {
                        is_visible: int_to_bool(row.get::<_, i64>(0)?),
                        x: row.get(1)?,
                        y: row.get(2)?,
                        width: row.get(3)?,
                        height: row.get(4)?,
                        updated_at: row.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(|error| format!("failed to load shared floating window state: {error}"))
    }

    pub fn save_shared_floating_window_state(
        &mut self,
        state: SharedFloatingWindowStatePayload,
    ) -> Result<SharedFloatingWindowStatePayload, String> {
        self.connection
            .execute(
                "INSERT INTO floating_window_state (
                    id, is_visible, x, y, width, height, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(id) DO UPDATE SET
                    is_visible = excluded.is_visible,
                    x = excluded.x,
                    y = excluded.y,
                    width = excluded.width,
                    height = excluded.height,
                    updated_at = excluded.updated_at",
                params![
                    SHARED_FLOATING_WINDOW_ID,
                    bool_to_int(state.is_visible),
                    state.x,
                    state.y,
                    state.width,
                    state.height,
                    state.updated_at
                ],
            )
            .map_err(|error| format!("failed to save shared floating window state: {error}"))?;

        self.load_shared_floating_window_state()?
            .ok_or_else(|| "shared floating window state was not saved".to_string())
    }

    pub fn set_shared_floating_window_visibility(
        &mut self,
        is_visible: bool,
    ) -> Result<Option<SharedFloatingWindowStatePayload>, String> {
        let Some(mut state) = self.load_shared_floating_window_state()? else {
            return Ok(None);
        };
        state.is_visible = is_visible;
        state.updated_at = now_iso();
        self.save_shared_floating_window_state(state).map(Some)
    }

    pub fn pin_floating_stock_window(
        &mut self,
        stock_card_id: String,
    ) -> Result<FloatingStockWindowPayload, String> {
        let now = now_iso();
        let existing = self.load_floating_stock_window(&stock_card_id)?;
        let (x, y, width, height, created_at) = existing
            .map(|window| {
                (
                    window.x,
                    window.y,
                    window.width,
                    window.height,
                    window.created_at,
                )
            })
            .unwrap_or((80.0, 80.0, 220.0, 108.0, now.clone()));

        self.connection
            .execute(
                "INSERT INTO floating_stock_windows (
                    stock_card_id, is_pinned, x, y, width, height, created_at, updated_at
                ) VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(stock_card_id) DO UPDATE SET
                    is_pinned = 1,
                    x = excluded.x,
                    y = excluded.y,
                    width = excluded.width,
                    height = excluded.height,
                    updated_at = excluded.updated_at",
                params![&stock_card_id, x, y, width, height, created_at, now],
            )
            .map_err(|error| format!("failed to pin floating window: {error}"))?;

        self.load_floating_stock_window_required(&stock_card_id)
    }

    pub fn unpin_floating_stock_window(
        &mut self,
        stock_card_id: String,
    ) -> Result<FloatingStockWindowPayload, String> {
        let window = self.load_floating_stock_window(&stock_card_id)?;
        let now = now_iso();
        let (x, y, width, height, created_at) = window
            .map(|window| {
                (
                    window.x,
                    window.y,
                    window.width,
                    window.height,
                    window.created_at,
                )
            })
            .unwrap_or((80.0, 80.0, 220.0, 108.0, now.clone()));

        self.connection
            .execute(
                "INSERT INTO floating_stock_windows (
                    stock_card_id, is_pinned, x, y, width, height, created_at, updated_at
                ) VALUES (?1, 0, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(stock_card_id) DO UPDATE SET
                    is_pinned = 0,
                    updated_at = excluded.updated_at",
                params![&stock_card_id, x, y, width, height, created_at, now],
            )
            .map_err(|error| format!("failed to unpin floating window: {error}"))?;

        self.load_floating_stock_window_required(&stock_card_id)
    }

    pub fn save_floating_stock_window_geometry(
        &mut self,
        geometry: FloatingStockWindowGeometryPayload,
    ) -> Result<SharedFloatingWindowStatePayload, String> {
        let _compat_stock_card_id = &geometry.stock_card_id;
        let current = self.load_shared_floating_window_state()?;
        let state = SharedFloatingWindowStatePayload {
            is_visible: current.map(|state| state.is_visible).unwrap_or(true),
            x: geometry.x,
            y: geometry.y,
            width: geometry.width,
            height: geometry.height,
            updated_at: now_iso(),
        };

        self.save_shared_floating_window_state(state)
    }

    fn portable_counts(&self) -> Result<BackupCounts, String> {
        let counts = BACKUP_TABLES
            .iter()
            .map(|&table| self.table_count(table).map(|count| (table, count as usize)))
            .collect::<Result<BTreeMap<_, _>, _>>()?;
        Ok(backup_counts(|table| counts[table]))
    }

    fn run_migrations(&mut self) -> Result<(), String> {
        self.connection
            .execute(
                "CREATE TABLE IF NOT EXISTS schema_migrations (
                    version TEXT PRIMARY KEY,
                    applied_at TEXT NOT NULL
                )",
                [],
            )
            .map_err(|error| format!("failed to create schema_migrations: {error}"))?;

        if !self.migration_applied(INITIAL_SCHEMA_VERSION)? {
            self.apply_initial_schema()?;
        }
        if !self.migration_applied(ALERT_SCHEMA_VERSION)? {
            self.apply_alert_schema()?;
        }
        if !self.migration_applied(FLOATING_WINDOW_SCHEMA_VERSION)? {
            self.apply_floating_window_schema()?;
        }
        if !self.migration_applied(SHARED_FLOATING_WINDOW_SCHEMA_VERSION)? {
            self.apply_shared_floating_window_schema()?;
        }
        if !self.migration_applied(FLOATING_WINDOW_POSITION_SCHEMA_VERSION)? {
            self.apply_floating_window_position_schema()?;
        }
        if !self.migration_applied(AI_ANALYSIS_SCHEMA_VERSION)? {
            self.apply_ai_analysis_schema()?;
        }
        if !self.migration_applied(OPENAI_COMPATIBLE_ANALYSIS_SCHEMA_VERSION)? {
            self.apply_openai_compatible_analysis_schema()?;
        }
        if !self.migration_applied(TRADING_SCHEMA_VERSION)? {
            self.apply_trading_schema()?;
        }
        if !self.migration_applied(CHART_PROVIDER_SCHEMA_VERSION)? {
            self.apply_chart_provider_schema()?;
        }
        if !self.migration_applied(TECHNICAL_AI_SCHEMA_VERSION)? {
            self.apply_technical_ai_schema()?;
        }
        if !self.migration_applied(AI_PROMPT_SETTINGS_SCHEMA_VERSION)? {
            self.apply_ai_prompt_settings_schema()?;
        }
        if !self.migration_applied(TECHNICAL_AI_CHART_IMAGE_SETTINGS_SCHEMA_VERSION)? {
            self.apply_technical_ai_chart_image_settings_schema()?;
        }
        if !self.migration_applied(TASK_NOTIFICATION_SCHEMA_VERSION)? {
            if self.table_exists("app_settings")?
                && !self.column_exists("app_settings", "notify_task_completed_enabled")?
            {
                self.connection.execute("ALTER TABLE app_settings ADD COLUMN notify_task_completed_enabled INTEGER NOT NULL DEFAULT 1", []).map_err(|error| error.to_string())?;
            }
            self.record_migration(TASK_NOTIFICATION_SCHEMA_VERSION)?;
        }
        if !self.migration_applied(AUTO_REFRESH_MODE_SCHEMA_VERSION)? {
            if self.table_exists("app_settings")?
                && !self.column_exists("app_settings", "auto_refresh_mode")?
            {
                self.connection.execute(
                    "ALTER TABLE app_settings ADD COLUMN auto_refresh_mode TEXT NOT NULL DEFAULT ''
                     CHECK (auto_refresh_mode IN ('', 'off', 'on', 'smart'))", [],
                ).map_err(|error| error.to_string())?;
            }
            self.record_migration(AUTO_REFRESH_MODE_SCHEMA_VERSION)?;
        }
        crate::technical_alerts::apply_schema(&mut self.connection)?;
        crate::market_intelligence::apply_schema(&mut self.connection)?;
        if !self.migration_applied(AGENT_DATA_RESET_VERSION)? {
            self.apply_agent_data_reset()?;
        } else {
            crate::research::initialize(&self.connection)?;
        }
        crate::weixin::initialize(&self.connection)?;
        crate::models::initialize(&self.connection)?;
        crate::selection::initialize(&self.connection)?;
        crate::information_marks::initialize(&self.connection)?;

        Ok(())
    }

    fn apply_agent_data_reset(&mut self) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        let had_business_data: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM stock_lanes) OR EXISTS(SELECT 1 FROM stock_cards)
             OR EXISTS(SELECT 1 FROM app_settings)",
                [],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        tx.execute_batch("PRAGMA defer_foreign_keys=ON;")
            .map_err(|error| error.to_string())?;
        let tables = tx
            .prepare(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
            )
            .map_err(|error| error.to_string())?
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        // Keep identities, complete card fields and exact decimal trade records in place.
        // The migration marker makes this a one-time reset, including for an empty old board.
        for table in tables {
            if matches!(
                table.as_str(),
                "schema_migrations" | "stock_lanes" | "stock_cards" | "stock_trades"
            ) {
                continue;
            }
            let quoted = table.replace('"', "\"\"");
            tx.execute_batch(&format!("DELETE FROM \"{quoted}\";"))
                .map_err(|error| format!("failed to reset {table}: {error}"))?;
        }
        tx.execute_batch(
            "DROP TABLE IF EXISTS research_runs;
             DROP TABLE IF EXISTS research_tasks;
             DROP TABLE IF EXISTS research_settings;
             DROP TABLE IF EXISTS legacy_research_runs;",
        )
        .map_err(|error| error.to_string())?;
        crate::research::initialize_schema(&tx)?;
        if had_business_data {
            // Required settings have no SQL defaults; optional columns use schema defaults.
            tx.execute(
                "INSERT INTO app_settings(id,active_provider_id,fallback_provider_ids,
                 refresh_interval_ms,auto_refresh_enabled,request_timeout_ms,near_price_threshold,updated_at)
                 VALUES('default','sina','[\"tencent\"]',3000,0,5000,0.01,?1)",
                [now_iso()],
            ).map_err(|error| error.to_string())?;
        }
        tx.execute(
            "INSERT INTO schema_migrations(version,applied_at) VALUES(?1,?2)",
            params![AGENT_DATA_RESET_VERSION, now_iso()],
        )
        .map_err(|error| error.to_string())?;
        // Never re-import a pre-SQLite browser snapshot after discarding old auxiliary data.
        if had_business_data {
            tx.execute(
                "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(?1,?2)",
                params![LEGACY_LOCAL_STORAGE_VERSION, now_iso()],
            )
            .map_err(|error| error.to_string())?;
        }
        tx.commit().map_err(|error| error.to_string())
    }

    fn apply_initial_schema(&mut self) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start migration transaction: {error}"))?;

        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS stock_lanes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                sort_order INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS stock_cards (
                id TEXT PRIMARY KEY,
                lane_id TEXT NOT NULL,
                market TEXT NOT NULL,
                symbol TEXT NOT NULL,
                name TEXT NOT NULL,
                planned_buy_price REAL,
                planned_sell_price REAL,
                pinned INTEGER NOT NULL,
                sort_order INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                id TEXT PRIMARY KEY,
                active_provider_id TEXT NOT NULL,
                fallback_provider_ids TEXT NOT NULL,
                chart_provider_id TEXT NOT NULL DEFAULT 'sina',
                chart_fallback_provider_ids TEXT NOT NULL DEFAULT '[]',
                refresh_interval_ms INTEGER NOT NULL,
                auto_refresh_enabled INTEGER NOT NULL,
                request_timeout_ms INTEGER NOT NULL,
                near_price_threshold REAL NOT NULL,
                notifications_enabled INTEGER NOT NULL DEFAULT 0,
                notification_cooldown_ms INTEGER NOT NULL DEFAULT 1800000,
                notify_near_buy_enabled INTEGER NOT NULL DEFAULT 1,
                notify_near_sell_enabled INTEGER NOT NULL DEFAULT 1,
                notify_task_completed_enabled INTEGER NOT NULL DEFAULT 1,
                max_batch_size INTEGER NOT NULL DEFAULT 50,
                enable_fallback INTEGER NOT NULL DEFAULT 1,
                enable_chart_fallback INTEGER NOT NULL DEFAULT 1,
                enable_cache_fallback INTEGER NOT NULL DEFAULT 1,
                stale_after_ms INTEGER NOT NULL DEFAULT 15000,
                launch_at_login_enabled INTEGER NOT NULL DEFAULT 0,
                floating_window_initial_position TEXT NOT NULL DEFAULT 'topRight',
                ai_analysis_provider_id TEXT NOT NULL DEFAULT 'openai-compatible',
                codex_cli_path TEXT NOT NULL DEFAULT '',
                openai_compatible_base_url TEXT NOT NULL DEFAULT '',
                openai_compatible_model TEXT NOT NULL DEFAULT '',
                ai_analysis_prompt TEXT NOT NULL DEFAULT '',
                technical_ai_prompt TEXT NOT NULL DEFAULT '',
                technical_ai_include_chart_image INTEGER NOT NULL DEFAULT 0,
                ai_analysis_timeout_ms INTEGER NOT NULL DEFAULT 90000,
                default_analysis_type TEXT NOT NULL DEFAULT 'quick',
                default_analysis_horizon TEXT NOT NULL DEFAULT 'short',
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS quote_cache (
                market TEXT NOT NULL,
                symbol TEXT NOT NULL,
                provider_id TEXT NOT NULL,
                name TEXT NOT NULL,
                price REAL,
                change_amount REAL,
                change_percent REAL,
                open REAL,
                high REAL,
                low REAL,
                previous_close REAL,
                turnover_amount REAL,
                volume REAL,
                quote_updated_at TEXT NOT NULL,
                cached_at TEXT NOT NULL,
                stale INTEGER NOT NULL,
                error TEXT,
                PRIMARY KEY(market, symbol, provider_id)
            );
            ",
        )
        .map_err(|error| format!("failed to apply initial schema: {error}"))?;

        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![INITIAL_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record initial migration: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit initial migration: {error}"))
    }

    fn apply_alert_schema(&mut self) -> Result<(), String> {
        let missing_columns = [
            ("notifications_enabled", "INTEGER NOT NULL DEFAULT 0"),
            (
                "notification_cooldown_ms",
                "INTEGER NOT NULL DEFAULT 1800000",
            ),
            ("notify_near_buy_enabled", "INTEGER NOT NULL DEFAULT 1"),
            ("notify_near_sell_enabled", "INTEGER NOT NULL DEFAULT 1"),
            ("max_batch_size", "INTEGER NOT NULL DEFAULT 50"),
            ("enable_fallback", "INTEGER NOT NULL DEFAULT 1"),
            ("enable_cache_fallback", "INTEGER NOT NULL DEFAULT 1"),
            ("stale_after_ms", "INTEGER NOT NULL DEFAULT 15000"),
        ]
        .into_iter()
        .filter_map(
            |(column, definition)| match self.column_exists("app_settings", column) {
                Ok(true) => None,
                Ok(false) => Some(Ok((column, definition))),
                Err(error) => Some(Err(error)),
            },
        )
        .collect::<Result<Vec<_>, _>>()?;

        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start alert migration transaction: {error}"))?;

        for (column, definition) in missing_columns {
            tx.execute(
                &format!("ALTER TABLE app_settings ADD COLUMN {column} {definition}"),
                [],
            )
            .map_err(|error| format!("failed to add app_settings.{column}: {error}"))?;
        }

        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS alert_states (
                stock_card_id TEXT NOT NULL,
                alert_kind TEXT NOT NULL,
                target_price REAL NOT NULL,
                last_state TEXT NOT NULL,
                last_notified_at TEXT,
                last_entered_at TEXT,
                updated_at TEXT NOT NULL,
                PRIMARY KEY(stock_card_id, alert_kind, target_price)
            );

            CREATE TABLE IF NOT EXISTS alert_events (
                id TEXT PRIMARY KEY,
                stock_card_id TEXT NOT NULL,
                market TEXT NOT NULL,
                symbol TEXT NOT NULL,
                alert_kind TEXT NOT NULL,
                target_price REAL NOT NULL,
                current_price REAL NOT NULL,
                message TEXT NOT NULL,
                notified_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            ",
        )
        .map_err(|error| format!("failed to apply alert schema: {error}"))?;

        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![ALERT_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record alert migration: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit alert migration: {error}"))
    }

    fn apply_floating_window_schema(&mut self) -> Result<(), String> {
        let missing_columns = [("launch_at_login_enabled", "INTEGER NOT NULL DEFAULT 0")]
            .into_iter()
            .filter_map(
                |(column, definition)| match self.column_exists("app_settings", column) {
                    Ok(true) => None,
                    Ok(false) => Some(Ok((column, definition))),
                    Err(error) => Some(Err(error)),
                },
            )
            .collect::<Result<Vec<_>, _>>()?;

        let tx = self.connection.transaction().map_err(|error| {
            format!("failed to start floating window migration transaction: {error}")
        })?;

        for (column, definition) in missing_columns {
            tx.execute(
                &format!("ALTER TABLE app_settings ADD COLUMN {column} {definition}"),
                [],
            )
            .map_err(|error| format!("failed to add app_settings.{column}: {error}"))?;
        }

        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS floating_stock_windows (
                stock_card_id TEXT PRIMARY KEY,
                is_pinned INTEGER NOT NULL,
                x REAL NOT NULL,
                y REAL NOT NULL,
                width REAL NOT NULL,
                height REAL NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            ",
        )
        .map_err(|error| format!("failed to apply floating window schema: {error}"))?;

        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![FLOATING_WINDOW_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record floating window migration: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit floating window migration: {error}"))
    }

    fn apply_shared_floating_window_schema(&mut self) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(|error| {
            format!("failed to start shared floating window migration transaction: {error}")
        })?;

        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS floating_window_state (
                id TEXT PRIMARY KEY,
                is_visible INTEGER NOT NULL,
                x REAL NOT NULL,
                y REAL NOT NULL,
                width REAL NOT NULL,
                height REAL NOT NULL,
                updated_at TEXT NOT NULL
            );

            INSERT OR IGNORE INTO floating_window_state (
                id, is_visible, x, y, width, height, updated_at
            )
            SELECT 'default', 1, x, y,
                CASE WHEN width > 260 THEN width ELSE 260 END,
                CASE WHEN height > 108 THEN height ELSE 108 END,
                updated_at
            FROM floating_stock_windows
            WHERE is_pinned = 1
            ORDER BY updated_at ASC
            LIMIT 1;
            ",
        )
        .map_err(|error| format!("failed to apply shared floating window schema: {error}"))?;

        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![SHARED_FLOATING_WINDOW_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record shared floating window migration: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit shared floating window migration: {error}"))
    }

    fn apply_floating_window_position_schema(&mut self) -> Result<(), String> {
        if self.table_exists("app_settings")?
            && !self.column_exists("app_settings", "floating_window_initial_position")?
        {
            self.connection
                .execute(
                    "ALTER TABLE app_settings ADD COLUMN floating_window_initial_position TEXT NOT NULL DEFAULT 'topRight'",
                    [],
                )
                .map_err(|error| format!("failed to add app_settings.floating_window_initial_position: {error}"))?;
        }

        self.record_migration(FLOATING_WINDOW_POSITION_SCHEMA_VERSION)
    }

    fn apply_ai_analysis_schema(&mut self) -> Result<(), String> {
        let missing_columns = if self.table_exists("app_settings")? {
            [
                (
                    "ai_analysis_provider_id",
                    "TEXT NOT NULL DEFAULT 'openai-compatible'",
                ),
                ("codex_cli_path", "TEXT NOT NULL DEFAULT ''"),
                ("openai_compatible_base_url", "TEXT NOT NULL DEFAULT ''"),
                ("openai_compatible_model", "TEXT NOT NULL DEFAULT ''"),
                ("ai_analysis_timeout_ms", "INTEGER NOT NULL DEFAULT 90000"),
                ("default_analysis_type", "TEXT NOT NULL DEFAULT 'quick'"),
                ("default_analysis_horizon", "TEXT NOT NULL DEFAULT 'short'"),
            ]
            .into_iter()
            .filter_map(
                |(column, definition)| match self.column_exists("app_settings", column) {
                    Ok(true) => None,
                    Ok(false) => Some(Ok((column, definition))),
                    Err(error) => Some(Err(error)),
                },
            )
            .collect::<Result<Vec<_>, _>>()?
        } else {
            Vec::new()
        };

        let tx = self.connection.transaction().map_err(|error| {
            format!("failed to start AI analysis migration transaction: {error}")
        })?;

        for (column, definition) in missing_columns {
            tx.execute(
                &format!("ALTER TABLE app_settings ADD COLUMN {column} {definition}"),
                [],
            )
            .map_err(|error| format!("failed to add app_settings.{column}: {error}"))?;
        }

        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS stock_analysis_reports (
                id TEXT PRIMARY KEY,
                stock_card_id TEXT NOT NULL,
                market TEXT NOT NULL,
                symbol TEXT NOT NULL,
                stock_name TEXT NOT NULL,
                analysis_provider TEXT NOT NULL,
                analysis_type TEXT NOT NULL,
                analysis_horizon TEXT NOT NULL,
                analysis_depth TEXT NOT NULL,
                input_snapshot_json TEXT NOT NULL,
                news_snapshot_json TEXT NOT NULL,
                result_json TEXT NOT NULL,
                summary TEXT NOT NULL,
                risk_level TEXT NOT NULL,
                reference_buy_low REAL,
                reference_buy_high REAL,
                reference_sell_low REAL,
                reference_sell_high REAL,
                has_news_data INTEGER NOT NULL,
                news_data_updated_at TEXT,
                quote_updated_at TEXT,
                analysis_started_at TEXT NOT NULL,
                analysis_completed_at TEXT,
                status TEXT NOT NULL,
                error_message TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_stock_analysis_reports_card_completed
                ON stock_analysis_reports(stock_card_id, status, analysis_completed_at DESC);

            CREATE TABLE IF NOT EXISTS ai_provider_status_cache (
                provider_id TEXT PRIMARY KEY,
                display_name TEXT NOT NULL,
                status TEXT NOT NULL,
                version TEXT,
                executable_path TEXT,
                last_checked_at TEXT,
                error_message TEXT,
                updated_at TEXT NOT NULL
            );
            ",
        )
        .map_err(|error| format!("failed to apply AI analysis schema: {error}"))?;

        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![AI_ANALYSIS_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record AI analysis migration: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit AI analysis migration: {error}"))
    }

    fn apply_openai_compatible_analysis_schema(&mut self) -> Result<(), String> {
        let has_app_settings = self.table_exists("app_settings")?;
        let missing_columns = if has_app_settings {
            [
                ("openai_compatible_base_url", "TEXT NOT NULL DEFAULT ''"),
                ("openai_compatible_model", "TEXT NOT NULL DEFAULT ''"),
            ]
            .into_iter()
            .filter_map(
                |(column, definition)| match self.column_exists("app_settings", column) {
                    Ok(true) => None,
                    Ok(false) => Some(Ok((column, definition))),
                    Err(error) => Some(Err(error)),
                },
            )
            .collect::<Result<Vec<_>, _>>()?
        } else {
            Vec::new()
        };
        let tx = self.connection.transaction().map_err(|error| {
            format!("failed to start OpenAI-compatible analysis migration transaction: {error}")
        })?;

        if has_app_settings {
            for (column, definition) in missing_columns {
                tx.execute(
                    &format!("ALTER TABLE app_settings ADD COLUMN {column} {definition}"),
                    [],
                )
                .map_err(|error| format!("failed to add app_settings.{column}: {error}"))?;
            }
            tx.execute(
                "UPDATE app_settings
                SET ai_analysis_provider_id = 'openai-compatible'
                WHERE ai_analysis_provider_id IN ('codex-cli', 'claude-cli', 'anthropic-compatible')",
                [],
            )
            .map_err(|error| format!("failed to normalize AI analysis provider setting: {error}"))?;
        }

        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![OPENAI_COMPATIBLE_ANALYSIS_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| {
            format!("failed to record OpenAI-compatible analysis migration: {error}")
        })?;

        tx.commit().map_err(|error| {
            format!("failed to commit OpenAI-compatible analysis migration: {error}")
        })
    }

    fn apply_ai_prompt_settings_schema(&mut self) -> Result<(), String> {
        let columns = [
            ("ai_analysis_prompt", "TEXT NOT NULL DEFAULT ''"),
            ("technical_ai_prompt", "TEXT NOT NULL DEFAULT ''"),
        ];
        if self.table_exists("app_settings")? {
            for (column, definition) in columns {
                if !self.column_exists("app_settings", column)? {
                    self.connection
                        .execute(
                            &format!("ALTER TABLE app_settings ADD COLUMN {column} {definition}"),
                            [],
                        )
                        .map_err(|error| format!("failed to add app_settings.{column}: {error}"))?;
                }
            }
        }
        self.record_migration(AI_PROMPT_SETTINGS_SCHEMA_VERSION)
    }

    fn apply_technical_ai_chart_image_settings_schema(&mut self) -> Result<(), String> {
        if self.table_exists("app_settings")?
            && !self.column_exists("app_settings", "technical_ai_include_chart_image")?
        {
            self.connection
                .execute(
                    "ALTER TABLE app_settings ADD COLUMN technical_ai_include_chart_image INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|error| format!("failed to add app_settings.technical_ai_include_chart_image: {error}"))?;
        }
        self.record_migration(TECHNICAL_AI_CHART_IMAGE_SETTINGS_SCHEMA_VERSION)
    }

    fn apply_chart_provider_schema(&mut self) -> Result<(), String> {
        let columns = [
            ("chart_provider_id", "TEXT NOT NULL DEFAULT 'sina'"),
            ("chart_fallback_provider_ids", "TEXT NOT NULL DEFAULT '[]'"),
            ("enable_chart_fallback", "INTEGER NOT NULL DEFAULT 1"),
        ];
        if self.table_exists("app_settings")? {
            for (column, definition) in columns {
                if !self.column_exists("app_settings", column)? {
                    self.connection
                        .execute(
                            &format!("ALTER TABLE app_settings ADD COLUMN {column} {definition}"),
                            [],
                        )
                        .map_err(|error| format!("failed to add app_settings.{column}: {error}"))?;
                }
            }
        }
        self.connection
            .execute(
                "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params![CHART_PROVIDER_SCHEMA_VERSION, now_iso()],
            )
            .map_err(|error| format!("failed to record chart provider migration: {error}"))?;
        Ok(())
    }

    fn apply_technical_ai_schema(&mut self) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start technical AI migration: {error}"))?;
        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS technical_ai_reports (
                id TEXT PRIMARY KEY,
                stock_card_id TEXT NOT NULL,
                market TEXT NOT NULL,
                symbol TEXT NOT NULL,
                stock_name TEXT NOT NULL,
                interval TEXT NOT NULL,
                chart_provider_id TEXT NOT NULL,
                analysis_provider_id TEXT NOT NULL,
                model TEXT NOT NULL,
                rules_version TEXT NOT NULL,
                ai_contract_version TEXT NOT NULL,
                source_fingerprint TEXT NOT NULL,
                analysis_input_fingerprint TEXT NOT NULL,
                ai_input_fingerprint TEXT NOT NULL,
                quote_snapshot_json TEXT NOT NULL,
                input_snapshot_json TEXT NOT NULL,
                result_json TEXT NOT NULL,
                summary TEXT NOT NULL,
                status TEXT NOT NULL,
                error_message TEXT,
                analysis_started_at TEXT NOT NULL,
                analysis_completed_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_technical_ai_reports_card_interval_completed
                ON technical_ai_reports(stock_card_id, interval, status, analysis_completed_at DESC);
            ",
        )
        .map_err(|error| format!("failed to apply technical AI schema: {error}"))?;
        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![TECHNICAL_AI_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record technical AI migration: {error}"))?;
        tx.commit()
            .map_err(|error| format!("failed to commit technical AI migration: {error}"))
    }

    fn apply_trading_schema(&mut self) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start trading migration transaction: {error}"))?;
        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS stock_trades (
                id TEXT PRIMARY KEY,
                stock_card_id TEXT NOT NULL,
                side TEXT NOT NULL CHECK(side IN ('buy', 'sell')),
                quantity TEXT NOT NULL,
                unit_price TEXT NOT NULL,
                amount TEXT NOT NULL,
                executed_at TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_stock_trades_card_time
                ON stock_trades(stock_card_id, executed_at, created_at, id);
            ",
        )
        .map_err(|error| format!("failed to apply trading schema: {error}"))?;
        tx.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![TRADING_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record trading migration: {error}"))?;
        tx.commit()
            .map_err(|error| format!("failed to commit trading migration: {error}"))
    }

    fn import_legacy_if_eligible(
        &mut self,
        legacy_state: Option<BusinessStatePayload>,
    ) -> Result<bool, String> {
        if legacy_state.is_none()
            || self.business_tables_have_data()?
            || self.migration_applied(LEGACY_LOCAL_STORAGE_VERSION)?
        {
            return Ok(false);
        }

        self.save_business_state(legacy_state.expect("legacy_state checked"))?;
        self.record_migration(LEGACY_LOCAL_STORAGE_VERSION)?;
        Ok(true)
    }

    pub(crate) fn load_lanes(&self) -> Result<Vec<StockLanePayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT id, name, sort_order, created_at, updated_at, row_version
                FROM stock_lanes
                ORDER BY sort_order ASC",
            )
            .map_err(|error| format!("failed to prepare stock_lanes query: {error}"))?;

        let rows = statement
            .query_map([], |row| {
                Ok(StockLanePayload {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    sort_order: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                    row_version: row.get(5)?,
                })
            })
            .map_err(|error| format!("failed to load stock lanes: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read stock lane row: {error}"))
    }

    pub(crate) fn load_cards(&self) -> Result<Vec<StockCardPayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT id, lane_id, market, symbol, name, instrument_id, planned_buy_price, planned_sell_price,
                    pinned, sort_order, created_at, updated_at, row_version, planned_buy_quantity, planned_sell_quantity
                FROM stock_cards
                ORDER BY lane_id ASC, sort_order ASC",
            )
            .map_err(|error| format!("failed to prepare stock_cards query: {error}"))?;

        let rows = statement
            .query_map([], |row| {
                Ok(StockCardPayload {
                    id: row.get(0)?,
                    lane_id: row.get(1)?,
                    market: row.get(2)?,
                    symbol: row.get(3)?,
                    name: Some(row.get(4)?),
                    instrument_id: row.get(5)?,
                    planned_buy_price: row.get(6)?,
                    planned_sell_price: row.get(7)?,
                    planned_buy_quantity: row.get(13)?,
                    planned_sell_quantity: row.get(14)?,
                    pinned: false,
                    sort_order: row.get(9)?,
                    created_at: row.get(10)?,
                    updated_at: row.get(11)?,
                    row_version: row.get(12)?,
                })
            })
            .map_err(|error| format!("failed to load stock cards: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read stock card row: {error}"))
    }

    fn load_settings(&self) -> Result<AppSettingsPayload, String> {
        self.connection
            .query_row(
                "SELECT active_provider_id, fallback_provider_ids, chart_provider_id, chart_fallback_provider_ids, refresh_interval_ms,
                    auto_refresh_enabled, request_timeout_ms, near_price_threshold,
                    notifications_enabled, notification_cooldown_ms, notify_near_buy_enabled,
                    notify_near_sell_enabled, max_batch_size, enable_fallback, enable_chart_fallback, enable_cache_fallback,
                    stale_after_ms, launch_at_login_enabled, floating_window_initial_position,
                    ai_analysis_provider_id, codex_cli_path, openai_compatible_base_url,
                    openai_compatible_model, ai_analysis_prompt, technical_ai_prompt, ai_analysis_timeout_ms,
                    default_analysis_type, default_analysis_horizon, technical_ai_include_chart_image, notify_task_completed_enabled, auto_refresh_mode
                FROM app_settings
                WHERE id = ?1",
                params![SETTINGS_ID],
                |row| {
                    let quote_fallback_provider_ids: String = row.get(1)?;
                    let chart_fallback_provider_ids: String = row.get(3)?;
                    let auto_refresh_enabled = int_to_bool(row.get(5)?);
                    Ok(AppSettingsPayload {
                        quote_provider_id: row.get(0)?,
                        quote_fallback_provider_ids: serde_json::from_str(&quote_fallback_provider_ids)
                            .unwrap_or_default(),
                        chart_provider_id: row.get(2)?,
                        chart_fallback_provider_ids: serde_json::from_str(&chart_fallback_provider_ids).unwrap_or_default(),
                        refresh_interval_ms: row.get(4)?,
                        auto_refresh_enabled,
                        auto_refresh_mode: Some(AutoRefreshMode::parse(&row.get::<_, String>(30)?)
                            .unwrap_or_else(|| AutoRefreshMode::from_legacy(auto_refresh_enabled))),
                        request_timeout_ms: row.get(6)?,
                        near_price_threshold: row.get(7)?,
                        notifications_enabled: int_to_bool(row.get::<_, i64>(8)?),
                        notification_cooldown_ms: row.get(9)?,
                        notify_near_buy_enabled: int_to_bool(row.get::<_, i64>(10)?),
                        notify_near_sell_enabled: int_to_bool(row.get::<_, i64>(11)?),
                        max_batch_size: row.get(12)?,
                        enable_quote_fallback: int_to_bool(row.get::<_, i64>(13)?),
                        enable_chart_fallback: int_to_bool(row.get::<_, i64>(14)?),
                        enable_cache_fallback: int_to_bool(row.get::<_, i64>(15)?),
                        stale_after_ms: row.get(16)?,
                        launch_at_login_enabled: int_to_bool(row.get::<_, i64>(17)?),
                        floating_window_initial_position: normalize_floating_window_initial_position(&row.get::<_, String>(18)?),
                        ai_analysis_provider_id: normalize_ai_analysis_provider_id(&row.get::<_, String>(19)?),
                        codex_cli_path: row.get(20)?,
                        openai_compatible_base_url: row.get(21)?,
                        openai_compatible_model: row.get(22)?,
                        ai_analysis_prompt: row.get(23)?,
                        technical_ai_prompt: row.get(24)?,
                        ai_analysis_timeout_ms: normalize_ai_analysis_timeout_ms(row.get(25)?),
                        default_analysis_type: normalize_analysis_type(&row.get::<_, String>(26)?),
                        default_analysis_horizon: normalize_analysis_horizon(&row.get::<_, String>(27)?),
                        technical_ai_include_chart_image: int_to_bool(row.get::<_, i64>(28)?),
                        notify_task_completed_enabled: int_to_bool(row.get::<_, i64>(29)?),
                    })
                },
            )
            .optional()
            .map_err(|error| format!("failed to load app settings: {error}"))?
            .ok_or_else(|| "app settings row is missing".to_string())
    }

    fn load_floating_stock_window(
        &self,
        stock_card_id: &str,
    ) -> Result<Option<FloatingStockWindowPayload>, String> {
        self.connection
            .query_row(
                "SELECT stock_card_id, is_pinned, x, y, width, height, created_at, updated_at
                FROM floating_stock_windows
                WHERE stock_card_id = ?1",
                params![stock_card_id],
                |row| {
                    Ok(FloatingStockWindowPayload {
                        stock_card_id: row.get(0)?,
                        is_pinned: int_to_bool(row.get::<_, i64>(1)?),
                        x: row.get(2)?,
                        y: row.get(3)?,
                        width: row.get(4)?,
                        height: row.get(5)?,
                        created_at: row.get(6)?,
                        updated_at: row.get(7)?,
                    })
                },
            )
            .optional()
            .map_err(|error| format!("failed to load floating window: {error}"))
    }

    fn load_floating_stock_window_required(
        &self,
        stock_card_id: &str,
    ) -> Result<FloatingStockWindowPayload, String> {
        self.load_floating_stock_window(stock_card_id)?
            .ok_or_else(|| format!("floating window row is missing for {stock_card_id}"))
    }

    fn business_tables_have_data(&self) -> Result<bool, String> {
        let lane_count = self.table_count("stock_lanes")?;
        let card_count = self.table_count("stock_cards")?;
        let settings_count = self.table_count("app_settings")?;
        Ok(lane_count > 0 || card_count > 0 || settings_count > 0)
    }

    fn table_count(&self, table: &str) -> Result<i64, String> {
        self.connection
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .map_err(|error| format!("failed to count {table}: {error}"))
    }

    fn table_exists(&self, table: &str) -> Result<bool, String> {
        self.connection
            .query_row(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
                params![table],
                |_| Ok(()),
            )
            .optional()
            .map_err(|error| format!("failed to check table {table}: {error}"))
            .map(|value| value.is_some())
    }

    fn column_exists(&self, table: &str, column: &str) -> Result<bool, String> {
        let mut statement = self
            .connection
            .prepare(&format!("PRAGMA table_info({table})"))
            .map_err(|error| format!("failed to inspect {table}: {error}"))?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(1))
            .map_err(|error| format!("failed to read {table} columns: {error}"))?;

        for row in rows {
            if row.map_err(|error| format!("failed to read {table} column: {error}"))? == column {
                return Ok(true);
            }
        }

        Ok(false)
    }

    fn migration_applied(&self, version: &str) -> Result<bool, String> {
        self.connection
            .query_row(
                "SELECT 1 FROM schema_migrations WHERE version = ?1",
                params![version],
                |_| Ok(()),
            )
            .optional()
            .map_err(|error| format!("failed to check migration {version}: {error}"))
            .map(|value| value.is_some())
    }

    fn record_migration(&self, version: &str) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params![version, now_iso()],
            )
            .map_err(|error| format!("failed to record migration {version}: {error}"))?;
        Ok(())
    }
}

#[tauri::command]
pub fn export_backup(
    storage: tauri::State<'_, AppStorage>,
    path: String,
    ui_preferences: JsonValue,
) -> Result<BackupExportResult, String> {
    let manifest = storage.with_db(|db| db.export_backup_manifest(ui_preferences))?;
    let preview = backup_preview(&manifest);
    write_backup_manifest(Path::new(&path), &manifest)?;
    Ok(BackupExportResult { path, preview })
}

#[tauri::command]
pub fn inspect_backup(
    storage: tauri::State<'_, AppStorage>,
    path: String,
) -> Result<BackupInspection, String> {
    let (manifest, fingerprint) = read_backup_manifest(&path, None)?;
    storage.with_db(|db| {
        db.validate_backup(&manifest)?;
        Ok(BackupInspection {
            preview: backup_preview(&manifest),
            current_counts: db.portable_counts()?,
            fingerprint,
        })
    })
}

#[tauri::command]
pub fn import_backup(
    app: tauri::AppHandle,
    storage: tauri::State<'_, AppStorage>,
    path: String,
    current_ui_preferences: JsonValue,
    fingerprint: String,
) -> Result<BackupImportResult, String> {
    // Lock the shared runtime before taking the business DB lock, matching research claim order.
    let runtime_root = crate::research_runtime::root(&app)?;
    let _runtime_guard = crate::research_runtime::execution_guard(&runtime_root)?;
    let (manifest, _) = read_backup_manifest(&path, Some(&fingerprint))?;
    let backup_dir = storage.backup_dir.clone();
    let result = storage.with_db(|db| {
        db.validate_backup(&manifest)?;
        let recovery_manifest = db.export_backup_manifest(current_ui_preferences)?;
        let recovery_path = recovery_backup_path(&backup_dir);
        write_backup_manifest(&recovery_path, &recovery_manifest)?;
        db.import_backup(&manifest)?;
        crate::external_data::data_restored(&app);
        Ok(BackupImportResult {
            recovery_backup_path: recovery_path.to_string_lossy().into_owned(),
            preview: backup_preview(&manifest),
            ui_preferences: manifest.data.ui_preferences.clone(),
        })
    })?;
    let _ = crate::floating::sync_after_data_import(&app);
    let _ = app.emit("app-data-imported", &result);
    Ok(result)
}

#[tauri::command]
pub fn load_business_state(
    storage: tauri::State<'_, AppStorage>,
    legacy_state: Option<BusinessStatePayload>,
    initial_settings: Option<AppSettingsPayload>,
) -> Result<LoadBusinessStateResponse, String> {
    storage.with_db(|db| match initial_settings {
        Some(settings) => db.load_business_state_with_defaults(legacy_state, Some(settings)),
        None => db.load_business_state(legacy_state),
    })
}

#[tauri::command]
pub fn save_stock_lanes(
    storage: tauri::State<'_, AppStorage>,
    lanes: Vec<StockLanePayload>,
) -> Result<Vec<StockLanePayload>, String> {
    storage.with_db(|db| db.save_stock_lanes(lanes))
}

#[tauri::command]
pub fn save_stock_cards(
    storage: tauri::State<'_, AppStorage>,
    cards: Vec<StockCardPayload>,
) -> Result<Vec<StockCardPayload>, String> {
    storage.with_db(|db| db.save_stock_cards(cards))
}

#[tauri::command]
pub fn load_app_settings(
    storage: tauri::State<'_, AppStorage>,
) -> Result<AppSettingsPayload, String> {
    storage.with_db(|db| db.load_app_settings())
}

#[tauri::command]
pub fn save_app_settings(
    app: tauri::AppHandle,
    storage: tauri::State<'_, AppStorage>,
    settings: AppSettingsPayload,
) -> Result<AppSettingsPayload, String> {
    let saved = storage.with_db(|db| db.save_app_settings(settings))?;
    let _ = app.emit("app-settings-updated", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn load_quote_cache(
    storage: tauri::State<'_, AppStorage>,
) -> Result<Vec<QuoteCachePayload>, String> {
    storage.with_db(|db| db.load_quote_cache())
}

#[tauri::command]
pub fn save_quote_cache(
    storage: tauri::State<'_, AppStorage>,
    quotes: Vec<QuoteCachePayload>,
) -> Result<(), String> {
    storage.with_db(|db| db.save_quote_cache(quotes))
}

#[tauri::command]
pub fn load_alert_states(
    storage: tauri::State<'_, AppStorage>,
) -> Result<Vec<AlertStatePayload>, String> {
    storage.with_db(|db| db.load_alert_states())
}

#[tauri::command]
pub fn save_alert_states(
    storage: tauri::State<'_, AppStorage>,
    states: Vec<AlertStatePayload>,
) -> Result<(), String> {
    storage.with_db(|db| db.save_alert_states(states))
}

#[tauri::command]
pub fn append_alert_events(
    storage: tauri::State<'_, AppStorage>,
    events: Vec<AlertEventPayload>,
) -> Result<(), String> {
    storage.with_db(|db| db.append_alert_events(events))
}

#[tauri::command]
pub fn load_floating_stock_windows(
    storage: tauri::State<'_, AppStorage>,
) -> Result<Vec<FloatingStockWindowPayload>, String> {
    storage.with_db(|db| db.load_floating_stock_windows())
}

#[tauri::command]
pub fn save_floating_stock_window_geometry(
    storage: tauri::State<'_, AppStorage>,
    geometry: FloatingStockWindowGeometryPayload,
) -> Result<SharedFloatingWindowStatePayload, String> {
    storage.with_db(|db| db.save_floating_stock_window_geometry(geometry))
}

#[tauri::command]
pub fn load_storage_overview(
    storage: tauri::State<'_, AppStorage>,
) -> Result<StorageOverviewPayload, String> {
    let latest_recovery = latest_recovery_backup(&storage.backup_dir);
    storage.with_db(|db| {
        let counts = db.portable_counts()?;
        Ok(StorageOverviewPayload {
            lane_count: counts.lanes,
            card_count: counts.cards,
            alert_state_count: db.table_count("alert_states")?,
            alert_event_count: db.table_count("alert_events")?,
            floating_window_count: counts.floating_windows,
            database_bytes: db
                .connection
                .path()
                .and_then(|path| fs::metadata(path).ok())
                .map(|info| info.len()),
            quote_cache_count: db.table_count("quote_cache")?,
            counts,
            latest_recovery,
        })
    })
}

#[tauri::command]
pub fn load_latest_stock_analysis_report(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
) -> Result<Option<StockAnalysisReportPayload>, String> {
    storage.with_db(|db| db.load_latest_stock_analysis_report(&stock_card_id))
}

#[tauri::command]
pub fn load_stock_analysis_reports(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
) -> Result<Vec<StockAnalysisReportPayload>, String> {
    storage.with_db(|db| db.load_stock_analysis_reports(&stock_card_id))
}

#[tauri::command]
pub fn load_analyzed_stocks(
    storage: tauri::State<'_, AppStorage>,
) -> Result<Vec<AnalyzedStockPayload>, String> {
    storage.with_db(|db| db.load_analyzed_stocks())
}

#[tauri::command]
pub fn load_latest_technical_ai_report(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
    interval: String,
) -> Result<Option<TechnicalAiReportPayload>, String> {
    storage.with_db(|db| db.load_latest_technical_ai_report(&stock_card_id, &interval))
}

#[tauri::command]
pub fn load_technical_ai_reports(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
    interval: String,
) -> Result<Vec<TechnicalAiReportPayload>, String> {
    storage.with_db(|db| db.load_technical_ai_reports(&stock_card_id, &interval))
}

fn technical_ai_report_select_sql(where_clause: &str) -> String {
    format!(
        "SELECT id, stock_card_id, market, symbol, stock_name, interval,
            chart_provider_id, analysis_provider_id, model, rules_version,
            ai_contract_version, source_fingerprint, analysis_input_fingerprint,
            ai_input_fingerprint, quote_snapshot_json, input_snapshot_json,
            result_json, summary, status, error_message, analysis_started_at,
            analysis_completed_at, created_at, updated_at
        FROM technical_ai_reports {where_clause}"
    )
}

fn technical_ai_report_from_row(row: &Row<'_>) -> rusqlite::Result<TechnicalAiReportPayload> {
    Ok(TechnicalAiReportPayload {
        id: row.get(0)?,
        stock_card_id: row.get(1)?,
        market: row.get(2)?,
        symbol: row.get(3)?,
        stock_name: row.get(4)?,
        interval: row.get(5)?,
        chart_provider_id: row.get(6)?,
        analysis_provider_id: row.get(7)?,
        model: row.get(8)?,
        rules_version: row.get(9)?,
        ai_contract_version: row.get(10)?,
        source_fingerprint: row.get(11)?,
        analysis_input_fingerprint: row.get(12)?,
        ai_input_fingerprint: row.get(13)?,
        quote_snapshot_json: row.get(14)?,
        input_snapshot_json: row.get(15)?,
        result_json: row.get(16)?,
        summary: row.get(17)?,
        status: row.get(18)?,
        error_message: row.get(19)?,
        analysis_started_at: row.get(20)?,
        analysis_completed_at: row.get(21)?,
        created_at: row.get(22)?,
        updated_at: row.get(23)?,
    })
}

fn stock_analysis_report_select_sql(where_clause: &str) -> String {
    format!(
        "SELECT id, stock_card_id, market, symbol, stock_name, analysis_provider,
            analysis_type, analysis_horizon, analysis_depth, input_snapshot_json,
            news_snapshot_json, result_json, summary, risk_level, reference_buy_low,
            reference_buy_high, reference_sell_low, reference_sell_high, has_news_data,
            news_data_updated_at, quote_updated_at, analysis_started_at,
            analysis_completed_at, status, error_message, created_at, updated_at
        FROM stock_analysis_reports {where_clause}"
    )
}

fn stock_analysis_report_from_row(row: &Row<'_>) -> rusqlite::Result<StockAnalysisReportPayload> {
    Ok(StockAnalysisReportPayload {
        id: row.get(0)?,
        stock_card_id: row.get(1)?,
        market: row.get(2)?,
        symbol: row.get(3)?,
        stock_name: row.get(4)?,
        analysis_provider: row.get(5)?,
        analysis_type: row.get(6)?,
        analysis_horizon: row.get(7)?,
        analysis_depth: row.get(8)?,
        input_snapshot_json: row.get(9)?,
        news_snapshot_json: row.get(10)?,
        result_json: row.get(11)?,
        summary: row.get(12)?,
        risk_level: row.get(13)?,
        reference_buy_low: row.get(14)?,
        reference_buy_high: row.get(15)?,
        reference_sell_low: row.get(16)?,
        reference_sell_high: row.get(17)?,
        has_news_data: int_to_bool(row.get::<_, i64>(18)?),
        news_data_updated_at: row.get(19)?,
        quote_updated_at: row.get(20)?,
        analysis_started_at: row.get(21)?,
        analysis_completed_at: row.get(22)?,
        status: row.get(23)?,
        error_message: row.get(24)?,
        created_at: row.get(25)?,
        updated_at: row.get(26)?,
    })
}

fn card_name(card: &StockCardPayload) -> String {
    card.name
        .as_ref()
        .map(|name| name.trim())
        .filter(|name| !name.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| format!("{} {}", card.market, card.symbol))
}

fn bool_to_int(value: bool) -> i64 {
    if value {
        1
    } else {
        0
    }
}

fn int_to_bool(value: i64) -> bool {
    value != 0
}

fn default_notify_task_completed_enabled() -> bool {
    true
}

fn default_floating_window_initial_position() -> String {
    "topRight".to_string()
}

fn default_row_version() -> i64 {
    1
}

pub fn normalize_floating_window_initial_position(value: &str) -> String {
    match value {
        "topLeft" | "topRight" | "bottomLeft" | "bottomRight" => value.to_string(),
        _ => default_floating_window_initial_position(),
    }
}

fn default_ai_analysis_provider_id() -> String {
    "openai-compatible".to_string()
}

fn default_ai_analysis_timeout_ms() -> i64 {
    90000
}

fn default_analysis_type() -> String {
    "quick".to_string()
}

fn default_analysis_horizon() -> String {
    "short".to_string()
}

pub fn normalize_ai_analysis_provider_id(value: &str) -> String {
    match value {
        "codex-cli" | "claude-cli" | "openai-compatible" | "anthropic-compatible" => {
            "openai-compatible".to_string()
        }
        _ => default_ai_analysis_provider_id(),
    }
}

pub fn normalize_ai_analysis_timeout_ms(value: i64) -> i64 {
    value.clamp(10000, 300000)
}

pub fn normalize_analysis_type(value: &str) -> String {
    match value {
        "quick" | "deep" => value.to_string(),
        _ => default_analysis_type(),
    }
}

pub fn normalize_analysis_horizon(value: &str) -> String {
    match value {
        "short" | "medium" | "long" => value.to_string(),
        _ => default_analysis_horizon(),
    }
}

fn now_iso() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default();
    format_unix_millis(millis)
}

fn format_unix_millis(millis: u128) -> String {
    // SQLite only needs stable ordering here; frontend stores full ISO timestamps for user data.
    millis.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_DB_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn legacy_agent_database() -> StorageDb {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();
        db.save_quote_cache(vec![sample_quote(100.0)]).unwrap();
        db.connection.execute_batch(
            "DELETE FROM schema_migrations WHERE version='013_agent_cards_and_trades_only';
             DROP TABLE research_runs;
             CREATE TABLE research_settings(id TEXT PRIMARY KEY,enabled INTEGER NOT NULL);
             INSERT INTO research_settings VALUES('default',1);
             CREATE TABLE research_runs(id TEXT PRIMARY KEY,stock_card_id TEXT NOT NULL REFERENCES stock_cards(id) ON DELETE CASCADE,
               status TEXT NOT NULL,payload_json TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
             CREATE INDEX research_runs_card ON research_runs(stock_card_id,created_at);
             CREATE UNIQUE INDEX research_one_running ON research_runs(stock_card_id) WHERE status='running';
             INSERT INTO research_runs VALUES('old','card-a','running','{}','1','1');
             INSERT INTO stock_trades VALUES('buy','card-a','buy','10','20.125','201.25','1','entry','1','1');
             INSERT INTO stock_trades VALUES('sell','card-a','sell','2','25.125','50.25','2','exit','2','2');"
        ).unwrap();
        db
    }

    #[test]
    fn agent_upgrade_keeps_only_cards_lanes_and_exact_trades_once() {
        let mut db = legacy_agent_database();
        db.connection
            .execute_batch("PRAGMA foreign_keys=ON;")
            .unwrap();
        let before = db.export_backup_manifest(JsonValue::Null).unwrap();
        db.run_migrations().unwrap();
        let after = db.export_backup_manifest(JsonValue::Null).unwrap();
        for table in ["stock_lanes", "stock_cards", "stock_trades"] {
            assert_eq!(
                before.data.tables[table], after.data.tables[table],
                "{table}"
            );
        }
        assert!(db.load_quote_cache().unwrap().is_empty());
        assert_eq!(db.table_count("research_runs").unwrap(), 0);
        assert_eq!(db.table_count("research_tasks").unwrap(), 0);
        let tables: Vec<String> = db
            .connection
            .prepare(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
            )
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        for table in tables {
            if !matches!(
                table.as_str(),
                "stock_lanes"
                    | "stock_cards"
                    | "stock_trades"
                    | "schema_migrations"
                    | "app_settings"
                    | "weixin_config"
                    | "weixin_notification_settings"
            ) {
                assert_eq!(db.table_count(&table).unwrap(), 0, "{table}");
            }
        }
        let channel_enabled: bool = db
            .connection
            .query_row(
                "SELECT enabled OR results OR commands FROM weixin_config",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(!channel_enabled);
        let state = db.load_business_state(None).unwrap().state.unwrap();
        assert_eq!(state.cards.len(), 1);
        assert_eq!(state.settings.quote_provider_id, "sina");
        assert!(!state.settings.auto_refresh_enabled);
        assert!(db.migration_applied(LEGACY_LOCAL_STORAGE_VERSION).unwrap());
        db.connection.execute_batch(
            "INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,next_due,cadence_hours,language) VALUES('new','CN:SZ:002594','test','card-a','{}','goal',1,NULL,0,'zh-CN');
             INSERT INTO research_runs(id,task_id,question,created,status) VALUES('new-run','new','question',1,'completed');"
        ).unwrap();
        db.save_quote_cache(vec![sample_quote(101.0)]).unwrap();
        db.run_migrations().unwrap();
        assert_eq!(db.table_count("research_runs").unwrap(), 1);
        assert_eq!(db.load_quote_cache().unwrap().len(), 1);
    }

    #[test]
    fn agent_upgrade_preserves_an_empty_board_without_reimporting_legacy_data() {
        let mut db = legacy_agent_database();
        let mut empty = sample_state();
        empty.lanes.clear();
        empty.cards.clear();
        db.save_business_state(empty).unwrap();
        db.run_migrations().unwrap();
        let loaded = db.load_business_state(Some(sample_state())).unwrap();
        assert!(!loaded.legacy_imported);
        let state = loaded.state.unwrap();
        assert!(state.cards.is_empty());
        assert!(state.lanes.is_empty());
        assert_eq!(state.settings.quote_provider_id, "sina");
    }

    #[test]
    fn agent_upgrade_failure_rolls_back_discarded_data_and_schema() {
        let mut db = legacy_agent_database();
        db.connection
            .execute_batch(
                "CREATE TRIGGER reject_new_research_schema BEFORE INSERT ON schema_migrations
             WHEN NEW.version='013_agent_cards_and_trades_only'
             BEGIN SELECT RAISE(ABORT,'simulated migration failure'); END;",
            )
            .unwrap();
        assert!(db
            .run_migrations()
            .unwrap_err()
            .contains("simulated migration failure"));
        assert!(!db.migration_applied(AGENT_DATA_RESET_VERSION).unwrap());
        assert_eq!(db.table_count("stock_trades").unwrap(), 2);
        assert_eq!(db.table_count("research_settings").unwrap(), 1);
        assert_eq!(db.load_quote_cache().unwrap().len(), 1);
        assert_eq!(
            db.connection
                .query_row("SELECT stock_card_id FROM research_runs", [], |r| r
                    .get::<_, String>(0))
                .unwrap(),
            "card-a"
        );
        db.connection
            .execute_batch("DROP TRIGGER reject_new_research_schema;")
            .unwrap();
        db.run_migrations().unwrap();
    }

    #[test]
    fn creates_schema_and_records_initial_migration() {
        let db = test_db();

        assert!(db.migration_applied(INITIAL_SCHEMA_VERSION).unwrap());
        assert!(db.migration_applied(ALERT_SCHEMA_VERSION).unwrap());
        assert!(db
            .migration_applied(FLOATING_WINDOW_SCHEMA_VERSION)
            .unwrap());
        assert!(db
            .migration_applied(SHARED_FLOATING_WINDOW_SCHEMA_VERSION)
            .unwrap());
        assert!(db.migration_applied(AI_ANALYSIS_SCHEMA_VERSION).unwrap());
        assert!(db.migration_applied(TECHNICAL_AI_SCHEMA_VERSION).unwrap());
        assert!(db.migration_applied(TRADING_SCHEMA_VERSION).unwrap());
        assert_eq!(db.table_count("stock_lanes").unwrap(), 0);
        assert_eq!(db.table_count("alert_states").unwrap(), 0);
        assert_eq!(db.table_count("floating_stock_windows").unwrap(), 0);
        assert_eq!(db.table_count("floating_window_state").unwrap(), 0);
        assert_eq!(db.table_count("stock_analysis_reports").unwrap(), 0);
        assert_eq!(db.table_count("technical_ai_reports").unwrap(), 0);
        assert_eq!(db.table_count("stock_trades").unwrap(), 0);
    }

    #[test]
    fn business_state_save_preserves_existing_card_trades_and_prunes_deleted_cards() {
        let mut db = test_db();
        let state = sample_state();
        db.save_business_state(state.clone()).unwrap();
        db.connection
            .execute(
                "INSERT INTO stock_trades (
                id, stock_card_id, side, quantity, unit_price, amount,
                executed_at, note, created_at, updated_at
             ) VALUES ('trade-a', 'card-a', 'buy', '10', '20', '200',
                '2026-06-02T10:00:00.000Z', '', '1', '1')",
                [],
            )
            .unwrap();

        db.save_business_state(state.clone()).unwrap();
        assert_eq!(db.table_count("stock_trades").unwrap(), 1);

        let mut without_card = state;
        without_card.cards.clear();
        db.save_business_state(without_card).unwrap();
        assert_eq!(db.table_count("stock_trades").unwrap(), 0);
    }

    #[test]
    fn native_initial_settings_create_an_empty_persisted_board_without_seeding_demo_cards() {
        let mut db = test_db();
        let settings = sample_state().settings;
        let first = db
            .load_business_state_with_defaults(None, Some(settings.clone()))
            .unwrap();
        let state = first.state.unwrap();
        assert!(state.lanes.is_empty());
        assert!(state.cards.is_empty());
        assert!(!first.legacy_imported);
        assert_eq!(state.settings.quote_provider_id, settings.quote_provider_id);
        assert_eq!(db.table_count("app_settings").unwrap(), 1);
        let lane = sample_state().lanes[0].clone();
        db.save_stock_lanes(vec![lane.clone()]).unwrap();
        let mut another = settings;
        another.quote_provider_id = "sina".into();
        let reloaded = db
            .load_business_state_with_defaults(None, Some(another))
            .unwrap()
            .state
            .unwrap();
        assert_eq!(reloaded.lanes[0].id, lane.id);
        assert_eq!(reloaded.settings.quote_provider_id, "tencent");
        assert!(reloaded.cards.is_empty());
        assert!(crate::models::active_account(&db.connection)
            .unwrap()
            .is_none());
    }
    #[test]
    fn initial_defaults_never_prevent_legacy_import_or_overwrite_existing_settings() {
        let mut db = test_db();
        let legacy = sample_state();
        let mut defaults = legacy.settings.clone();
        defaults.quote_provider_id = "sina".into();
        let imported = db
            .load_business_state_with_defaults(Some(legacy.clone()), Some(defaults.clone()))
            .unwrap();
        assert!(imported.legacy_imported);
        let state = imported.state.unwrap();
        assert_eq!(state.cards[0].id, legacy.cards[0].id);
        assert_eq!(state.settings.quote_provider_id, "tencent");
        let again = db
            .load_business_state_with_defaults(
                Some(sample_state_with_lane("must-not-reseed")),
                Some(defaults),
            )
            .unwrap()
            .state
            .unwrap();
        assert_eq!(again.lanes[0].id, legacy.lanes[0].id);
        assert_eq!(again.settings.quote_provider_id, "tencent");
    }
    #[test]
    fn native_defaults_preserve_a_deliberately_empty_board_after_restart() {
        let mut db = test_db();
        let initial = sample_state().settings;
        db.load_business_state_with_defaults(None, Some(initial.clone()))
            .unwrap();
        let response = db
            .load_business_state_with_defaults(Some(sample_state()), Some(initial))
            .unwrap();
        assert!(!response.legacy_imported);
        let state = response.state.unwrap();
        assert!(state.lanes.is_empty() && state.cards.is_empty());
    }
    #[test]
    fn saves_and_loads_business_state() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();

        let loaded = db.load_business_state(None).unwrap().state.unwrap();

        assert_eq!(loaded.lanes[0].id, "lane-a");
        assert_eq!(loaded.cards[0].name.as_deref(), Some("比亚迪"));
        assert_eq!(loaded.settings.quote_provider_id, "tencent");
        assert_eq!(loaded.settings.chart_provider_id, "sina");
        assert!(loaded.settings.auto_refresh_enabled);
    }

    #[test]
    fn quote_cache_upsert_replaces_existing_quote() {
        let mut db = test_db();
        let mut quote = sample_quote(100.0);

        db.save_quote_cache(vec![quote.clone()]).unwrap();
        quote.price = Some(101.0);
        quote.cached_at = "2026-06-02T10:01:00.000Z".to_string();
        db.save_quote_cache(vec![quote]).unwrap();

        let quotes = db.load_quote_cache().unwrap();
        assert_eq!(quotes.len(), 1);
        assert_eq!(quotes[0].price, Some(101.0));
    }

    #[test]
    fn task_notification_setting_migrates_and_saves_independently() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();
        db.connection
            .execute(
                "ALTER TABLE app_settings DROP COLUMN notify_task_completed_enabled",
                [],
            )
            .unwrap();
        db.connection
            .execute(
                "DELETE FROM schema_migrations WHERE version=?",
                [TASK_NOTIFICATION_SCHEMA_VERSION],
            )
            .unwrap();
        db.run_migrations().unwrap();
        let mut settings = db.load_app_settings().unwrap();
        assert!(settings.notify_task_completed_enabled);
        let original_global = settings.notifications_enabled;
        settings.notify_task_completed_enabled = false;
        db.save_app_settings(settings).unwrap();
        let loaded = db.load_app_settings().unwrap();
        assert!(!loaded.notify_task_completed_enabled);
        assert_eq!(loaded.notifications_enabled, original_global);
        let mut legacy = serde_json::to_value(&loaded).unwrap();
        legacy
            .as_object_mut()
            .unwrap()
            .remove("notifyTaskCompletedEnabled");
        let restored: AppSettingsPayload = serde_json::from_value(legacy).unwrap();
        assert!(restored.notify_task_completed_enabled);
    }

    #[test]
    fn settings_notification_fields_round_trip() {
        let mut db = test_db();
        let mut state = sample_state();
        state.settings.notifications_enabled = true;
        state.settings.notification_cooldown_ms = 60000;
        state.settings.notify_near_sell_enabled = false;
        state.settings.notify_task_completed_enabled = false;
        state.settings.max_batch_size = 25;
        state.settings.floating_window_initial_position = "bottomLeft".to_string();
        state.settings.ai_analysis_provider_id = "codex-cli".to_string();
        state.settings.openai_compatible_base_url = "https://api.example.com/v1".to_string();
        state.settings.openai_compatible_model = "gpt-test".to_string();
        state.settings.ai_analysis_prompt = "custom analysis".to_string();
        state.settings.technical_ai_prompt = "custom technical".to_string();
        state.settings.technical_ai_include_chart_image = true;
        state.settings.ai_analysis_timeout_ms = 120000;
        state.settings.default_analysis_type = "deep".to_string();
        state.settings.default_analysis_horizon = "long".to_string();
        db.save_business_state(state).unwrap();

        let loaded = db.load_app_settings().unwrap();

        assert!(loaded.notifications_enabled);
        assert_eq!(loaded.notification_cooldown_ms, 60000);
        assert!(!loaded.notify_near_sell_enabled);
        assert!(!loaded.notify_task_completed_enabled);
        assert_eq!(loaded.max_batch_size, 25);
        assert!(!loaded.launch_at_login_enabled);
        assert_eq!(loaded.floating_window_initial_position, "bottomLeft");
        assert_eq!(loaded.ai_analysis_provider_id, "openai-compatible");
        assert_eq!(
            loaded.openai_compatible_base_url,
            "https://api.example.com/v1"
        );
        assert_eq!(loaded.openai_compatible_model, "gpt-test");
        assert_eq!(loaded.ai_analysis_prompt, "custom analysis");
        assert_eq!(loaded.technical_ai_prompt, "custom technical");
        assert!(loaded.technical_ai_include_chart_image);
        assert_eq!(loaded.ai_analysis_timeout_ms, 120000);
        assert_eq!(loaded.default_analysis_type, "deep");
        assert_eq!(loaded.default_analysis_horizon, "long");
    }

    #[test]
    fn alert_migration_runs_on_existing_initial_database() {
        // This partial fixture isolates historical schema upgrades from the Agent data reset.
        let path = test_db_path("existing-initial");
        {
            let connection = Connection::open(&path).unwrap();
            connection
                .execute_batch(
                    "
                    CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
                    INSERT INTO schema_migrations (version, applied_at) VALUES ('001_initial_storage', '2026-06-02T00:00:00.000Z');
                    INSERT INTO schema_migrations (version, applied_at) VALUES ('013_agent_cards_and_trades_only', '1');
                    CREATE TABLE app_settings (
                        id TEXT PRIMARY KEY,
                        active_provider_id TEXT NOT NULL,
                        fallback_provider_ids TEXT NOT NULL,
                        refresh_interval_ms INTEGER NOT NULL,
                        auto_refresh_enabled INTEGER NOT NULL,
                        request_timeout_ms INTEGER NOT NULL,
                        near_price_threshold REAL NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    INSERT INTO app_settings (
                        id, active_provider_id, fallback_provider_ids, refresh_interval_ms,
                        auto_refresh_enabled, request_timeout_ms, near_price_threshold, updated_at
                    ) VALUES ('default', 'tencent', '[\"sina\"]', 3000, 1, 5000, 0.01, '2026-06-02T00:00:00.000Z');
                    ",
                )
                .unwrap();
        }

        let db = StorageDb::open(&path).unwrap();

        assert!(db.migration_applied(ALERT_SCHEMA_VERSION).unwrap());
        assert!(db
            .migration_applied(FLOATING_WINDOW_SCHEMA_VERSION)
            .unwrap());
        assert!(db
            .migration_applied(SHARED_FLOATING_WINDOW_SCHEMA_VERSION)
            .unwrap());
        assert!(db
            .migration_applied(FLOATING_WINDOW_POSITION_SCHEMA_VERSION)
            .unwrap());
        assert!(db.migration_applied(AI_ANALYSIS_SCHEMA_VERSION).unwrap());
        assert!(db.migration_applied(TECHNICAL_AI_SCHEMA_VERSION).unwrap());
        assert!(db
            .column_exists("app_settings", "notifications_enabled")
            .unwrap());
        assert!(db
            .column_exists("app_settings", "launch_at_login_enabled")
            .unwrap());
        assert!(db
            .column_exists("app_settings", "floating_window_initial_position")
            .unwrap());
        assert!(db
            .column_exists("app_settings", "ai_analysis_provider_id")
            .unwrap());
        assert!(db
            .column_exists("app_settings", "chart_provider_id")
            .unwrap());
        assert!(db
            .column_exists("app_settings", "chart_fallback_provider_ids")
            .unwrap());
        assert!(db
            .column_exists("app_settings", "enable_chart_fallback")
            .unwrap());
        assert_eq!(db.table_count("alert_states").unwrap(), 0);
        assert_eq!(db.table_count("floating_stock_windows").unwrap(), 0);
        assert_eq!(db.table_count("floating_window_state").unwrap(), 0);
        assert_eq!(db.table_count("stock_analysis_reports").unwrap(), 0);
        assert_eq!(db.table_count("technical_ai_reports").unwrap(), 0);
        assert!(!db.load_settings().unwrap().notifications_enabled);
        assert_eq!(db.load_settings().unwrap().chart_provider_id, "sina");
    }

    #[test]
    fn floating_window_pin_geometry_and_unpin_round_trip() {
        let mut db = test_db();

        let pinned = db.pin_floating_stock_window("card-a".to_string()).unwrap();
        assert!(pinned.is_pinned);
        assert_eq!(pinned.width, 220.0);

        let moved = db
            .save_floating_stock_window_geometry(FloatingStockWindowGeometryPayload {
                stock_card_id: "shared".to_string(),
                x: 120.0,
                y: 140.0,
                width: 240.0,
                height: 118.0,
            })
            .unwrap();
        assert_eq!(moved.x, 120.0);
        assert_eq!(moved.width, 240.0);

        let unpinned = db
            .unpin_floating_stock_window("card-a".to_string())
            .unwrap();
        assert!(!unpinned.is_pinned);
        assert_eq!(db.load_pinned_floating_stock_windows().unwrap().len(), 0);
    }

    #[test]
    fn shared_floating_window_hide_preserves_pinned_cards() {
        let mut db = test_db();
        db.pin_floating_stock_window("card-a".to_string()).unwrap();
        db.save_shared_floating_window_state(SharedFloatingWindowStatePayload {
            is_visible: true,
            x: 120.0,
            y: 140.0,
            width: 260.0,
            height: 220.0,
            updated_at: "2026-06-02T00:00:00.000Z".to_string(),
        })
        .unwrap();

        db.set_shared_floating_window_visibility(false).unwrap();

        assert_eq!(db.load_pinned_floating_stock_windows().unwrap().len(), 1);
        assert!(
            !db.load_shared_floating_window_state()
                .unwrap()
                .unwrap()
                .is_visible
        );
    }

    #[test]
    fn shared_floating_window_migration_backfills_legacy_geometry_once() {
        // Historical geometry backfill is tested independently of the Agent data reset.
        let path = test_db_path("existing-floating");
        {
            let connection = Connection::open(&path).unwrap();
            connection
                .execute_batch(
                    "
                    CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
                    INSERT INTO schema_migrations (version, applied_at) VALUES ('001_initial_storage', '1');
                    INSERT INTO schema_migrations (version, applied_at) VALUES ('002_alert_notifications', '2');
                    INSERT INTO schema_migrations (version, applied_at) VALUES ('003_floating_windows_background', '3');
                    INSERT INTO schema_migrations (version, applied_at) VALUES ('013_agent_cards_and_trades_only', '4');
                    CREATE TABLE floating_stock_windows (
                        stock_card_id TEXT PRIMARY KEY,
                        is_pinned INTEGER NOT NULL,
                        x REAL NOT NULL,
                        y REAL NOT NULL,
                        width REAL NOT NULL,
                        height REAL NOT NULL,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    INSERT INTO floating_stock_windows (
                        stock_card_id, is_pinned, x, y, width, height, created_at, updated_at
                    ) VALUES ('card-a', 1, 321, 45, 220, 108, '1', '2');
                    ",
                )
                .unwrap();
        }

        let db = StorageDb::open(&path).unwrap();
        let state = db.load_shared_floating_window_state().unwrap().unwrap();

        assert!(db
            .migration_applied(SHARED_FLOATING_WINDOW_SCHEMA_VERSION)
            .unwrap());
        assert!(state.is_visible);
        assert_eq!(state.x, 321.0);
        assert_eq!(state.y, 45.0);
        assert_eq!(state.width, 260.0);
    }

    #[test]
    fn legacy_pinned_cards_do_not_create_floating_windows() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();

        assert_eq!(db.load_floating_stock_windows().unwrap().len(), 0);
        assert!(!db.load_cards().unwrap()[0].pinned);
    }

    #[test]
    fn alert_state_upsert_replaces_existing_state() {
        let mut db = test_db();
        let mut state = sample_alert_state();

        db.save_alert_states(vec![state.clone()]).unwrap();
        state.last_state = "not_near".to_string();
        state.updated_at = "2026-06-02T10:01:00.000Z".to_string();
        db.save_alert_states(vec![state]).unwrap();

        let states = db.load_alert_states().unwrap();
        assert_eq!(states.len(), 1);
        assert_eq!(states[0].last_state, "not_near");
    }

    #[test]
    fn alert_events_append_history() {
        let mut db = test_db();

        db.append_alert_events(vec![
            sample_alert_event("event-a"),
            sample_alert_event("event-b"),
        ])
        .unwrap();

        assert_eq!(db.table_count("alert_events").unwrap(), 2);
    }

    #[test]
    fn stock_analysis_success_history_appends_and_sorts_desc() {
        let mut db = test_db();
        db.append_stock_analysis_report(sample_analysis_report("analysis-old", "100", "success"))
            .unwrap();
        db.append_stock_analysis_report(sample_analysis_report("analysis-new", "200", "success"))
            .unwrap();

        let reports = db.load_stock_analysis_reports("card-a").unwrap();
        assert_eq!(reports.len(), 2);
        assert_eq!(reports[0].id, "analysis-new");
        assert_eq!(reports[1].id, "analysis-old");
        assert_eq!(
            db.load_latest_stock_analysis_report("card-a")
                .unwrap()
                .unwrap()
                .id,
            "analysis-new"
        );
    }

    #[test]
    fn stock_analysis_failed_report_does_not_enter_success_history() {
        let mut db = test_db();
        db.append_stock_analysis_report(sample_analysis_report("analysis-failed", "300", "failed"))
            .unwrap();

        assert_eq!(db.table_count("stock_analysis_reports").unwrap(), 1);
        assert!(db
            .load_latest_stock_analysis_report("card-a")
            .unwrap()
            .is_none());
        assert!(db.load_stock_analysis_reports("card-a").unwrap().is_empty());
    }

    #[test]
    fn technical_ai_history_is_isolated_by_interval_and_deletes_with_card() {
        let mut db = test_db();
        db.append_technical_ai_report(sample_technical_ai_report(
            "tech-old", "5m", "100", "success",
        ))
        .unwrap();
        db.append_technical_ai_report(sample_technical_ai_report(
            "tech-new", "5m", "200", "success",
        ))
        .unwrap();
        db.append_technical_ai_report(sample_technical_ai_report(
            "tech-day", "1d", "300", "success",
        ))
        .unwrap();
        db.append_technical_ai_report(sample_technical_ai_report(
            "tech-failed",
            "5m",
            "400",
            "failed",
        ))
        .unwrap();

        let reports = db.load_technical_ai_reports("card-a", "5m").unwrap();
        assert_eq!(reports.len(), 3);
        assert_eq!(reports[0].id, "tech-failed");
        assert_eq!(
            db.load_latest_technical_ai_report("card-a", "5m")
                .unwrap()
                .unwrap()
                .id,
            "tech-new"
        );
        assert_eq!(
            db.load_latest_technical_ai_report("card-a", "1d")
                .unwrap()
                .unwrap()
                .id,
            "tech-day"
        );

        db.delete_stock_entities(&["card-a".to_string()], None)
            .unwrap();
        assert_eq!(db.table_count("technical_ai_reports").unwrap(), 0);
    }

    #[test]
    fn analyzed_stocks_lists_success_cards_by_latest_analysis_desc() {
        let mut db = test_db();
        db.append_stock_analysis_report(sample_analysis_report("analysis-a-old", "100", "success"))
            .unwrap();
        db.append_stock_analysis_report(sample_analysis_report("analysis-a-new", "300", "success"))
            .unwrap();

        let mut stock_b = sample_analysis_report("analysis-b", "200", "success");
        stock_b.stock_card_id = "card-b".to_string();
        stock_b.symbol = "300750".to_string();
        stock_b.stock_name = "宁德时代".to_string();
        stock_b.has_news_data = true;
        db.append_stock_analysis_report(stock_b).unwrap();

        let mut failed = sample_analysis_report("analysis-c-failed", "400", "failed");
        failed.stock_card_id = "card-c".to_string();
        db.append_stock_analysis_report(failed).unwrap();

        let stocks = db.load_analyzed_stocks().unwrap();
        assert_eq!(stocks.len(), 2);
        assert_eq!(stocks[0].stock_card_id, "card-a");
        assert_eq!(stocks[0].latest_report_id, "analysis-a-new");
        assert_eq!(stocks[0].report_count, 2);
        assert_eq!(stocks[1].stock_card_id, "card-b");
        assert!(stocks[1].has_news_data);
    }

    #[test]
    fn ai_provider_status_round_trip() {
        let mut db = test_db();
        let saved = db
            .save_ai_provider_status(AiProviderStatusPayload {
                provider_id: "openai-compatible".to_string(),
                display_name: "OpenAI Compatible".to_string(),
                status: "available".to_string(),
                version: None,
                executable_path: None,
                last_checked_at: Some("100".to_string()),
                error_message: None,
            })
            .unwrap();

        assert_eq!(saved.status, "available");
        assert_eq!(
            db.load_ai_provider_status("openai-compatible")
                .unwrap()
                .unwrap()
                .display_name,
            "OpenAI Compatible"
        );
    }

    #[test]
    fn legacy_import_runs_only_when_business_tables_are_empty() {
        let mut db = test_db();

        let first = db.load_business_state(Some(sample_state())).unwrap();
        let second = db
            .load_business_state(Some(sample_state_with_lane("lane-b")))
            .unwrap();

        assert!(first.legacy_imported);
        assert!(!second.legacy_imported);
        assert_eq!(second.state.unwrap().lanes[0].id, "lane-a");
    }

    #[test]
    fn targeted_lane_save_uses_row_version_conflicts() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();
        let mut lane = db.load_lanes().unwrap().remove(0);
        lane.name = "新版分栏".into();
        let saved = db.save_stock_lanes(vec![lane.clone()]).unwrap();
        assert_eq!(saved[0].row_version, 2);
        assert!(db
            .save_stock_lanes(vec![lane])
            .unwrap_err()
            .contains("row_version_conflict"));
    }

    #[test]
    fn legacy_import_is_skipped_when_sqlite_has_business_data() {
        let mut db = test_db();
        db.save_business_state(sample_state_with_lane("sqlite-lane"))
            .unwrap();

        let response = db
            .load_business_state(Some(sample_state_with_lane("legacy-lane")))
            .unwrap();

        assert!(!response.legacy_imported);
        assert_eq!(response.state.unwrap().lanes[0].id, "sqlite-lane");
    }

    #[test]
    fn flexible_task_backup_preserves_scope_and_mode_without_replaying_wechat_results() {
        let mut source = test_db();
        source
            .save_business_state(sample_state_with_lane("task-lane"))
            .unwrap();
        let task = crate::research::schedules::save(
            &source.connection,
            crate::research::schedules::SaveSchedule {
                task: None,
                card: String::new(),
                goal: "按自由要求处理栏目".into(),
                language: "zh-CN".into(),
                schedule: crate::research::schedules::Schedule {
                    kind: "daily".into(),
                    time: "18:00".into(),
                    date: None,
                    weekdays: vec![],
                    time_zone: "Asia/Shanghai".into(),
                },
                enabled: false,
                target: Some(crate::research::task_targets::Target::Lane {
                    lane: "task-lane".into(),
                }),
                delivery: Some(crate::research::task_targets::Delivery {
                    success: true,
                    failure: false,
                    content: "full".into(),
                }),
                task_mode: Some("snapshot".into()),
            },
            1_790_000_000,
        )
        .unwrap();
        crate::research::queue(&source.connection, &task, "自由标题", false).unwrap();
        crate::research::task_targets::run_snapshots(&source.connection).unwrap();
        let manifest = source
            .export_backup_manifest(serde_json::json!({}))
            .unwrap();
        assert!(!manifest
            .data
            .tables
            .contains_key("weixin_notification_settings"));
        let mut target = test_db();
        target
            .save_business_state(sample_state_with_lane("before-restore"))
            .unwrap();
        target.import_backup(&manifest).unwrap();
        let (scope, mode): (String, String) = target
            .connection
            .query_row(
                "SELECT target_json,task_mode FROM research_tasks WHERE id=?",
                [&task],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert!(scope.contains("task-lane"));
        assert_eq!(mode, "snapshot");
        let suppressed:i64=target.connection.query_row("SELECT count(*) FROM weixin_outbox WHERE id LIKE 'result-%' AND status='suppressed'",[],|r|r.get(0)).unwrap();
        assert_eq!(suppressed, 1);
        let enabled: bool = target
            .connection
            .query_row("SELECT enabled FROM weixin_config", [], |r| r.get(0))
            .unwrap();
        assert!(!enabled);
        let mut invalid = manifest.clone();
        invalid.data.tables.get_mut("research_tasks").unwrap()[0]
            .insert("task_mode".into(), JsonValue::String("shell".into()));
        assert!(target.validate_backup(&invalid).is_err());
    }

    fn legacy_v6_task_backup() -> BackupManifestV1 {
        let mut source = test_db();
        source.save_business_state(sample_state()).unwrap();
        let card = source.load_cards().unwrap().remove(0);
        source.connection.execute("INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,language,schedule_json,schedule_enabled,next_due) VALUES('legacy-task',?1,?2,?3,'{}','Legacy research',1,'zh-CN',?4,1,1)",params![format!("CN:{}:{}",card.market,card.symbol),card.name,card.id,r#"{"kind":"daily","time":"18:00","date":null,"weekdays":[],"timeZone":"Asia/Shanghai"}"#]).unwrap();
        source.connection.execute("INSERT INTO research_runs(id,task_id,question,created,status,report) VALUES('legacy-completed','legacy-task','Saved research',1,'completed','saved report'),('legacy-running','legacy-task','Pending research',2,'running','')",[]).unwrap();
        let mut manifest = source
            .export_backup_manifest(serde_json::json!({}))
            .unwrap();
        manifest.format_version = 6;
        for (table, fields) in [
            ("app_settings", vec!["notify_task_completed_enabled"]),
            (
                "research_tasks",
                vec!["target_json", "delivery_json", "task_mode"],
            ),
            (
                "research_runs",
                vec![
                    "delivery_json",
                    "task_mode",
                    "delivery_decision",
                    "notify_on_finish",
                ],
            ),
        ] {
            for row in manifest.data.tables.get_mut(table).unwrap() {
                for field in &fields {
                    row.remove(*field);
                }
            }
        }
        manifest
    }

    #[test]
    fn legacy_v6_task_fields_receive_safe_defaults_and_restore_preserves_reports() {
        let manifest = legacy_v6_task_backup();
        let mut target = test_db();
        target.save_business_state(sample_state()).unwrap();
        target
            .connection
            .execute(
                "UPDATE weixin_config SET enabled=1,results=1,commands=1",
                [],
            )
            .unwrap();
        target.validate_backup(&manifest).unwrap();
        target.import_backup(&manifest).unwrap();
        let (mode,scope,delivery,enabled):(String,Option<String>,Option<String>,bool)=target.connection.query_row("SELECT task_mode,target_json,delivery_json,schedule_enabled FROM research_tasks",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).unwrap();
        assert_eq!(mode, "research");
        assert_eq!(scope, None);
        assert_eq!(delivery, None);
        assert!(!enabled);
        let (report,mode,decision,notify):(String,String,i64,i64)=target.connection.query_row("SELECT report,task_mode,delivery_decision,notify_on_finish FROM research_runs WHERE id='legacy-completed'",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).unwrap();
        assert_eq!(report, "saved report");
        assert_eq!(mode, "research");
        assert_eq!(decision, 1);
        assert_eq!(notify, 0);
        assert_eq!(
            target
                .connection
                .query_row(
                    "SELECT status FROM research_runs WHERE id='legacy-running'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "interrupted"
        );
        assert!(
            target
                .load_settings()
                .unwrap()
                .notify_task_completed_enabled
        );
        assert!(!target
            .connection
            .query_row("SELECT enabled FROM weixin_config", [], |r| r
                .get::<_, bool>(0))
            .unwrap());
    }

    #[test]
    fn legacy_defaults_do_not_hide_invalid_values_required_fields_or_current_format_damage() {
        let target = test_db();
        let manifest = legacy_v6_task_backup();
        let mut null_mode = manifest.clone();
        null_mode.data.tables.get_mut("research_tasks").unwrap()[0]
            .insert("task_mode".into(), JsonValue::Null);
        assert!(target
            .validate_backup(&null_mode)
            .unwrap_err()
            .contains("empty required"));
        let mut missing_goal = manifest.clone();
        missing_goal.data.tables.get_mut("research_tasks").unwrap()[0].remove("goal");
        assert!(target.validate_backup(&missing_goal).is_err());
        let mut unknown = manifest.clone();
        unknown.data.tables.get_mut("research_tasks").unwrap()[0].insert(
            "unknown_field".into(),
            JsonValue::String("not supported".into()),
        );
        assert!(target.validate_backup(&unknown).is_err());
        let mut current = manifest.clone();
        current.format_version = BACKUP_FORMAT_VERSION;
        assert!(target.validate_backup(&current).is_err());
    }

    #[test]
    #[ignore = "requires STOCKWATCH_BACKUP_TEST_PATH; restores only into an in-memory database"]
    fn external_backup_import_in_memory() {
        let path = std::env::var("STOCKWATCH_BACKUP_TEST_PATH")
            .expect("set a backup path for read-only verification");
        let original = fs::read(&path).unwrap();
        let (manifest, _) = read_backup_manifest(&path, None).unwrap();
        let mut target = StorageDb {
            connection: Connection::open_in_memory().unwrap(),
        };
        target.run_migrations().unwrap();
        target.save_business_state(sample_state()).unwrap();
        target.validate_backup(&manifest).unwrap();
        target.import_backup(&manifest).unwrap();
        for table in [
            "stock_cards",
            "stock_lanes",
            "stock_trades",
            "research_tasks",
            "research_runs",
        ] {
            assert_eq!(
                target.table_count(table).unwrap(),
                backup_rows(&manifest, table).unwrap().len() as i64,
                "{table}"
            );
        }
        assert_eq!(
            fs::read(&path).unwrap(),
            original,
            "source backup must stay unchanged"
        );
    }

    #[test]
    fn backup_round_trip_preserves_user_data_and_excludes_device_state() {
        let mut source = test_db();
        source
            .save_business_state(sample_state_with_lane("source-lane"))
            .unwrap();
        source
            .connection
            .execute("UPDATE stock_cards SET planned_buy_quantity='123.50'", [])
            .unwrap();
        source
            .save_alert_states(vec![sample_alert_state()])
            .unwrap();
        source
            .append_alert_events(vec![sample_alert_event("source-event")])
            .unwrap();
        source.save_quote_cache(vec![sample_quote(123.45)]).unwrap();
        crate::research::archive::preserve(&source.connection, &source.load_cards().unwrap()[0].id)
            .unwrap();
        let (selection_input, mut selection_request) = crate::selection::engine::tests::fixture();
        let condition_draft = crate::selection::drafts::tests::sample_draft();
        selection_request.draft = Some(condition_draft.clone());
        source.connection.execute("INSERT INTO selection_condition_drafts(id,request_key,created_at_ms,request_text,model,status,payload,attempted) VALUES(?1,'draft-backup-key',?2,?3,?4,'completed',?5,1)",params![condition_draft.draft_id,condition_draft.created_at_ms,condition_draft.request_text,condition_draft.model,serde_json::to_string(&condition_draft).unwrap()]).unwrap();
        source.connection.execute("INSERT INTO selection_condition_drafts(id,request_key,created_at_ms,request_text,model,status,attempted) VALUES('draft-in-flight','draft-live-key',1000,'股价30元','fixture-model','running',1)",[]).unwrap();
        let selection_run = crate::selection::repository::save(
            &mut source.connection,
            "backup-selection",
            selection_input,
            selection_request,
        )
        .unwrap();
        let lead_bundle = crate::selection::company_leads::save(
            &mut source.connection,
            &selection_run.id,
            "CN:SH:600000",
            crate::selection::company_leads::tests::sample_snapshot(),
        )
        .unwrap();
        let research_task = crate::selection::handoff::create(
            &mut source.connection,
            crate::selection::handoff::Request {
                run_id: selection_run.id.clone(),
                instrument_id: "CN:SH:600000".into(),
                goal: "备份研究上下文".into(),
                language: "zh-CN".into(),
                capabilities: vec![],
            },
        )
        .unwrap();
        let queued_task = crate::selection::handoff::create(
            &mut source.connection,
            crate::selection::handoff::Request {
                run_id: selection_run.id.clone(),
                instrument_id: "CN:SH:600000".into(),
                goal: "另一个研究任务".into(),
                language: "zh-CN".into(),
                capabilities: vec![],
            },
        )
        .unwrap();
        for status in ["queued", "running", "completed"] {
            let task = if status == "queued" {
                &queued_task.task
            } else {
                &research_task.task
            };
            source.connection.execute("INSERT INTO research_runs(id,task_id,question,created,status,report) VALUES(?1,?2,'test',1,?3,'saved report')",params![format!("backup-{status}"),task,status]).unwrap();
        }
        source.connection.execute("INSERT INTO research_tool_events(run_id,call_id,tool,status,created) VALUES('backup-running','call-1','web_search','running',1)",[]).unwrap();
        source.connection.execute("UPDATE research_tasks SET schedule_json=?1,schedule_enabled=1,next_due=1 WHERE id=?2",params![r#"{"kind":"daily","time":"09:00","date":null,"weekdays":[],"timeZone":"Asia/Shanghai"}"#,&research_task.task]).unwrap();
        crate::selection::preferences::save(
            &source.connection,
            crate::selection::preferences::Defaults {
                provider_id: "sina".into(),
                request: selection_run.request.clone(),
            },
        )
        .unwrap();
        source.connection.execute(
            "UPDATE app_settings SET launch_at_login_enabled = 0, codex_cli_path = 'source-local-path' WHERE id = ?1",
            params![SETTINGS_ID],
        ).unwrap();
        let manifest = source
            .export_backup_manifest(serde_json::json!({
                "theme": "light",
                "language": "en-US",
                "lastWindowState": { "x": 88 }
            }))
            .unwrap();

        let mut corrupt_selection = manifest.clone();
        let row = &mut corrupt_selection
            .data
            .tables
            .get_mut("selection_runs")
            .unwrap()[0];
        let mut payload: JsonValue =
            serde_json::from_str(row["payload"].as_str().unwrap()).unwrap();
        payload["result"]["coverage"]["matching"] = JsonValue::from(99);
        row.insert("payload".into(), JsonValue::String(payload.to_string()));
        assert!(source
            .validate_backup(&corrupt_selection)
            .unwrap_err()
            .contains("integrity"));

        assert!(!manifest.data.tables.contains_key("quote_cache"));
        assert!(manifest.data.tables["app_settings"][0]
            .get("codex_cli_path")
            .is_none());
        assert!(manifest.data.tables["app_settings"][0]
            .get("launch_at_login_enabled")
            .is_none());
        assert!(manifest
            .data
            .ui_preferences
            .get("lastWindowState")
            .is_none());

        let mut target = test_db();
        target
            .save_business_state(sample_state_with_lane("target-lane"))
            .unwrap();
        target.connection.execute(
            "UPDATE app_settings SET launch_at_login_enabled = 1, codex_cli_path = 'target-local-path' WHERE id = ?1",
            params![SETTINGS_ID],
        ).unwrap();
        target.import_backup(&manifest).unwrap();
        let restored_selection =
            crate::selection::repository::get(&target.connection, &selection_run.id).unwrap();
        assert_eq!(restored_selection.fingerprint, selection_run.fingerprint);
        assert_eq!(
            crate::selection::drafts::get(&target.connection, "draft-backup")
                .unwrap()
                .draft
                .unwrap()
                .version,
            crate::selection::drafts::VERSION
        );
        assert_eq!(
            crate::selection::drafts::get(&target.connection, "draft-in-flight")
                .unwrap()
                .status,
            "interrupted"
        );
        let mut version_four = manifest.clone();
        version_four.format_version = 4;
        version_four
            .data
            .tables
            .retain(|t, _| backup_table_version(t) <= 4);
        for row in version_four.data.tables.get_mut("research_runs").unwrap() {
            row.remove("selection_review");
        }
        target.import_backup(&version_four).unwrap();
        let mut version_three = manifest.clone();
        version_three.format_version = 3;
        version_three
            .data
            .tables
            .retain(|t, _| backup_table_version(t) <= 3);
        version_three
            .data
            .tables
            .remove("selection_condition_drafts");
        target.import_backup(&version_three).unwrap();
        assert_eq!(target.table_count("selection_condition_drafts").unwrap(), 0);
        assert!(
            crate::selection::repository::get(&target.connection, &selection_run.id)
                .unwrap()
                .request
                .draft
                .is_some()
        );
        assert_eq!(
            crate::selection::company_leads::latest(
                &target.connection,
                &selection_run.id,
                "CN:SH:600000"
            )
            .unwrap()
            .unwrap()
            .id,
            lead_bundle.id
        );
        assert!(
            !crate::selection::preferences::load(&target.connection)
                .unwrap()
                .unwrap()
                .request
                .confirmed
        );
        assert_eq!(backup_preview(&manifest).counts.selection_runs, 1);
        assert_eq!(backup_preview(&manifest).counts.research_runs, 3);
        assert_eq!(target.table_count("removed_card_archives").unwrap(), 1);
        let restored_task = crate::research::list_tasks(&target.connection).unwrap();
        assert_eq!(restored_task[0]["publicOnly"], true);
        assert_eq!(restored_task[0]["selectionReferenceAvailable"], true);
        assert_eq!(restored_task[0]["scheduleEnabled"], false);
        assert_eq!(
            target
                .connection
                .query_row(
                    "SELECT count(*) FROM research_runs WHERE status='interrupted'",
                    [],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
            2
        );
        assert_eq!(
            target
                .connection
                .query_row(
                    "SELECT report FROM research_runs WHERE id='backup-completed'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "saved report"
        );
        let mut missing_task = manifest.clone();
        missing_task.data.tables.get_mut("research_runs").unwrap()[0]
            .insert("task_id".into(), JsonValue::String("missing-task".into()));
        assert!(target
            .validate_backup(&missing_task)
            .unwrap_err()
            .contains("reference"));
        let mut invalid_scope = manifest.clone();
        invalid_scope.data.tables.get_mut("research_tasks").unwrap()[0].insert(
            "scope".into(),
            JsonValue::String(r#"{"plans":true}"#.into()),
        );
        assert!(target
            .validate_backup(&invalid_scope)
            .unwrap_err()
            .contains("scope"));
        let mut version_two = manifest.clone();
        version_two.format_version = 2;
        version_two
            .data
            .tables
            .retain(|t, _| backup_table_version(t) <= 2);
        version_two
            .data
            .tables
            .retain(|table, _| !crate::research::backup::TABLES.contains(&table.as_str()));
        version_two.data.tables.remove("selection_condition_drafts");
        target.import_backup(&version_two).unwrap();
        assert_eq!(target.table_count("research_tasks").unwrap(), 0);
        assert!(crate::selection::repository::get(&target.connection, &selection_run.id).is_ok());
        version_two.data.tables.remove("selection_configs");
        version_two.data.tables.remove("selection_company_leads");
        target.import_backup(&version_two).unwrap();
        assert_eq!(target.table_count("selection_company_leads").unwrap(), 0);
        assert_eq!(target.table_count("selection_runs").unwrap(), 1);

        let state = target.load_business_state(None).unwrap().state.unwrap();
        assert_eq!(state.lanes[0].id, "source-lane");
        assert_eq!(
            state.cards[0].planned_buy_quantity.as_deref(),
            Some("123.50")
        );
        // Backups produced before quantities were introduced still import as price-only plans.
        let mut legacy = manifest.clone();
        for row in legacy.data.tables.get_mut("stock_cards").unwrap() {
            row.remove("planned_buy_quantity");
            row.remove("planned_sell_quantity");
        }
        target.import_backup(&legacy).unwrap();
        let mut version_one = legacy.clone();
        version_one.format_version = 1;
        version_one.data.tables.retain(|table, _| {
            !table.starts_with("selection_")
                && !crate::research::backup::TABLES.contains(&table.as_str())
        });
        target.import_backup(&version_one).unwrap();
        assert!(crate::selection::repository::history(&target.connection)
            .unwrap()
            .is_empty());
        assert!(crate::selection::preferences::load(&target.connection)
            .unwrap()
            .is_none());
        assert_eq!(target.table_count("selection_company_leads").unwrap(), 0);
        assert!(target.load_cards().unwrap()[0]
            .planned_buy_quantity
            .is_none());
        assert_eq!(target.load_alert_states().unwrap().len(), 1);
        assert_eq!(target.table_count("alert_events").unwrap(), 1);
        assert_eq!(target.load_quote_cache().unwrap().len(), 0);
        let settings = target.load_settings().unwrap();
        assert!(settings.launch_at_login_enabled);
        assert_eq!(settings.codex_cli_path, "target-local-path");
    }

    #[test]
    fn backup_validation_rejects_newer_versions_duplicate_ids_and_missing_references() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();
        let manifest = db.export_backup_manifest(serde_json::json!({})).unwrap();

        let mut future = manifest.clone();
        future.format_version = BACKUP_FORMAT_VERSION + 1;
        assert!(db.validate_backup(&future).unwrap_err().contains("newer"));

        let mut duplicate = manifest.clone();
        let duplicate_card = duplicate.data.tables["stock_cards"][0].clone();
        duplicate
            .data
            .tables
            .get_mut("stock_cards")
            .unwrap()
            .push(duplicate_card);
        assert!(db
            .validate_backup(&duplicate)
            .unwrap_err()
            .contains("duplicate"));

        let mut invalid_reference = manifest;
        invalid_reference
            .data
            .tables
            .get_mut("stock_cards")
            .unwrap()[0]
            .insert(
                "lane_id".to_string(),
                JsonValue::String("missing-lane".to_string()),
            );
        assert!(db
            .validate_backup(&invalid_reference)
            .unwrap_err()
            .contains("missing record"));

        let mut invalid_number = db.export_backup_manifest(serde_json::json!({})).unwrap();
        invalid_number.data.tables.get_mut("stock_cards").unwrap()[0]
            .insert("planned_buy_price".to_string(), JsonValue::from(-1.0));
        assert!(db
            .validate_backup(&invalid_number)
            .unwrap_err()
            .contains("planned_buy_price"));
    }

    #[test]
    fn backup_import_rolls_back_when_a_write_fails() {
        let mut source = test_db();
        source
            .save_business_state(sample_state_with_lane("source-lane"))
            .unwrap();
        let manifest = source
            .export_backup_manifest(serde_json::json!({}))
            .unwrap();

        let mut target = test_db();
        target
            .save_business_state(sample_state_with_lane("before-lane"))
            .unwrap();
        target
            .connection
            .execute_batch(
                "CREATE TRIGGER reject_backup_card BEFORE INSERT ON stock_cards
             WHEN NEW.id = 'card-a'
             BEGIN SELECT RAISE(ABORT, 'forced backup import failure'); END;",
            )
            .unwrap();

        assert!(target
            .import_backup(&manifest)
            .unwrap_err()
            .contains("forced backup import failure"));
        let state = target.load_business_state(None).unwrap().state.unwrap();
        assert_eq!(state.lanes[0].id, "before-lane");
    }

    #[test]
    fn refresh_mode_persists_and_legacy_backups_restore_the_previous_switch() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();
        let mut settings = db.load_settings().unwrap();
        assert_eq!(settings.auto_refresh_mode, Some(AutoRefreshMode::On));
        settings.auto_refresh_mode = Some(AutoRefreshMode::Smart);
        settings.auto_refresh_enabled = false;
        assert_eq!(
            db.save_app_settings(settings).unwrap().auto_refresh_mode,
            Some(AutoRefreshMode::Smart)
        );
        let backup = db.export_backup_manifest(serde_json::json!({})).unwrap();
        let mut legacy = backup.clone();
        legacy.format_version = 7;
        let row = &mut legacy.data.tables.get_mut("app_settings").unwrap()[0];
        row.remove("auto_refresh_mode");
        row.insert("auto_refresh_enabled".into(), JsonValue::from(1));
        db.import_backup(&legacy).unwrap();
        assert_eq!(
            db.load_settings().unwrap().auto_refresh_mode,
            Some(AutoRefreshMode::On)
        );
        db.import_backup(&backup).unwrap();
        assert_eq!(
            db.load_settings().unwrap().auto_refresh_mode,
            Some(AutoRefreshMode::Smart)
        );
        assert_eq!(
            db.toggle_auto_refresh_enabled().unwrap().auto_refresh_mode,
            Some(AutoRefreshMode::Off)
        );
    }

    #[test]
    fn backup_files_are_written_and_read_as_versioned_json() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();
        let manifest = db
            .export_backup_manifest(serde_json::json!({"theme": "dark"}))
            .unwrap();
        let dir = test_db_path("backup-files").with_extension("d");
        let path = dir.join("stock-watch-copilot-recovery-90.json");
        let newer = dir.join("stock-watch-copilot-recovery-100.json");

        write_backup_manifest(&path, &manifest).unwrap();
        write_backup_manifest(&newer, &manifest).unwrap();
        fs::write(dir.join("stock-watch-copilot-recovery-1000.json.tmp"), "").unwrap();
        let latest = latest_recovery_backup(&dir).unwrap();
        assert_eq!(latest.created_at, 100);
        assert_eq!(Path::new(&latest.path), newer.as_path());
        let path_str = path.to_str().unwrap();
        let (loaded, fingerprint) = read_backup_manifest(path_str, None).unwrap();
        assert!(read_backup_manifest(path_str, Some(&fingerprint)).is_ok());
        fs::write(&path, "changed after inspection").unwrap();
        assert!(matches!(read_backup_manifest(path_str, Some(&fingerprint)),
            Err(message) if message == "backup file changed after inspection"));
        assert_eq!(loaded.format, BACKUP_FORMAT);
        assert_eq!(loaded.format_version, BACKUP_FORMAT_VERSION);
        assert_eq!(loaded.data.tables["stock_lanes"].len(), 1);
        let live_counts = db.portable_counts().unwrap();
        let preview_counts = backup_preview(&loaded).counts;
        assert_eq!(
            serde_json::to_value(live_counts).unwrap(),
            serde_json::to_value(preview_counts).unwrap()
        );
        let _ = fs::remove_dir_all(dir);
    }

    fn test_db() -> StorageDb {
        StorageDb::open(&test_db_path("storage")).unwrap()
    }

    fn test_db_path(label: &str) -> std::path::PathBuf {
        let millis = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let counter = TEST_DB_COUNTER.fetch_add(1, Ordering::SeqCst);
        std::env::temp_dir().join(format!(
            "stock-watch-{label}-test-{}-{counter}-{millis}.sqlite3",
            std::process::id()
        ))
    }

    fn sample_state() -> BusinessStatePayload {
        sample_state_with_lane("lane-a")
    }

    fn sample_state_with_lane(lane_id: &str) -> BusinessStatePayload {
        BusinessStatePayload {
            schema_version: Some(2),
            lanes: vec![StockLanePayload {
                id: lane_id.to_string(),
                name: "自选".to_string(),
                sort_order: 0,
                created_at: "2026-06-02T00:00:00.000Z".to_string(),
                updated_at: "2026-06-02T00:00:00.000Z".to_string(),
                row_version: 1,
            }],
            cards: vec![StockCardPayload {
                id: "card-a".to_string(),
                lane_id: lane_id.to_string(),
                market: "SZ".to_string(),
                symbol: "002594".to_string(),
                name: Some("比亚迪".to_string()),
                instrument_id: Some("CN:SZ:002594".to_string()),
                planned_buy_price: Some(180.0),
                planned_sell_price: None,
                planned_buy_quantity: None,
                planned_sell_quantity: None,
                pinned: true,
                sort_order: 0,
                created_at: "2026-06-02T00:00:00.000Z".to_string(),
                updated_at: "2026-06-02T00:00:00.000Z".to_string(),
                row_version: 1,
            }],
            settings: AppSettingsPayload {
                quote_provider_id: "tencent".to_string(),
                quote_fallback_provider_ids: vec!["sina".to_string(), "mock".to_string()],
                chart_provider_id: "sina".to_string(),
                chart_fallback_provider_ids: Vec::new(),
                refresh_interval_ms: 3000,
                auto_refresh_enabled: true,
                auto_refresh_mode: None,
                request_timeout_ms: 5000,
                near_price_threshold: 0.01,
                notifications_enabled: false,
                notification_cooldown_ms: 1800000,
                notify_near_buy_enabled: true,
                notify_near_sell_enabled: true,
                notify_task_completed_enabled: true,
                max_batch_size: 50,
                enable_quote_fallback: true,
                enable_chart_fallback: true,
                enable_cache_fallback: true,
                stale_after_ms: 15000,
                launch_at_login_enabled: false,
                floating_window_initial_position: "topRight".to_string(),
                ai_analysis_provider_id: "openai-compatible".to_string(),
                codex_cli_path: String::new(),
                openai_compatible_base_url: String::new(),
                openai_compatible_model: String::new(),
                ai_analysis_prompt: String::new(),
                technical_ai_prompt: String::new(),
                technical_ai_include_chart_image: false,
                ai_analysis_timeout_ms: 90000,
                default_analysis_type: "quick".to_string(),
                default_analysis_horizon: "short".to_string(),
            },
        }
    }

    fn sample_quote(price: f64) -> QuoteCachePayload {
        QuoteCachePayload {
            market: "SZ".to_string(),
            symbol: "002594".to_string(),
            provider_id: "tencent".to_string(),
            name: "比亚迪".to_string(),
            price: Some(price),
            change_amount: Some(1.0),
            change_percent: Some(0.01),
            open: Some(99.0),
            high: Some(102.0),
            low: Some(98.0),
            previous_close: Some(99.0),
            turnover_amount: Some(1000.0),
            volume: Some(100.0),
            quote_updated_at: "2026-06-02T10:00:00.000Z".to_string(),
            cached_at: "2026-06-02T10:00:00.000Z".to_string(),
            stale: false,
            error: None,
        }
    }

    fn sample_alert_state() -> AlertStatePayload {
        AlertStatePayload {
            stock_card_id: "card-a".to_string(),
            alert_kind: "near_buy".to_string(),
            target_price: 100.0,
            last_state: "near".to_string(),
            last_notified_at: Some("2026-06-02T10:00:00.000Z".to_string()),
            last_entered_at: Some("2026-06-02T10:00:00.000Z".to_string()),
            updated_at: "2026-06-02T10:00:00.000Z".to_string(),
        }
    }

    fn sample_alert_event(id: &str) -> AlertEventPayload {
        AlertEventPayload {
            id: id.to_string(),
            stock_card_id: "card-a".to_string(),
            market: "SZ".to_string(),
            symbol: "002594".to_string(),
            alert_kind: "near_buy".to_string(),
            target_price: 100.0,
            current_price: 99.5,
            message: "比亚迪接近计划买入价".to_string(),
            notified_at: "2026-06-02T10:00:00.000Z".to_string(),
            created_at: "2026-06-02T10:00:00.000Z".to_string(),
        }
    }

    fn sample_analysis_report(
        id: &str,
        completed_at: &str,
        status: &str,
    ) -> StockAnalysisReportPayload {
        StockAnalysisReportPayload {
            id: id.to_string(),
            stock_card_id: "card-a".to_string(),
            market: "SZ".to_string(),
            symbol: "002594".to_string(),
            stock_name: "比亚迪".to_string(),
            analysis_provider: "openai-compatible".to_string(),
            analysis_type: "quick".to_string(),
            analysis_horizon: "short".to_string(),
            analysis_depth: "quick".to_string(),
            input_snapshot_json: "{}".to_string(),
            news_snapshot_json: "{\"hasNewsData\":false,\"newsDataUpdatedAt\":null,\"unavailableReason\":\"test\",\"items\":[]}".to_string(),
            result_json: "{}".to_string(),
            summary: if status == "success" { "summary".to_string() } else { String::new() },
            risk_level: "unknown".to_string(),
            reference_buy_low: Some(100.0),
            reference_buy_high: Some(110.0),
            reference_sell_low: Some(130.0),
            reference_sell_high: Some(140.0),
            has_news_data: false,
            news_data_updated_at: None,
            quote_updated_at: Some("90".to_string()),
            analysis_started_at: "80".to_string(),
            analysis_completed_at: Some(completed_at.to_string()),
            status: status.to_string(),
            error_message: if status == "failed" { Some("failed".to_string()) } else { None },
            created_at: completed_at.to_string(),
            updated_at: completed_at.to_string(),
        }
    }

    fn sample_technical_ai_report(
        id: &str,
        interval: &str,
        completed_at: &str,
        status: &str,
    ) -> TechnicalAiReportPayload {
        TechnicalAiReportPayload {
            id: id.to_string(),
            stock_card_id: "card-a".to_string(),
            market: "SZ".to_string(),
            symbol: "002594".to_string(),
            stock_name: "比亚迪".to_string(),
            interval: interval.to_string(),
            chart_provider_id: "sina".to_string(),
            analysis_provider_id: "openai-compatible".to_string(),
            model: "test-model".to_string(),
            rules_version: "technical-rules-v1".to_string(),
            ai_contract_version: "technical-ai-contract-v1".to_string(),
            source_fingerprint: "source".to_string(),
            analysis_input_fingerprint: "analysis".to_string(),
            ai_input_fingerprint: "ai".to_string(),
            quote_snapshot_json: "{}".to_string(),
            input_snapshot_json: "{}".to_string(),
            result_json: "{}".to_string(),
            summary: "summary".to_string(),
            status: status.to_string(),
            error_message: if status == "failed" {
                Some("failed".to_string())
            } else {
                None
            },
            analysis_started_at: "80".to_string(),
            analysis_completed_at: Some(completed_at.to_string()),
            created_at: completed_at.to_string(),
            updated_at: completed_at.to_string(),
        }
    }
}
