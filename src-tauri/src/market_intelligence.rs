use std::{
    cmp::Ordering,
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering as AtomicOrdering},
        Arc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use reqwest::Client;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

use crate::storage::{AppStorage, StockCardPayload, StorageDb};

const SCHEMA_VERSION: &str = "012_market_intelligence";
const PROVIDER_ID: &str = "sina";
const NODES_URL: &str =
    "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodes";
const COUNT_URL: &str = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeStockCount";
const PAGE_URL: &str = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData";
const PAGE_SIZE: usize = 100;
const PAGE_CACHE_TTL_MS: u64 = 60_000;
const NODE_CACHE_TTL_MS: u64 = 86_400_000;
pub(crate) const FRESH_MAX_AGE_MS: u64 = 60_000;
pub(crate) const AGING_MAX_AGE_MS: u64 = 300_000;
const EVENT_SYNC_PROGRESS: &str = "market-sync-progress";
const EVENT_SNAPSHOT_UPDATED: &str = "market-snapshot-updated";
const EVENT_STOCK_CARD_CREATED: &str = "stock-card-created";

static ID_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketApiError {
    pub code: String,
    pub message: String,
    pub provider_id: String,
    pub operation: String,
    pub retryable: bool,
}

impl MarketApiError {
    fn new(code: &str, operation: &str, message: impl Into<String>, retryable: bool) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            provider_id: PROVIDER_ID.to_string(),
            operation: operation.to_string(),
            retryable,
        }
    }

    fn schema(operation: &str, message: impl Into<String>) -> Self {
        Self::new("SchemaMismatch", operation, message, false)
    }

    fn cancelled() -> Self {
        Self::new(
            "Cancelled",
            "refreshMarketSnapshot",
            "Market snapshot refresh was cancelled",
            false,
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketUniverseNode {
    pub provider_id: String,
    pub node_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub kind: String,
    pub path: Vec<String>,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricValue {
    pub status: String,
    pub value: Option<f64>,
    pub basis: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketScreenRow {
    pub instrument_id: String,
    pub market: String,
    pub symbol: String,
    pub name: String,
    pub provider_symbol: String,
    pub price: Option<f64>,
    pub previous_close: Option<f64>,
    pub change_amount: Option<f64>,
    pub change_percent: Option<f64>,
    pub volume: Option<f64>,
    pub amount: Option<f64>,
    pub turnover_rate: Option<f64>,
    pub pe: MetricValue,
    pub pb: MetricValue,
    pub market_cap: Option<f64>,
    pub float_market_cap: Option<f64>,
    pub trading_status: String,
    pub freshness: String,
    pub source_updated_at: Option<String>,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketPageResponse {
    pub rows: Vec<MarketScreenRow>,
    pub fetched_at: String,
    pub source_count: usize,
    pub page: usize,
    pub page_size: usize,
    pub cache_key: String,
    pub consistency: String,
    pub cached: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadNodesRequest {
    #[serde(default)]
    pub force_refresh: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketPageRequest {
    #[serde(default = "default_provider")]
    pub provider_id: String,
    pub node_id: String,
    #[serde(default = "default_page")]
    pub page: usize,
    #[serde(default = "default_page_size")]
    pub page_size: usize,
    #[serde(default = "default_sort")]
    pub sort_by: String,
    #[serde(default = "default_sort_direction")]
    pub sort_direction: String,
    #[serde(default)]
    pub force_refresh: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UniverseRequest {
    #[serde(default = "default_provider")]
    pub provider_id: String,
    pub node_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketBreadth {
    pub instrument_count: usize,
    pub valid_quote_count: usize,
    pub missing_quote_count: usize,
    pub suspended_count: usize,
    pub advance_count: usize,
    pub decline_count: usize,
    pub flat_count: usize,
    pub total_amount: f64,
    pub median_change_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketUniverseSummary {
    pub provider_id: String,
    pub node_id: String,
    pub quote_generation_id: String,
    pub membership_generation_id: String,
    pub code_set_hash: String,
    pub completed_at: String,
    pub breadth: MarketBreadth,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NumericRange {
    pub min: Option<f64>,
    pub max: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketSnapshotQuery {
    pub quote_generation_id: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub markets: Vec<String>,
    #[serde(default)]
    pub price: NumericRange,
    #[serde(default)]
    pub change_percent: NumericRange,
    #[serde(default)]
    pub turnover_rate: NumericRange,
    #[serde(default)]
    pub amount: NumericRange,
    #[serde(default)]
    pub pe: NumericRange,
    #[serde(default)]
    pub pb: NumericRange,
    #[serde(default)]
    pub market_cap: NumericRange,
    #[serde(default)]
    pub float_market_cap: NumericRange,
    #[serde(default = "default_sort")]
    pub sort_by: String,
    #[serde(default = "default_sort_direction")]
    pub sort_direction: String,
    #[serde(default = "default_page")]
    pub page: usize,
    #[serde(default = "default_scanner_page_size")]
    pub page_size: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketSnapshotPage {
    pub rows: Vec<MarketScreenRow>,
    pub total: usize,
    pub page: usize,
    pub page_size: usize,
    pub quote_generation_id: String,
    pub membership_generation_id: String,
    pub node_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshRequest {
    #[serde(default = "default_provider")]
    pub provider_id: String,
    pub node_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketSyncStatus {
    pub task_id: String,
    pub provider_id: String,
    pub node_id: String,
    pub sync_state: String,
    pub pages_completed: usize,
    pub total_pages: usize,
    pub records_loaded: usize,
    pub source_count: Option<usize>,
    pub error: Option<MarketApiError>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddMarketStockRequest {
    pub lane_id: String,
    pub instrument_id: String,
}

struct SyncTask {
    status: Mutex<MarketSyncStatus>,
    cancel: AtomicBool,
}

pub struct MarketSyncCoordinator {
    tasks: Mutex<HashMap<String, Arc<SyncTask>>>,
    next_request_at: Mutex<Instant>,
}

impl Default for MarketSyncCoordinator {
    fn default() -> Self {
        Self {
            tasks: Mutex::new(HashMap::new()),
            next_request_at: Mutex::new(Instant::now()),
        }
    }
}

impl MarketSyncCoordinator {
    async fn wait_for_provider_slot(&self) {
        let wait = {
            let mut next = self
                .next_request_at
                .lock()
                .expect("rate limiter lock poisoned");
            let now = Instant::now();
            let wait = next.saturating_duration_since(now);
            *next = std::cmp::max(*next, now) + Duration::from_millis(500);
            wait
        };
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
        }
    }
}

#[derive(Debug, Clone)]
struct ParsedPageRow {
    screen: MarketScreenRow,
    provider_instrument_key: String,
}

fn default_provider() -> String {
    PROVIDER_ID.to_string()
}
fn default_page() -> usize {
    1
}
fn default_page_size() -> usize {
    PAGE_SIZE
}
fn default_scanner_page_size() -> usize {
    50
}
fn default_sort() -> String {
    "changePercent".to_string()
}
fn default_sort_direction() -> String {
    "desc".to_string()
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis() as u64)
        .unwrap_or_default()
}

fn now_stamp() -> String {
    now_millis().to_string()
}

fn next_id(prefix: &str) -> String {
    format!(
        "{prefix}-{}-{}",
        now_millis(),
        ID_COUNTER.fetch_add(1, AtomicOrdering::Relaxed)
    )
}

fn task_key(provider_id: &str, node_id: &str) -> String {
    format!("{provider_id}:{node_id}")
}

fn code_set_hash(ids: impl IntoIterator<Item = String>) -> String {
    let mut values: Vec<String> = ids.into_iter().collect();
    values.sort();
    let mut hasher = Sha256::new();
    hasher.update(values.join("\n").as_bytes());
    format!("{:x}", hasher.finalize())
}

fn page_cache_key(request: &MarketPageRequest) -> String {
    format!(
        "{}:{}:{}:{}:{}:{}",
        request.provider_id,
        request.node_id,
        request.sort_by,
        request.sort_direction,
        request.page.max(1),
        request.page_size.clamp(1, PAGE_SIZE)
    )
}

fn create_http_client() -> Result<Client, MarketApiError> {
    Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|error| MarketApiError::new("Network", "httpClient", error.to_string(), true))
}

async fn fetch_text(client: &Client, url: &str, operation: &str) -> Result<String, MarketApiError> {
    let response = client
        .get(url)
        .header("Referer", "https://finance.sina.com.cn/")
        .header("User-Agent", "Mozilla/5.0")
        .send()
        .await
        .map_err(|error| {
            let code = if error.is_timeout() {
                "Timeout"
            } else {
                "Network"
            };
            MarketApiError::new(code, operation, error.to_string(), true)
        })?;
    let status = response.status();
    if status.as_u16() == 429 {
        return Err(MarketApiError::new(
            "RateLimited",
            operation,
            "Sina rate limited the request",
            true,
        ));
    }
    if !status.is_success() {
        return Err(MarketApiError::new(
            "Network",
            operation,
            format!("Sina HTTP {}", status.as_u16()),
            true,
        ));
    }
    response
        .text()
        .await
        .map_err(|error| MarketApiError::new("Decode", operation, error.to_string(), true))
}

async fn fetch_source_count(client: &Client, node_id: &str) -> Result<usize, MarketApiError> {
    let url = format!("{COUNT_URL}?node={node_id}");
    let text = fetch_text(client, &url, "loadMarketCount").await?;
    let value: Value = serde_json::from_str(&text).map_err(|error| {
        MarketApiError::new("Decode", "loadMarketCount", error.to_string(), false)
    })?;
    let raw = value
        .as_str()
        .ok_or_else(|| MarketApiError::schema("loadMarketCount", "Expected quoted stock count"))?;
    raw.parse::<usize>()
        .map_err(|_| MarketApiError::schema("loadMarketCount", "Invalid stock count"))
}

async fn fetch_page_rows(
    client: &Client,
    node_id: &str,
    page: usize,
    page_size: usize,
    sort_by: &str,
    sort_direction: &str,
) -> Result<Vec<ParsedPageRow>, MarketApiError> {
    let sort = provider_sort_field(sort_by);
    let asc = if sort_direction.eq_ignore_ascii_case("asc") {
        1
    } else {
        0
    };
    let url = format!(
        "{PAGE_URL}?node={node_id}&sort={sort}&asc={asc}&page={}&num={}",
        page.max(1),
        page_size.clamp(1, PAGE_SIZE)
    );
    let text = fetch_text(client, &url, "loadMarketPage").await?;
    parse_page_rows(&text, &now_stamp())
}

fn provider_sort_field(value: &str) -> &str {
    match value {
        "price" => "trade",
        "turnoverRate" => "turnoverratio",
        "amount" => "amount",
        "pe" => "per",
        "pb" => "pb",
        "marketCap" => "mktcap",
        "floatMarketCap" => "nmc",
        "symbol" => "symbol",
        _ => "changepercent",
    }
}

fn parse_page_rows(text: &str, fetched_at: &str) -> Result<Vec<ParsedPageRow>, MarketApiError> {
    let value: Value = serde_json::from_str(text).map_err(|error| {
        MarketApiError::new("Decode", "loadMarketPage", error.to_string(), false)
    })?;
    let rows = value
        .as_array()
        .ok_or_else(|| MarketApiError::schema("loadMarketPage", "Expected market row array"))?;
    rows.iter()
        .enumerate()
        .map(|(index, row)| parse_page_row(row, index, fetched_at))
        .collect()
}

fn parse_page_row(
    row: &Value,
    index: usize,
    fetched_at: &str,
) -> Result<ParsedPageRow, MarketApiError> {
    let object = row.as_object().ok_or_else(|| {
        MarketApiError::schema("loadMarketPage", format!("Row {index} is not an object"))
    })?;
    let provider_symbol = required_string(object.get("symbol"), "symbol", index)?;
    let symbol = required_string(object.get("code"), "code", index)?;
    let name = required_string(object.get("name"), "name", index)?;
    let market = a_share_market_for_code(&symbol).ok_or_else(|| {
        MarketApiError::schema(
            "loadMarketPage",
            format!("Unsupported A-share code {symbol}"),
        )
    })?;
    let expected_provider_symbol = format!("{}{symbol}", market.to_ascii_lowercase());
    if provider_symbol != expected_provider_symbol {
        return Err(MarketApiError::schema(
            "loadMarketPage",
            format!("Provider symbol {provider_symbol} conflicts with code {symbol}"),
        ));
    }
    let instrument_id = format!("CN:{market}:{symbol}");
    let price = required_numeric(object, "trade", index)?;
    let previous_close = required_numeric(object, "settlement", index)?;
    let valid_price = price.filter(|value| *value > 0.0);
    let change_percent = required_numeric(object, "changepercent", index)?;
    let change_amount = required_numeric(object, "pricechange", index)?;
    let volume = required_numeric(object, "volume", index)?;
    let amount = required_numeric(object, "amount", index)?;
    let turnover_rate = required_numeric(object, "turnoverratio", index)?;
    let market_cap = required_numeric(object, "mktcap", index)?.map(|value| value * 10_000.0);
    let float_market_cap = required_numeric(object, "nmc", index)?.map(|value| value * 10_000.0);
    let minute = china_local_minute();
    let weekday = china_is_weekday();
    let pre_open = weekday && (555..570).contains(&minute);
    let active_session =
        weekday && ((570..=690).contains(&minute) || (780..=900).contains(&minute));
    let trading_status = if valid_price.is_some() {
        if pre_open {
            "PreOpen"
        } else if active_session {
            "Trading"
        } else {
            "Closed"
        }
    } else if previous_close.unwrap_or_default() > 0.0 {
        if pre_open {
            "PreOpen"
        } else {
            "Suspended"
        }
    } else {
        "Unknown"
    };
    Ok(ParsedPageRow {
        provider_instrument_key: provider_symbol.clone(),
        screen: MarketScreenRow {
            instrument_id,
            market: market.to_string(),
            symbol,
            name,
            provider_symbol,
            price: valid_price,
            previous_close: previous_close.filter(|value| *value > 0.0),
            change_amount,
            change_percent,
            volume,
            amount,
            turnover_rate,
            pe: required_metric(object, "per", index)?,
            pb: required_metric(object, "pb", index)?,
            market_cap,
            float_market_cap,
            trading_status: trading_status.to_string(),
            freshness: "Fresh".to_string(),
            source_updated_at: None,
            fetched_at: fetched_at.to_string(),
        },
    })
}

fn a_share_market_for_code(code: &str) -> Option<&'static str> {
    if code.len() != 6 || !code.bytes().all(|value| value.is_ascii_digit()) {
        return None;
    }
    match code.as_bytes()[0] {
        b'6' => Some("SH"),
        b'0' | b'3' => Some("SZ"),
        b'4' | b'8' | b'9' => Some("BJ"),
        _ => None,
    }
}

fn required_string(
    value: Option<&Value>,
    field: &str,
    index: usize,
) -> Result<String, MarketApiError> {
    value
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(str::to_string)
        .ok_or_else(|| {
            MarketApiError::schema("loadMarketPage", format!("Row {index} has invalid {field}"))
        })
}

fn numeric(
    value: Option<&Value>,
    field: &str,
    index: usize,
) -> Result<Option<f64>, MarketApiError> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(number)) => number
            .as_f64()
            .filter(|value| value.is_finite())
            .map(Some)
            .ok_or_else(|| {
                MarketApiError::schema("loadMarketPage", format!("Row {index} has invalid {field}"))
            }),
        Some(Value::String(text)) if text.trim().is_empty() || text.trim() == "--" => Ok(None),
        Some(Value::String(text)) => text
            .parse::<f64>()
            .ok()
            .filter(|value| value.is_finite())
            .map(Some)
            .ok_or_else(|| {
                MarketApiError::schema("loadMarketPage", format!("Row {index} has invalid {field}"))
            }),
        _ => Err(MarketApiError::schema(
            "loadMarketPage",
            format!("Row {index} has invalid {field} type"),
        )),
    }
}

fn required_numeric(
    object: &serde_json::Map<String, Value>,
    field: &str,
    index: usize,
) -> Result<Option<f64>, MarketApiError> {
    let value = object.get(field).ok_or_else(|| {
        MarketApiError::schema("loadMarketPage", format!("Row {index} is missing {field}"))
    })?;
    numeric(Some(value), field, index)
}

fn required_metric(
    object: &serde_json::Map<String, Value>,
    field: &str,
    index: usize,
) -> Result<MetricValue, MarketApiError> {
    let value = object.get(field).ok_or_else(|| {
        MarketApiError::schema("loadMarketPage", format!("Row {index} is missing {field}"))
    })?;
    metric_value(Some(value), field, index)
}

fn metric_value(
    value: Option<&Value>,
    field: &str,
    index: usize,
) -> Result<MetricValue, MarketApiError> {
    match numeric(value, field, index) {
        Ok(Some(value)) if value < 0.0 => Ok(MetricValue {
            status: "negative".to_string(),
            value: Some(value),
            basis: "sourceReported".to_string(),
        }),
        Ok(Some(value)) => Ok(MetricValue {
            status: "valid".to_string(),
            value: Some(value),
            basis: "sourceReported".to_string(),
        }),
        Ok(None) => Ok(MetricValue {
            status: "missing".to_string(),
            value: None,
            basis: "sourceReported".to_string(),
        }),
        Err(error) if error.code == "SchemaMismatch" => Ok(MetricValue {
            status: "invalid".to_string(),
            value: None,
            basis: "sourceReported".to_string(),
        }),
        Err(error) => Err(error),
    }
}

fn china_local_minute() -> u64 {
    let minutes = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_secs() / 60)
        .unwrap_or_default();
    (minutes + 8 * 60) % (24 * 60)
}

fn china_is_weekday() -> bool {
    let days = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| (value.as_secs() + 8 * 60 * 60) / 86_400)
        .unwrap_or_default();
    matches!((days + 4) % 7, 1..=5)
}

fn parse_nodes(text: &str, fetched_at: &str) -> Result<Vec<MarketUniverseNode>, MarketApiError> {
    let root: Value = serde_json::from_str(text).map_err(|error| {
        MarketApiError::new("Decode", "loadMarketNodes", error.to_string(), false)
    })?;
    let mut nodes = Vec::new();
    collect_nodes(&root, None, &mut Vec::new(), fetched_at, &mut nodes);
    let mut seen = HashSet::new();
    nodes.retain(|node| seen.insert(node.node_id.clone()));
    if nodes.is_empty() {
        return Err(MarketApiError::schema(
            "loadMarketNodes",
            "Sina node tree contained no usable A-share nodes",
        ));
    }
    Ok(nodes)
}

fn collect_nodes(
    value: &Value,
    parent_id: Option<String>,
    path: &mut Vec<String>,
    fetched_at: &str,
    output: &mut Vec<MarketUniverseNode>,
) {
    let Some(array) = value.as_array() else {
        return;
    };
    if array.is_empty() {
        return;
    }
    let label = array
        .first()
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if !label.is_empty() {
        path.push(label.clone());
    }
    let explicit_id = array.iter().skip(1).find_map(|entry| {
        entry
            .as_str()
            .filter(|candidate| is_market_node_id(candidate))
            .map(str::to_string)
    });
    let current_parent = if let Some(node_id) = explicit_id {
        output.push(MarketUniverseNode {
            provider_id: PROVIDER_ID.to_string(),
            node_id: node_id.clone(),
            parent_id: parent_id.clone(),
            name: if label.is_empty() {
                node_id.clone()
            } else {
                label.clone()
            },
            kind: node_kind(&node_id).to_string(),
            path: path.clone(),
            fetched_at: fetched_at.to_string(),
        });
        Some(node_id)
    } else {
        parent_id
    };
    for child in array.iter().skip(1) {
        if let Some(children) = child.as_array() {
            if children.first().is_some_and(Value::is_array) {
                for entry in children {
                    collect_nodes(entry, current_parent.clone(), path, fetched_at, output);
                }
            } else {
                collect_nodes(child, current_parent.clone(), path, fetched_at, output);
            }
        }
    }
    if !label.is_empty() {
        path.pop();
    }
}

fn is_market_node_id(value: &str) -> bool {
    matches!(value, "hs_a" | "sh_a" | "sz_a" | "bj_a" | "cyb" | "kcb")
        || value.starts_with("sw")
        || value.starts_with("new_")
        || value.starts_with("gn_")
        || value.starts_with("chgn_")
        || value.starts_with("diyu_")
}

fn node_kind(node_id: &str) -> &'static str {
    if matches!(node_id, "hs_a" | "sh_a" | "sz_a" | "bj_a") {
        "market"
    } else if matches!(node_id, "cyb" | "kcb") {
        "board"
    } else if node_id.starts_with("sw") || node_id.starts_with("new_") {
        "industry"
    } else if node_id.starts_with("gn_") || node_id.starts_with("chgn_") {
        "concept"
    } else if node_id.starts_with("diyu_") {
        "region"
    } else {
        "other"
    }
}

#[tauri::command]
pub fn open_market_center_window(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or("Main window unavailable")?;
    window.unminimize().map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    window
        .emit("open-market-workspace", ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_market_nodes(
    storage: tauri::State<'_, AppStorage>,
    request: LoadNodesRequest,
) -> Result<Vec<MarketUniverseNode>, MarketApiError> {
    if !request.force_refresh {
        if let Ok(Some(nodes)) =
            storage.with_db(|db| db.load_cached_market_nodes(NODE_CACHE_TTL_MS))
        {
            return Ok(nodes);
        }
    }
    let client = create_http_client()?;
    let fetched_at = now_stamp();
    let text = fetch_text(&client, NODES_URL, "loadMarketNodes").await?;
    let nodes = parse_nodes(&text, &fetched_at)?;
    storage
        .with_db(|db| db.save_market_nodes(&nodes))
        .map_err(|message| {
            MarketApiError::new("IncompleteSnapshot", "loadMarketNodes", message, false)
        })?;
    Ok(nodes)
}

#[tauri::command]
pub async fn load_market_page(
    storage: tauri::State<'_, AppStorage>,
    coordinator: tauri::State<'_, MarketSyncCoordinator>,
    request: MarketPageRequest,
) -> Result<MarketPageResponse, MarketApiError> {
    if request.provider_id != PROVIDER_ID {
        return Err(MarketApiError::new(
            "SchemaMismatch",
            "loadMarketPage",
            "Unsupported market-universe provider",
            false,
        ));
    }
    let cache_key = page_cache_key(&request);
    if !request.force_refresh {
        if let Ok(Some(response)) =
            storage.with_db(|db| db.load_market_page_cache(&cache_key, PAGE_CACHE_TTL_MS))
        {
            return Ok(response);
        }
    }
    coordinator.wait_for_provider_slot().await;
    let client = create_http_client()?;
    let source_count = fetch_source_count(&client, &request.node_id).await?;
    coordinator.wait_for_provider_slot().await;
    let fetched_at = now_stamp();
    let rows = fetch_page_rows(
        &client,
        &request.node_id,
        request.page,
        request.page_size,
        &request.sort_by,
        &request.sort_direction,
    )
    .await?
    .into_iter()
    .map(|row| row.screen)
    .collect();
    let response = MarketPageResponse {
        rows,
        fetched_at,
        source_count,
        page: request.page.max(1),
        page_size: request.page_size.clamp(1, PAGE_SIZE),
        cache_key,
        consistency: "bestEffort".to_string(),
        cached: false,
    };
    storage
        .with_db(|db| db.save_market_page_cache(&response))
        .map_err(|message| {
            MarketApiError::new("IncompleteSnapshot", "loadMarketPage", message, false)
        })?;
    Ok(response)
}

#[tauri::command]
pub fn refresh_market_snapshot(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    coordinator: tauri::State<'_, MarketSyncCoordinator>,
    request: RefreshRequest,
) -> Result<MarketSyncStatus, MarketApiError> {
    if request.provider_id != PROVIDER_ID {
        return Err(MarketApiError::new(
            "SchemaMismatch",
            "refreshMarketSnapshot",
            "Unsupported market-universe provider",
            false,
        ));
    }
    let key = task_key(&request.provider_id, &request.node_id);
    let mut tasks = coordinator.tasks.lock().map_err(|_| {
        MarketApiError::new(
            "IncompleteSnapshot",
            "refreshMarketSnapshot",
            "Sync coordinator lock poisoned",
            false,
        )
    })?;
    if let Some(existing) = tasks.get(&key) {
        let status = existing
            .status
            .lock()
            .map_err(|_| {
                MarketApiError::new(
                    "IncompleteSnapshot",
                    "refreshMarketSnapshot",
                    "Sync task lock poisoned",
                    false,
                )
            })?
            .clone();
        if status.sync_state == "running" || status.sync_state == "cancelling" {
            return Ok(status);
        }
    }
    let task_id = next_id("market-sync");
    let quote_generation_id = next_id("quote-generation");
    let membership_generation_id = next_id("membership-generation");
    storage
        .with_db(|db| {
            db.begin_market_generations(
                &task_id,
                &request.provider_id,
                &request.node_id,
                &quote_generation_id,
                &membership_generation_id,
            )
        })
        .map_err(|message| {
            MarketApiError::new(
                "IncompleteSnapshot",
                "refreshMarketSnapshot",
                message,
                false,
            )
        })?;
    let status = MarketSyncStatus {
        task_id: task_id.clone(),
        provider_id: request.provider_id.clone(),
        node_id: request.node_id.clone(),
        sync_state: "running".to_string(),
        pages_completed: 0,
        total_pages: 0,
        records_loaded: 0,
        source_count: None,
        error: None,
        updated_at: now_stamp(),
    };
    let task = Arc::new(SyncTask {
        status: Mutex::new(status.clone()),
        cancel: AtomicBool::new(false),
    });
    tasks.insert(key, task.clone());
    drop(tasks);
    let app_for_task = app.clone();
    tauri::async_runtime::spawn(async move {
        run_snapshot_refresh(
            app_for_task,
            task,
            request,
            quote_generation_id,
            membership_generation_id,
        )
        .await;
    });
    let _ = app.emit(EVENT_SYNC_PROGRESS, &status);
    Ok(status)
}

#[tauri::command]
pub fn cancel_market_snapshot_refresh(
    storage: tauri::State<'_, AppStorage>,
    coordinator: tauri::State<'_, MarketSyncCoordinator>,
    request: UniverseRequest,
) -> Result<Option<MarketSyncStatus>, MarketApiError> {
    let key = task_key(&request.provider_id, &request.node_id);
    let tasks = coordinator.tasks.lock().map_err(|_| {
        MarketApiError::new(
            "IncompleteSnapshot",
            "cancelMarketSnapshotRefresh",
            "Sync coordinator lock poisoned",
            false,
        )
    })?;
    let Some(task) = tasks.get(&key) else {
        return Ok(None);
    };
    task.cancel.store(true, AtomicOrdering::SeqCst);
    let mut status = task.status.lock().map_err(|_| {
        MarketApiError::new(
            "IncompleteSnapshot",
            "cancelMarketSnapshotRefresh",
            "Sync task lock poisoned",
            false,
        )
    })?;
    if status.sync_state == "running" {
        status.sync_state = "cancelling".to_string();
        status.updated_at = now_stamp();
        storage
            .with_db(|db| db.mark_market_generations_cancelling(&status.task_id))
            .map_err(|message| {
                MarketApiError::new(
                    "IncompleteSnapshot",
                    "cancelMarketSnapshotRefresh",
                    message,
                    false,
                )
            })?;
    }
    Ok(Some(status.clone()))
}

#[tauri::command]
pub fn get_market_sync_status(
    coordinator: tauri::State<'_, MarketSyncCoordinator>,
    request: UniverseRequest,
) -> Result<Option<MarketSyncStatus>, MarketApiError> {
    let key = task_key(&request.provider_id, &request.node_id);
    let tasks = coordinator.tasks.lock().map_err(|_| {
        MarketApiError::new(
            "IncompleteSnapshot",
            "getMarketSyncStatus",
            "Sync coordinator lock poisoned",
            false,
        )
    })?;
    tasks
        .get(&key)
        .map(|task| {
            task.status
                .lock()
                .map(|status| status.clone())
                .map_err(|_| {
                    MarketApiError::new(
                        "IncompleteSnapshot",
                        "getMarketSyncStatus",
                        "Sync task lock poisoned",
                        false,
                    )
                })
        })
        .transpose()
}

async fn run_snapshot_refresh(
    app: AppHandle,
    task: Arc<SyncTask>,
    request: RefreshRequest,
    quote_generation_id: String,
    membership_generation_id: String,
) {
    let result = perform_snapshot_refresh(
        &app,
        &task,
        &request,
        &quote_generation_id,
        &membership_generation_id,
    )
    .await;
    match result {
        Ok(update) => {
            update_task_status(&app, &task, |status| {
                status.sync_state = "complete".to_string();
                status.updated_at = now_stamp();
            });
            let _ = app.emit(EVENT_SNAPSHOT_UPDATED, &update);
        }
        Err(error) => {
            let storage = app.state::<AppStorage>();
            let _ = storage.with_db(|db| {
                db.fail_market_generations(&quote_generation_id, &membership_generation_id, &error)
            });
            update_task_status(&app, &task, |status| {
                status.sync_state = "failed".to_string();
                status.error = Some(error);
                status.updated_at = now_stamp();
            });
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MarketSnapshotUpdated {
    provider_id: String,
    node_id: String,
    quote_generation_id: String,
    membership_generation_id: String,
    previous_quote_generation_id: Option<String>,
    previous_membership_generation_id: Option<String>,
    source_count: usize,
    expected_count_before: usize,
    expected_count_after: usize,
    actual_record_count: usize,
    unique_instrument_count: usize,
    code_set_hash: String,
    completed_at: String,
}

async fn perform_snapshot_refresh(
    app: &AppHandle,
    task: &Arc<SyncTask>,
    request: &RefreshRequest,
    quote_generation_id: &str,
    membership_generation_id: &str,
) -> Result<MarketSnapshotUpdated, MarketApiError> {
    let client = create_http_client()?;
    let coordinator = app.state::<MarketSyncCoordinator>();
    coordinator.wait_for_provider_slot().await;
    let count_before = fetch_source_count(&client, &request.node_id).await?;
    let total_pages = count_before.div_ceil(PAGE_SIZE);
    update_task_status(app, task, |status| {
        status.source_count = Some(count_before);
        status.total_pages = total_pages;
        status.updated_at = now_stamp();
    });
    let mut rows = Vec::with_capacity(count_before);
    let mut seen = HashSet::with_capacity(count_before);
    for page in 1..=total_pages {
        if task.cancel.load(AtomicOrdering::SeqCst) {
            return Err(MarketApiError::cancelled());
        }
        coordinator.wait_for_provider_slot().await;
        let page_rows =
            fetch_page_rows(&client, &request.node_id, page, PAGE_SIZE, "symbol", "asc").await?;
        for row in page_rows {
            if !seen.insert(row.screen.instrument_id.clone()) {
                return Err(MarketApiError::new(
                    "DuplicateInstrument",
                    "refreshMarketSnapshot",
                    format!("Duplicate instrument {}", row.screen.instrument_id),
                    false,
                ));
            }
            rows.push(row);
        }
        update_task_status(app, task, |status| {
            status.pages_completed = page;
            status.records_loaded = rows.len();
            status.updated_at = now_stamp();
        });
    }
    if task.cancel.load(AtomicOrdering::SeqCst) {
        return Err(MarketApiError::cancelled());
    }
    coordinator.wait_for_provider_slot().await;
    let count_after = fetch_source_count(&client, &request.node_id).await?;
    if count_before != count_after {
        return Err(MarketApiError::new(
            "CountChanged",
            "refreshMarketSnapshot",
            format!("Source count changed from {count_before} to {count_after}"),
            true,
        ));
    }
    if rows.len() != count_before || seen.len() != count_before {
        return Err(MarketApiError::new(
            "IncompleteSnapshot",
            "refreshMarketSnapshot",
            format!("Expected {count_before} unique rows, loaded {}", seen.len()),
            true,
        ));
    }
    let hash = code_set_hash(seen);
    if task.cancel.load(AtomicOrdering::SeqCst) {
        return Err(MarketApiError::cancelled());
    }
    let storage = app.state::<AppStorage>();
    storage
        .with_db(|db| {
            db.promote_market_generations(
                &request.provider_id,
                &request.node_id,
                quote_generation_id,
                membership_generation_id,
                count_before,
                count_after,
                &hash,
                &rows,
            )
        })
        .map_err(|message| {
            if message == "generation_cancelled" {
                MarketApiError::cancelled()
            } else {
                MarketApiError::new(
                    "IncompleteSnapshot",
                    "refreshMarketSnapshot",
                    message,
                    false,
                )
            }
        })
}

fn update_task_status(
    app: &AppHandle,
    task: &Arc<SyncTask>,
    update: impl FnOnce(&mut MarketSyncStatus),
) {
    if let Ok(mut status) = task.status.lock() {
        update(&mut status);
        let _ = app.emit(EVENT_SYNC_PROGRESS, &*status);
    }
}

#[tauri::command]
pub fn load_market_universe(
    storage: tauri::State<'_, AppStorage>,
    request: UniverseRequest,
) -> Result<Option<MarketUniverseSummary>, MarketApiError> {
    storage
        .with_db(|db| db.load_market_universe_summary(&request.provider_id, &request.node_id))
        .map_err(|message| {
            MarketApiError::new("IncompleteSnapshot", "loadMarketUniverse", message, false)
        })
}

#[tauri::command]
pub fn query_market_snapshot(
    storage: tauri::State<'_, AppStorage>,
    query: MarketSnapshotQuery,
) -> Result<MarketSnapshotPage, MarketApiError> {
    storage
        .with_db(|db| db.query_market_snapshot(query))
        .map_err(|message| {
            MarketApiError::new("IncompleteSnapshot", "queryMarketSnapshot", message, false)
        })
}

#[tauri::command]
pub fn add_market_stock_to_lane(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    request: AddMarketStockRequest,
) -> Result<StockCardPayload, MarketApiError> {
    let card = storage
        .with_db(|db| db.add_market_stock_to_lane(&request.lane_id, &request.instrument_id))
        .map_err(|message| {
            MarketApiError::new("IncompleteSnapshot", "addMarketStockToLane", message, false)
        })?;
    let _ = app.emit(EVENT_STOCK_CARD_CREATED, &card);
    Ok(card)
}

pub fn apply_schema(connection: &mut Connection) -> Result<(), String> {
    let applied = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version=?1)",
            params![SCHEMA_VERSION],
            |row| row.get::<_, i64>(0),
        )
        .map_err(|error| format!("failed to inspect market schema migration: {error}"))?
        != 0;
    if applied {
        ensure_stock_card_instrument_column(connection)?;
        return recover_interrupted_generations(connection);
    }
    let tx = connection
        .transaction()
        .map_err(|error| format!("failed to start market schema migration: {error}"))?;
    tx.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS market_universe_nodes (
            provider_id TEXT NOT NULL,
            node_id TEXT NOT NULL,
            parent_id TEXT,
            name TEXT NOT NULL,
            kind TEXT NOT NULL,
            path_json TEXT NOT NULL,
            fetched_at TEXT NOT NULL,
            parser_version TEXT NOT NULL,
            PRIMARY KEY(provider_id, node_id)
        );

        CREATE TABLE IF NOT EXISTS market_instruments (
            instrument_id TEXT PRIMARY KEY,
            market TEXT NOT NULL,
            symbol TEXT NOT NULL,
            name TEXT NOT NULL,
            security_type TEXT NOT NULL,
            listing_status TEXT NOT NULL,
            first_seen_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL,
            UNIQUE(market, symbol)
        );

        CREATE TABLE IF NOT EXISTS market_instrument_provider_mappings (
            provider_id TEXT NOT NULL,
            provider_instrument_key TEXT NOT NULL,
            provider_symbol TEXT NOT NULL,
            instrument_id TEXT NOT NULL REFERENCES market_instruments(instrument_id),
            updated_at TEXT NOT NULL,
            PRIMARY KEY(provider_id, provider_instrument_key),
            UNIQUE(provider_id, provider_symbol)
        );

        CREATE TABLE IF NOT EXISTS market_snapshot_generations (
            generation_id TEXT PRIMARY KEY,
            sync_run_id TEXT NOT NULL,
            provider_id TEXT NOT NULL,
            node_id TEXT NOT NULL,
            generation_kind TEXT NOT NULL CHECK(generation_kind IN ('QuoteSnapshot','UniverseMembership')),
            sync_state TEXT NOT NULL CHECK(sync_state IN ('running','cancelling','failed','complete')),
            activation_state TEXT NOT NULL CHECK(activation_state IN ('staging','active','superseded','neverActive')),
            expected_count_before INTEGER,
            expected_count_after INTEGER,
            actual_record_count INTEGER,
            unique_instrument_count INTEGER,
            code_set_hash TEXT,
            error_code TEXT,
            error_message TEXT,
            started_at TEXT NOT NULL,
            completed_at TEXT,
            promoted_at TEXT
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_market_generation_one_active
            ON market_snapshot_generations(provider_id, node_id, generation_kind)
            WHERE activation_state='active';
        CREATE INDEX IF NOT EXISTS idx_market_generation_sync_run
            ON market_snapshot_generations(sync_run_id, generation_kind);

        CREATE TABLE IF NOT EXISTS market_universe_memberships (
            generation_id TEXT NOT NULL REFERENCES market_snapshot_generations(generation_id),
            node_id TEXT NOT NULL,
            instrument_id TEXT NOT NULL REFERENCES market_instruments(instrument_id),
            membership_kind TEXT NOT NULL,
            PRIMARY KEY(generation_id, node_id, instrument_id)
        );

        CREATE TABLE IF NOT EXISTS market_quote_snapshots (
            generation_id TEXT NOT NULL REFERENCES market_snapshot_generations(generation_id),
            instrument_id TEXT NOT NULL REFERENCES market_instruments(instrument_id),
            provider_symbol TEXT NOT NULL,
            price REAL,
            previous_close REAL,
            change_amount REAL,
            change_percent REAL,
            volume REAL,
            amount REAL,
            turnover_rate REAL,
            pe_status TEXT NOT NULL,
            pe_value REAL,
            pb_status TEXT NOT NULL,
            pb_value REAL,
            market_cap REAL,
            float_market_cap REAL,
            trading_status TEXT NOT NULL,
            freshness TEXT NOT NULL,
            source_updated_at TEXT,
            fetched_at TEXT NOT NULL,
            PRIMARY KEY(generation_id, instrument_id)
        );

        CREATE INDEX IF NOT EXISTS idx_market_quote_generation_change
            ON market_quote_snapshots(generation_id, change_percent, instrument_id);

        CREATE TABLE IF NOT EXISTS market_page_cache (
            cache_key TEXT PRIMARY KEY,
            provider_id TEXT NOT NULL,
            node_id TEXT NOT NULL,
            page INTEGER NOT NULL,
            page_size INTEGER NOT NULL,
            source_count INTEGER NOT NULL,
            rows_json TEXT NOT NULL,
            fetched_at TEXT NOT NULL,
            fetched_at_epoch_ms INTEGER NOT NULL,
            parser_version TEXT NOT NULL
        );
        ",
    ).map_err(|error| format!("failed to create market intelligence tables: {error}"))?;
    let has_stock_cards = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_cards')",
            [],
            |row| row.get::<_, i64>(0),
        )
        .map_err(|error| format!("failed to inspect stock_cards table: {error}"))?
        != 0;
    if has_stock_cards {
        let has_instrument = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('stock_cards') WHERE name='instrument_id')",
            [],
            |row| row.get::<_, i64>(0),
        ).map_err(|error| format!("failed to inspect stock_cards instrument column: {error}"))? != 0;
        if !has_instrument {
            tx.execute("ALTER TABLE stock_cards ADD COLUMN instrument_id TEXT", [])
                .map_err(|error| format!("failed to add stock_cards.instrument_id: {error}"))?;
        }
        normalize_stock_card_instrument_ids(&tx)?;
    }
    tx.execute(
        "INSERT INTO schema_migrations(version, applied_at) VALUES(?1, ?2)",
        params![SCHEMA_VERSION, now_stamp()],
    )
    .map_err(|error| format!("failed to record market schema migration: {error}"))?;
    tx.commit()
        .map_err(|error| format!("failed to commit market schema migration: {error}"))?;
    recover_interrupted_generations(connection)
}

fn ensure_stock_card_instrument_column(connection: &Connection) -> Result<(), String> {
    let has_stock_cards = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_cards')",
            [],
            |row| row.get::<_, i64>(0),
        )
        .map_err(|error| format!("failed to inspect stock_cards table: {error}"))?
        != 0;
    if !has_stock_cards {
        return Ok(());
    }
    let has_instrument = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('stock_cards') WHERE name='instrument_id')",
        [],
        |row| row.get::<_, i64>(0),
    ).map_err(|error| format!("failed to inspect stock_cards instrument column: {error}"))? != 0;
    if !has_instrument {
        connection
            .execute("ALTER TABLE stock_cards ADD COLUMN instrument_id TEXT", [])
            .map_err(|error| format!("failed to add stock_cards.instrument_id: {error}"))?;
    }
    normalize_stock_card_instrument_ids(connection)?;
    Ok(())
}

fn normalize_stock_card_instrument_ids(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "UPDATE stock_cards SET instrument_id=NULL
         WHERE instrument_id='CN:' || market || ':' || UPPER(symbol)
           AND market IN ('SH','SZ','BJ')
           AND NOT (LENGTH(symbol)=6 AND symbol NOT GLOB '*[^0-9]*' AND (
             (market='SH' AND symbol GLOB '6*') OR
             (market='SZ' AND (symbol GLOB '0*' OR symbol GLOB '3*')) OR
             (market='BJ' AND (symbol GLOB '4*' OR symbol GLOB '8*' OR symbol GLOB '9*'))
           ));
         UPDATE stock_cards SET instrument_id='CN:' || market || ':' || UPPER(symbol)
         WHERE instrument_id IS NULL AND LENGTH(symbol)=6 AND symbol NOT GLOB '*[^0-9]*' AND (
           (market='SH' AND symbol GLOB '6*') OR
           (market='SZ' AND (symbol GLOB '0*' OR symbol GLOB '3*')) OR
           (market='BJ' AND (symbol GLOB '4*' OR symbol GLOB '8*' OR symbol GLOB '9*'))
         );",
        )
        .map_err(|error| format!("failed to normalize stock card instrument ids: {error}"))?;
    Ok(())
}

fn recover_interrupted_generations(connection: &Connection) -> Result<(), String> {
    connection
        .execute(
            "UPDATE market_snapshot_generations
         SET sync_state='failed', activation_state='neverActive', error_code='IncompleteSnapshot',
             error_message='Application stopped before synchronization completed', completed_at=?1
         WHERE sync_state IN ('running','cancelling') AND activation_state='staging'",
            params![now_stamp()],
        )
        .map_err(|error| format!("failed to recover interrupted market generations: {error}"))?;
    Ok(())
}

impl StorageDb {
    fn save_market_nodes(&mut self, nodes: &[MarketUniverseNode]) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        for node in nodes {
            let path = serde_json::to_string(&node.path).map_err(|error| error.to_string())?;
            tx.execute(
                "INSERT INTO market_universe_nodes(provider_id,node_id,parent_id,name,kind,path_json,fetched_at,parser_version)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,'sina-nodes-v1')
                 ON CONFLICT(provider_id,node_id) DO UPDATE SET parent_id=excluded.parent_id,name=excluded.name,
                    kind=excluded.kind,path_json=excluded.path_json,fetched_at=excluded.fetched_at,parser_version=excluded.parser_version",
                params![node.provider_id,node.node_id,node.parent_id,node.name,node.kind,path,node.fetched_at],
            ).map_err(|error| error.to_string())?;
        }
        tx.commit().map_err(|error| error.to_string())
    }

    fn load_cached_market_nodes(
        &self,
        ttl_ms: u64,
    ) -> Result<Option<Vec<MarketUniverseNode>>, String> {
        let latest: Option<String> = self
            .connection
            .query_row(
                "SELECT MAX(fetched_at) FROM market_universe_nodes WHERE provider_id=?1",
                params![PROVIDER_ID],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?
            .flatten();
        let Some(latest) = latest else {
            return Ok(None);
        };
        let fetched = latest.parse::<u64>().unwrap_or_default();
        if now_millis().saturating_sub(fetched) > ttl_ms {
            return Ok(None);
        }
        let mut statement = self
            .connection
            .prepare(
                "SELECT provider_id,node_id,parent_id,name,kind,path_json,fetched_at
             FROM market_universe_nodes WHERE provider_id=?1 ORDER BY kind,name,node_id",
            )
            .map_err(|error| error.to_string())?;
        let nodes = statement
            .query_map(params![PROVIDER_ID], |row| {
                let path_json: String = row.get(5)?;
                Ok(MarketUniverseNode {
                    provider_id: row.get(0)?,
                    node_id: row.get(1)?,
                    parent_id: row.get(2)?,
                    name: row.get(3)?,
                    kind: row.get(4)?,
                    path: serde_json::from_str(&path_json).unwrap_or_default(),
                    fetched_at: row.get(6)?,
                })
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        Ok(Some(nodes))
    }

    fn save_market_page_cache(&mut self, response: &MarketPageResponse) -> Result<(), String> {
        let rows = serde_json::to_string(&response.rows).map_err(|error| error.to_string())?;
        let parts: Vec<&str> = response.cache_key.split(':').collect();
        let provider = parts.first().copied().unwrap_or(PROVIDER_ID);
        let node = parts.get(1).copied().unwrap_or("hs_a");
        self.connection.execute(
            "INSERT INTO market_page_cache(cache_key,provider_id,node_id,page,page_size,source_count,rows_json,fetched_at,fetched_at_epoch_ms,parser_version)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,'sina-market-page-v1')
             ON CONFLICT(cache_key) DO UPDATE SET source_count=excluded.source_count,rows_json=excluded.rows_json,
                 fetched_at=excluded.fetched_at,fetched_at_epoch_ms=excluded.fetched_at_epoch_ms,parser_version=excluded.parser_version",
            params![response.cache_key,provider,node,response.page as i64,response.page_size as i64,response.source_count as i64,rows,response.fetched_at,now_millis() as i64],
        ).map_err(|error| error.to_string())?;
        Ok(())
    }

    fn load_market_page_cache(
        &self,
        cache_key: &str,
        ttl_ms: u64,
    ) -> Result<Option<MarketPageResponse>, String> {
        self.connection
            .query_row(
                "SELECT rows_json,fetched_at,source_count,page,page_size,fetched_at_epoch_ms
             FROM market_page_cache WHERE cache_key=?1",
                params![cache_key],
                |row| {
                    let rows_json: String = row.get(0)?;
                    let fetched_epoch: i64 = row.get(5)?;
                    Ok((
                        rows_json,
                        row.get::<_, String>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                        fetched_epoch,
                    ))
                },
            )
            .optional()
            .map_err(|error| error.to_string())?
            .and_then(|(rows_json, fetched_at, count, page, page_size, epoch)| {
                if now_millis().saturating_sub(epoch.max(0) as u64) > ttl_ms {
                    return None;
                }
                Some(
                    serde_json::from_str::<Vec<MarketScreenRow>>(&rows_json).map(|rows| {
                        MarketPageResponse {
                            rows,
                            fetched_at,
                            source_count: count as usize,
                            page: page as usize,
                            page_size: page_size as usize,
                            cache_key: cache_key.to_string(),
                            consistency: "bestEffort".to_string(),
                            cached: true,
                        }
                    }),
                )
            })
            .transpose()
            .map_err(|error| error.to_string())
    }

    fn begin_market_generations(
        &mut self,
        sync_run_id: &str,
        provider_id: &str,
        node_id: &str,
        quote_generation_id: &str,
        membership_generation_id: &str,
    ) -> Result<(), String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        for (generation_id, kind) in [
            (quote_generation_id, "QuoteSnapshot"),
            (membership_generation_id, "UniverseMembership"),
        ] {
            tx.execute(
                "INSERT INTO market_snapshot_generations(generation_id,sync_run_id,provider_id,node_id,generation_kind,sync_state,activation_state,started_at)
                 VALUES(?1,?2,?3,?4,?5,'running','staging',?6)",
                params![generation_id,sync_run_id,provider_id,node_id,kind,now_stamp()],
            ).map_err(|error| error.to_string())?;
        }
        tx.commit().map_err(|error| error.to_string())
    }

    fn fail_market_generations(
        &mut self,
        quote_id: &str,
        membership_id: &str,
        error: &MarketApiError,
    ) -> Result<(), String> {
        self.connection.execute(
            "UPDATE market_snapshot_generations SET sync_state='failed',activation_state='neverActive',error_code=?3,error_message=?4,completed_at=?5
             WHERE generation_id IN (?1,?2) AND activation_state='staging'",
            params![quote_id,membership_id,error.code,error.message,now_stamp()],
        ).map_err(|value| value.to_string())?;
        Ok(())
    }

    fn mark_market_generations_cancelling(&mut self, sync_run_id: &str) -> Result<(), String> {
        self.connection
            .execute(
                "UPDATE market_snapshot_generations SET sync_state='cancelling'
                 WHERE sync_run_id=?1 AND sync_state='running' AND activation_state='staging'",
                params![sync_run_id],
            )
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn promote_market_generations(
        &mut self,
        provider_id: &str,
        node_id: &str,
        quote_generation_id: &str,
        membership_generation_id: &str,
        count_before: usize,
        count_after: usize,
        expected_hash: &str,
        rows: &[ParsedPageRow],
    ) -> Result<MarketSnapshotUpdated, String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        assert_promotable_pair(
            &tx,
            provider_id,
            node_id,
            quote_generation_id,
            membership_generation_id,
        )?;
        if count_before != count_after {
            return Err(format!(
                "count_changed_before_promote:{count_before}:{count_after}"
            ));
        }
        if rows.len() != count_after {
            return Err(format!(
                "incomplete_snapshot_before_promote:{}:{count_after}",
                rows.len()
            ));
        }
        let previous_quote = active_generation(&tx, provider_id, node_id, "QuoteSnapshot")?;
        let previous_membership =
            active_generation(&tx, provider_id, node_id, "UniverseMembership")?;
        let seen_at = now_stamp();
        for row in rows {
            tx.execute(
                "INSERT INTO market_instruments(instrument_id,market,symbol,name,security_type,listing_status,first_seen_at,last_seen_at)
                 VALUES(?1,?2,?3,?4,'equity','listed',?5,?5)
                 ON CONFLICT(instrument_id) DO UPDATE SET name=excluded.name,last_seen_at=excluded.last_seen_at",
                params![row.screen.instrument_id,row.screen.market,row.screen.symbol,row.screen.name,seen_at],
            ).map_err(|error| error.to_string())?;
            let mapping_changed = tx.execute(
                "INSERT INTO market_instrument_provider_mappings(provider_id,provider_instrument_key,provider_symbol,instrument_id,updated_at)
                 VALUES(?1,?2,?3,?4,?5)
                 ON CONFLICT(provider_id,provider_instrument_key) DO UPDATE SET provider_symbol=excluded.provider_symbol,
                    updated_at=excluded.updated_at
                 WHERE market_instrument_provider_mappings.instrument_id=excluded.instrument_id",
                params![provider_id,row.provider_instrument_key,row.screen.provider_symbol,row.screen.instrument_id,seen_at],
            ).map_err(|error| error.to_string())?;
            if mapping_changed != 1 {
                return Err(format!(
                    "provider_mapping_conflict:{}:{}",
                    provider_id, row.provider_instrument_key
                ));
            }
            tx.execute(
                "INSERT INTO market_quote_snapshots(generation_id,instrument_id,provider_symbol,price,previous_close,change_amount,change_percent,
                    volume,amount,turnover_rate,pe_status,pe_value,pb_status,pb_value,market_cap,float_market_cap,trading_status,freshness,
                    source_updated_at,fetched_at)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)",
                params![quote_generation_id,row.screen.instrument_id,row.screen.provider_symbol,row.screen.price,row.screen.previous_close,
                    row.screen.change_amount,row.screen.change_percent,row.screen.volume,row.screen.amount,row.screen.turnover_rate,
                    row.screen.pe.status,row.screen.pe.value,row.screen.pb.status,row.screen.pb.value,row.screen.market_cap,
                    row.screen.float_market_cap,row.screen.trading_status,row.screen.freshness,row.screen.source_updated_at,row.screen.fetched_at],
            ).map_err(|error| error.to_string())?;
            tx.execute(
                "INSERT INTO market_universe_memberships(generation_id,node_id,instrument_id,membership_kind) VALUES(?1,?2,?3,?4)",
                params![membership_generation_id,node_id,row.screen.instrument_id,node_kind(node_id)],
            ).map_err(|error| error.to_string())?;
        }
        let quote_ids =
            generation_instrument_ids(&tx, "market_quote_snapshots", quote_generation_id)?;
        let membership_ids = generation_instrument_ids(
            &tx,
            "market_universe_memberships",
            membership_generation_id,
        )?;
        let quote_hash = code_set_hash(quote_ids.clone());
        let membership_hash = code_set_hash(membership_ids.clone());
        if quote_ids.len() != rows.len()
            || membership_ids.len() != rows.len()
            || quote_hash != expected_hash
            || membership_hash != expected_hash
        {
            return Err("code_set_hash_mismatch: persisted Quote and Membership sets differ from fetched set".to_string());
        }
        for kind in ["QuoteSnapshot", "UniverseMembership"] {
            let active_count: i64 = tx.query_row(
                "SELECT COUNT(*) FROM market_snapshot_generations WHERE provider_id=?1 AND node_id=?2 AND generation_kind=?3 AND activation_state='active'",
                params![provider_id,node_id,kind],
                |row| row.get(0),
            ).map_err(|error| error.to_string())?;
            if active_count > 1 {
                return Err(format!(
                    "multiple_active_generations:{provider_id}:{node_id}:{kind}"
                ));
            }
            tx.execute(
                "UPDATE market_snapshot_generations SET activation_state='superseded'
                 WHERE provider_id=?1 AND node_id=?2 AND generation_kind=?3 AND activation_state='active'",
                params![provider_id,node_id,kind],
            ).map_err(|error| error.to_string())?;
        }
        let completed_at = now_stamp();
        for generation_id in [quote_generation_id, membership_generation_id] {
            let changed = tx.execute(
                "UPDATE market_snapshot_generations SET sync_state='complete',activation_state='active',expected_count_before=?2,
                    expected_count_after=?3,actual_record_count=?4,unique_instrument_count=?4,code_set_hash=?5,completed_at=?6,promoted_at=?6
                 WHERE generation_id=?1 AND sync_state='running' AND activation_state='staging'",
                params![generation_id,count_before as i64,count_after as i64,rows.len() as i64,expected_hash,completed_at],
            ).map_err(|error| error.to_string())?;
            if changed != 1 {
                return Err(format!("generation_not_promotable:{generation_id}"));
            }
        }
        tx.commit().map_err(|error| error.to_string())?;
        Ok(MarketSnapshotUpdated {
            provider_id: provider_id.to_string(),
            node_id: node_id.to_string(),
            quote_generation_id: quote_generation_id.to_string(),
            membership_generation_id: membership_generation_id.to_string(),
            previous_quote_generation_id: previous_quote,
            previous_membership_generation_id: previous_membership,
            source_count: count_after,
            expected_count_before: count_before,
            expected_count_after: count_after,
            actual_record_count: rows.len(),
            unique_instrument_count: rows.len(),
            code_set_hash: expected_hash.to_string(),
            completed_at,
        })
    }

    fn load_market_universe_summary(
        &self,
        provider_id: &str,
        node_id: &str,
    ) -> Result<Option<MarketUniverseSummary>, String> {
        let generation: Option<(String,String,String,String)> = self.connection.query_row(
            "SELECT q.generation_id,m.generation_id,q.code_set_hash,q.completed_at
             FROM market_snapshot_generations q
             JOIN market_snapshot_generations m ON m.sync_run_id=q.sync_run_id AND m.generation_kind='UniverseMembership' AND m.activation_state='active'
             WHERE q.provider_id=?1 AND q.node_id=?2 AND q.generation_kind='QuoteSnapshot' AND q.activation_state='active'",
            params![provider_id,node_id],
            |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?)),
        ).optional().map_err(|error| error.to_string())?;
        let Some((quote_id, membership_id, hash, completed_at)) = generation else {
            return Ok(None);
        };
        let rows = self.load_generation_rows(&quote_id)?;
        let mut changes = Vec::new();
        let mut advance = 0;
        let mut decline = 0;
        let mut flat = 0;
        let mut suspended = 0;
        let mut missing = 0;
        let mut total_amount = 0.0;
        for row in &rows {
            if row.trading_status == "Suspended" {
                suspended += 1;
            } else if let (Some(price), Some(change)) = (row.price, row.change_percent) {
                if price <= 0.0 {
                    missing += 1;
                } else {
                    if change > 0.0 {
                        advance += 1;
                    } else if change < 0.0 {
                        decline += 1;
                    } else {
                        flat += 1;
                    }
                    changes.push(change);
                    total_amount += row.amount.unwrap_or_default();
                }
            } else {
                missing += 1;
            }
        }
        changes.sort_by(|a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
        let median = if changes.is_empty() {
            None
        } else if changes.len() % 2 == 1 {
            Some(changes[changes.len() / 2])
        } else {
            Some((changes[changes.len() / 2 - 1] + changes[changes.len() / 2]) / 2.0)
        };
        let valid = advance + decline + flat;
        Ok(Some(MarketUniverseSummary {
            provider_id: provider_id.to_string(),
            node_id: node_id.to_string(),
            quote_generation_id: quote_id,
            membership_generation_id: membership_id,
            code_set_hash: hash,
            completed_at,
            breadth: MarketBreadth {
                instrument_count: rows.len(),
                valid_quote_count: valid,
                missing_quote_count: missing,
                suspended_count: suspended,
                advance_count: advance,
                decline_count: decline,
                flat_count: flat,
                total_amount,
                median_change_percent: median,
            },
        }))
    }

    fn query_market_snapshot(
        &self,
        query: MarketSnapshotQuery,
    ) -> Result<MarketSnapshotPage, String> {
        let generation: Option<(String,String)> = self.connection.query_row(
            "SELECT q.node_id,m.generation_id FROM market_snapshot_generations q
             JOIN market_snapshot_generations m ON m.sync_run_id=q.sync_run_id AND m.generation_kind='UniverseMembership'
             WHERE q.generation_id=?1 AND q.generation_kind='QuoteSnapshot' AND q.sync_state='complete'
               AND q.activation_state IN ('active','superseded') AND m.sync_state='complete'
               AND m.activation_state IN ('active','superseded')",
            params![query.quote_generation_id],
            |row| Ok((row.get(0)?,row.get(1)?)),
        ).optional().map_err(|error| error.to_string())?;
        let Some((node_id, membership_id)) = generation else {
            return Err("snapshot_generation_not_queryable".to_string());
        };
        let mut rows = self.load_generation_rows(&query.quote_generation_id)?;
        let search = query.text.trim().to_lowercase();
        rows.retain(|row| {
            (search.is_empty()
                || row.name.to_lowercase().contains(&search)
                || row.symbol.to_lowercase().contains(&search))
                && (query.markets.is_empty()
                    || query.markets.iter().any(|market| market == &row.market))
                && range_matches(row.price, &query.price)
                && range_matches(row.change_percent, &query.change_percent)
                && range_matches(row.turnover_rate, &query.turnover_rate)
                && range_matches(row.amount, &query.amount)
                && range_matches(
                    if row.pe.status == "valid" || row.pe.status == "negative" {
                        row.pe.value
                    } else {
                        None
                    },
                    &query.pe,
                )
                && range_matches(
                    if row.pb.status == "valid" || row.pb.status == "negative" {
                        row.pb.value
                    } else {
                        None
                    },
                    &query.pb,
                )
                && range_matches(row.market_cap, &query.market_cap)
                && range_matches(row.float_market_cap, &query.float_market_cap)
        });
        let descending = query.sort_direction.eq_ignore_ascii_case("desc");
        rows.sort_by(|a, b| {
            let order = compare_rows(a, b, &query.sort_by, descending);
            if order == Ordering::Equal {
                a.instrument_id.cmp(&b.instrument_id)
            } else {
                order
            }
        });
        let total = rows.len();
        let page_size = query.page_size.clamp(1, 100);
        let page = query.page.max(1);
        let start = (page - 1).saturating_mul(page_size).min(total);
        let end = (start + page_size).min(total);
        Ok(MarketSnapshotPage {
            rows: rows[start..end].to_vec(),
            total,
            page,
            page_size,
            quote_generation_id: query.quote_generation_id,
            membership_generation_id: membership_id,
            node_id,
        })
    }

    pub(crate) fn selection_source_snapshot(
        &self,
        generation_id: &str,
    ) -> Result<MarketSnapshotPage, String> {
        let query: MarketSnapshotQuery = serde_json::from_value(serde_json::json!({
            "quoteGenerationId":generation_id,"page":1,"pageSize":100
        }))
        .map_err(|e| e.to_string())?;
        // Reuse the generation-pair guard; loading raw rows alone would admit staging generations.
        let mut page = self.query_market_snapshot(query)?;
        page.rows = self.load_generation_rows(generation_id)?;
        page.total = page.rows.len();
        let (expected_before,expected_after,actual,unique,hash): (i64,i64,i64,i64,String) = self.connection.query_row(
            "SELECT expected_count_before,expected_count_after,actual_record_count,unique_instrument_count,code_set_hash FROM market_snapshot_generations WHERE generation_id=?",
            [generation_id],|r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).map_err(|e|e.to_string())?;
        let members: i64 = self
            .connection
            .query_row(
                "SELECT count(*) FROM market_universe_memberships WHERE generation_id=?",
                [&page.membership_generation_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let count = page.total as i64;
        if [expected_before, expected_after, actual, unique, members]
            .iter()
            .any(|n| *n != count)
            || hash != code_set_hash(page.rows.iter().map(|r| r.instrument_id.clone()))
        {
            return Err("snapshot_integrity_error".into());
        }
        Ok(page)
    }

    fn load_generation_rows(&self, generation_id: &str) -> Result<Vec<MarketScreenRow>, String> {
        let mut statement = self.connection.prepare(
            "SELECT q.instrument_id,i.market,i.symbol,i.name,q.provider_symbol,q.price,q.previous_close,q.change_amount,q.change_percent,
                    q.volume,q.amount,q.turnover_rate,q.pe_status,q.pe_value,q.pb_status,q.pb_value,q.market_cap,q.float_market_cap,
                    q.trading_status,q.freshness,q.source_updated_at,q.fetched_at
             FROM market_quote_snapshots q JOIN market_instruments i ON i.instrument_id=q.instrument_id
             WHERE q.generation_id=?1",
        ).map_err(|error| error.to_string())?;
        let mut rows = statement
            .query_map(params![generation_id], |row| {
                Ok(MarketScreenRow {
                    instrument_id: row.get(0)?,
                    market: row.get(1)?,
                    symbol: row.get(2)?,
                    name: row.get(3)?,
                    provider_symbol: row.get(4)?,
                    price: row.get(5)?,
                    previous_close: row.get(6)?,
                    change_amount: row.get(7)?,
                    change_percent: row.get(8)?,
                    volume: row.get(9)?,
                    amount: row.get(10)?,
                    turnover_rate: row.get(11)?,
                    pe: MetricValue {
                        status: row.get(12)?,
                        value: row.get(13)?,
                        basis: "sourceReported".to_string(),
                    },
                    pb: MetricValue {
                        status: row.get(14)?,
                        value: row.get(15)?,
                        basis: "sourceReported".to_string(),
                    },
                    market_cap: row.get(16)?,
                    float_market_cap: row.get(17)?,
                    trading_status: row.get(18)?,
                    freshness: row.get(19)?,
                    source_updated_at: row.get(20)?,
                    fetched_at: row.get(21)?,
                })
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        for row in &mut rows {
            row.freshness = freshness_at(row.source_updated_at.as_deref(), &row.fetched_at);
        }
        Ok(rows)
    }

    pub(crate) fn add_market_stock_to_lane(
        &mut self,
        lane_id: &str,
        instrument_id: &str,
    ) -> Result<StockCardPayload, String> {
        let tx = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        let lane_exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM stock_lanes WHERE id=?1)",
                params![lane_id],
                |row| row.get::<_, i64>(0),
            )
            .map_err(|error| error.to_string())?
            != 0;
        if !lane_exists {
            return Err("lane_not_found".to_string());
        }
        let duplicate: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM stock_cards WHERE lane_id=?1 AND instrument_id=?2)",
                params![lane_id, instrument_id],
                |row| row.get::<_, i64>(0),
            )
            .map_err(|error| error.to_string())?
            != 0;
        if duplicate {
            return Err("duplicate_instrument_in_lane".to_string());
        }
        let (market, symbol, name): (String, String, String) = tx
            .query_row(
                "SELECT market,symbol,name FROM market_instruments WHERE instrument_id=?1",
                params![instrument_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "instrument_not_found".to_string())?;
        let sort_order: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order)+1,0) FROM stock_cards WHERE lane_id=?1",
                params![lane_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        let now = now_stamp();
        let card = StockCardPayload {
            id: next_id("card"),
            lane_id: lane_id.to_string(),
            market,
            symbol,
            name: Some(name),
            instrument_id: Some(instrument_id.to_string()),
            planned_buy_price: None,
            planned_sell_price: None,
            planned_buy_quantity: None,
            planned_sell_quantity: None,
            pinned: false,
            sort_order,
            created_at: now.clone(),
            updated_at: now,
            row_version: 1,
        };
        tx.execute(
            "INSERT INTO stock_cards(id,lane_id,market,symbol,name,instrument_id,planned_buy_price,planned_sell_price,pinned,sort_order,created_at,updated_at,row_version)
             VALUES(?1,?2,?3,?4,?5,?6,NULL,NULL,0,?7,?8,?9,1)",
            params![card.id,card.lane_id,card.market,card.symbol,card.name,card.instrument_id,card.sort_order,card.created_at,card.updated_at],
        ).map_err(|error| error.to_string())?;
        tx.commit().map_err(|error| error.to_string())?;
        Ok(card)
    }
}

fn active_generation(
    tx: &Transaction<'_>,
    provider_id: &str,
    node_id: &str,
    kind: &str,
) -> Result<Option<String>, String> {
    let mut statement = tx
        .prepare(
            "SELECT generation_id FROM market_snapshot_generations
         WHERE provider_id=?1 AND node_id=?2 AND generation_kind=?3 AND activation_state='active'",
        )
        .map_err(|error| error.to_string())?;
    let ids = statement
        .query_map(params![provider_id, node_id, kind], |row| {
            row.get::<_, String>(0)
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    if ids.len() > 1 {
        return Err(format!(
            "multiple_active_generations:{provider_id}:{node_id}:{kind}"
        ));
    }
    Ok(ids.into_iter().next())
}

fn assert_promotable_pair(
    tx: &Transaction<'_>,
    provider_id: &str,
    node_id: &str,
    quote_generation_id: &str,
    membership_generation_id: &str,
) -> Result<(), String> {
    let load =
        |generation_id: &str| -> Result<(String, String, String, String, String, String), String> {
            tx.query_row(
                "SELECT sync_run_id,provider_id,node_id,generation_kind,sync_state,activation_state
             FROM market_snapshot_generations WHERE generation_id=?1",
                params![generation_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ))
                },
            )
            .map_err(|error| error.to_string())
        };
    let quote = load(quote_generation_id)?;
    let membership = load(membership_generation_id)?;
    if quote.4 == "cancelling" || membership.4 == "cancelling" {
        return Err("generation_cancelled".to_string());
    }
    let valid = quote.0 == membership.0
        && quote.1 == provider_id
        && membership.1 == provider_id
        && quote.2 == node_id
        && membership.2 == node_id
        && quote.3 == "QuoteSnapshot"
        && membership.3 == "UniverseMembership"
        && quote.4 == "running"
        && membership.4 == "running"
        && quote.5 == "staging"
        && membership.5 == "staging";
    if valid {
        Ok(())
    } else {
        Err("generation_pair_not_promotable".to_string())
    }
}

fn generation_instrument_ids(
    tx: &Transaction<'_>,
    table: &str,
    generation_id: &str,
) -> Result<Vec<String>, String> {
    let sql = match table {
        "market_quote_snapshots" => "SELECT instrument_id FROM market_quote_snapshots WHERE generation_id=?1 ORDER BY instrument_id",
        "market_universe_memberships" => "SELECT instrument_id FROM market_universe_memberships WHERE generation_id=?1 ORDER BY instrument_id",
        _ => return Err("unsupported_generation_table".to_string()),
    };
    let mut statement = tx.prepare(sql).map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(params![generation_id], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    Ok(rows)
}

fn range_matches(value: Option<f64>, range: &NumericRange) -> bool {
    if range.min.is_none() && range.max.is_none() {
        return true;
    }
    let Some(value) = value else {
        return false;
    };
    range.min.is_none_or(|min| value >= min) && range.max.is_none_or(|max| value <= max)
}

fn compare_rows(
    a: &MarketScreenRow,
    b: &MarketScreenRow,
    field: &str,
    descending: bool,
) -> Ordering {
    let values = match field {
        "price" => (a.price, b.price),
        "turnoverRate" => (a.turnover_rate, b.turnover_rate),
        "amount" => (a.amount, b.amount),
        "pe" => (a.pe.value, b.pe.value),
        "pb" => (a.pb.value, b.pb.value),
        "marketCap" => (a.market_cap, b.market_cap),
        "floatMarketCap" => (a.float_market_cap, b.float_market_cap),
        "symbol" => {
            let order = a.symbol.cmp(&b.symbol);
            return if descending { order.reverse() } else { order };
        }
        _ => (a.change_percent, b.change_percent),
    };
    match values {
        (Some(left), Some(right)) => {
            let order = left.partial_cmp(&right).unwrap_or(Ordering::Equal);
            if descending {
                order.reverse()
            } else {
                order
            }
        }
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    }
}

pub(crate) fn freshness_at(source_updated_at: Option<&str>, fetched_at: &str) -> String {
    let base = source_updated_at
        .and_then(|value| value.parse::<u64>().ok())
        .or_else(|| fetched_at.parse::<u64>().ok())
        .unwrap_or_default();
    let age = now_millis().saturating_sub(base);
    if age <= FRESH_MAX_AGE_MS {
        "Fresh"
    } else if age <= AGING_MAX_AGE_MS {
        "Aging"
    } else {
        "Stale"
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn parses_bj_row_and_keeps_provider_identity_separate() {
        let rows = parse_page_rows(r#"[{"symbol":"bj920288","code":"920288","name":"华大","trade":"28.51","settlement":"12.57","pricechange":15.94,"changepercent":126.81,"volume":10,"amount":20,"turnoverratio":3.2,"per":-2.0,"pb":2.4,"mktcap":207780.88,"nmc":50975.88}]"#, "1").unwrap();
        assert_eq!(rows[0].screen.instrument_id, "CN:BJ:920288");
        assert_eq!(rows[0].provider_instrument_key, "bj920288");
        assert_eq!(rows[0].screen.pe.status, "negative");
        assert_eq!(rows[0].screen.market_cap, Some(2_077_808_800.0));
    }

    #[test]
    fn code_hash_is_order_independent() {
        assert_eq!(
            code_set_hash(vec!["b".into(), "a".into()]),
            code_set_hash(vec!["a".into(), "b".into()])
        );
    }

    #[test]
    fn rejects_http_200_shape_changes() {
        let error = parse_page_rows(r#"[{"symbol":"sh600000","name":"bad"}]"#, "1").unwrap_err();
        assert_eq!(error.code, "SchemaMismatch");
    }

    #[test]
    fn freshness_falls_back_to_fetched_at() {
        let now = now_millis();
        assert_eq!(freshness_at(None, &now.to_string()), "Fresh");
        assert_eq!(freshness_at(None, &(now - 120_000).to_string()), "Aging");
        assert_eq!(freshness_at(None, &(now - 600_000).to_string()), "Stale");
    }

    #[test]
    fn selection_freeze_rejects_staging_and_corrupt_completed_generations() {
        let path = test_db_path("selection-freeze");
        let mut db = StorageDb::open(&path).unwrap();
        let rows = fixture_rows();
        let hash = code_set_hash(rows.iter().map(|r| r.screen.instrument_id.clone()));
        db.begin_market_generations("sync-1", "sina", "hs_a", "q-1", "m-1")
            .unwrap();
        assert!(db.selection_source_snapshot("q-1").is_err());
        db.promote_market_generations("sina", "hs_a", "q-1", "m-1", 2, 2, &hash, &rows)
            .unwrap();
        assert_eq!(db.selection_source_snapshot("q-1").unwrap().rows.len(), 2);
        db.connection
            .execute(
                "DELETE FROM market_quote_snapshots WHERE instrument_id=?",
                [&rows[0].screen.instrument_id],
            )
            .unwrap();
        assert_eq!(
            db.selection_source_snapshot("q-1").unwrap_err(),
            "snapshot_integrity_error"
        );
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn atomically_promotes_generation_pairs_and_supersedes_old_pair() {
        let path = test_db_path("generation-promotion");
        let mut db = StorageDb::open(&path).unwrap();
        let rows = fixture_rows();
        let hash = code_set_hash(rows.iter().map(|row| row.screen.instrument_id.clone()));

        db.begin_market_generations("sync-1", "sina", "hs_a", "q-1", "m-1")
            .unwrap();
        db.promote_market_generations("sina", "hs_a", "q-1", "m-1", 2, 2, &hash, &rows)
            .unwrap();
        db.begin_market_generations("sync-2", "sina", "hs_a", "q-2", "m-2")
            .unwrap();
        db.promote_market_generations("sina", "hs_a", "q-2", "m-2", 2, 2, &hash, &rows)
            .unwrap();

        let active: i64 = db.connection.query_row(
            "SELECT COUNT(*) FROM market_snapshot_generations WHERE provider_id='sina' AND node_id='hs_a' AND activation_state='active'",
            [],
            |row| row.get(0),
        ).unwrap();
        let superseded: i64 = db.connection.query_row(
            "SELECT COUNT(*) FROM market_snapshot_generations WHERE generation_id IN ('q-1','m-1') AND activation_state='superseded'",
            [],
            |row| row.get(0),
        ).unwrap();
        let summary = db
            .load_market_universe_summary("sina", "hs_a")
            .unwrap()
            .unwrap();
        assert_eq!(active, 2);
        assert_eq!(superseded, 2);
        assert_eq!(summary.quote_generation_id, "q-2");
        assert_eq!(summary.breadth.valid_quote_count, 2);
        assert_eq!(
            summary.breadth.advance_count
                + summary.breadth.decline_count
                + summary.breadth.flat_count,
            2
        );
        let duplicate_active = db.connection.execute(
            "INSERT INTO market_snapshot_generations(generation_id,sync_run_id,provider_id,node_id,generation_kind,sync_state,activation_state,started_at)
             VALUES('q-extra','sync-extra','sina','hs_a','QuoteSnapshot','complete','active','1')",
            [],
        );
        assert!(duplicate_active.is_err());
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn stable_sort_keeps_missing_values_last_and_uses_instrument_id_tie_breaker() {
        let mut rows = fixture_rows();
        rows[0].screen.change_percent = None;
        rows[1].screen.change_percent = Some(1.0);
        rows.sort_by(|a, b| {
            let order = compare_rows(&a.screen, &b.screen, "changePercent", true);
            if order == Ordering::Equal {
                a.screen.instrument_id.cmp(&b.screen.instrument_id)
            } else {
                order
            }
        });
        assert_eq!(rows[0].screen.instrument_id, "CN:SZ:000001");
        assert_eq!(rows[1].screen.change_percent, None);
    }

    #[test]
    fn provider_mapping_cannot_be_reassigned_to_another_instrument() {
        let path = test_db_path("provider-mapping");
        let mut db = StorageDb::open(&path).unwrap();
        let rows = fixture_rows();
        let hash = code_set_hash(rows.iter().map(|row| row.screen.instrument_id.clone()));
        db.begin_market_generations("sync-1", "sina", "hs_a", "q-1", "m-1")
            .unwrap();
        db.promote_market_generations("sina", "hs_a", "q-1", "m-1", 2, 2, &hash, &rows)
            .unwrap();

        let mut conflicting = rows[0].clone();
        conflicting.screen.instrument_id = "CN:SZ:000001".to_string();
        conflicting.screen.market = "SZ".to_string();
        conflicting.screen.symbol = "000001".to_string();
        let conflict_hash = code_set_hash([conflicting.screen.instrument_id.clone()]);
        db.begin_market_generations("sync-2", "sina", "sh_a", "q-2", "m-2")
            .unwrap();
        let error = db
            .promote_market_generations(
                "sina",
                "sh_a",
                "q-2",
                "m-2",
                1,
                1,
                &conflict_hash,
                &[conflicting],
            )
            .unwrap_err();
        assert!(error.contains("provider_mapping_conflict"));
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn interrupted_generations_recover_without_an_active_snapshot() {
        let path = test_db_path("recovery");
        {
            let mut db = StorageDb::open(&path).unwrap();
            db.begin_market_generations("sync-1", "sina", "hs_a", "q-1", "m-1")
                .unwrap();
            db.mark_market_generations_cancelling("sync-1").unwrap();
            let rows = fixture_rows();
            let hash = code_set_hash(rows.iter().map(|row| row.screen.instrument_id.clone()));
            assert_eq!(
                db.promote_market_generations("sina", "hs_a", "q-1", "m-1", 2, 2, &hash, &rows)
                    .unwrap_err(),
                "generation_cancelled"
            );
        }
        let db = StorageDb::open(&path).unwrap();
        let failed: i64 = db.connection.query_row(
            "SELECT COUNT(*) FROM market_snapshot_generations WHERE sync_run_id='sync-1' AND sync_state='failed' AND activation_state='neverActive' AND error_code='IncompleteSnapshot'",
            [],
            |row| row.get(0),
        ).unwrap();
        assert_eq!(failed, 2);
        assert!(db
            .load_market_universe_summary("sina", "hs_a")
            .unwrap()
            .is_none());
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn remote_page_cache_preserves_best_effort_metadata() {
        let path = test_db_path("remote-cache");
        let mut db = StorageDb::open(&path).unwrap();
        let response = MarketPageResponse {
            rows: fixture_rows().into_iter().map(|row| row.screen).collect(),
            fetched_at: now_stamp(),
            source_count: 2,
            page: 1,
            page_size: 50,
            cache_key: "sina:hs_a:changePercent:desc:1:50".to_string(),
            consistency: "bestEffort".to_string(),
            cached: false,
        };
        db.save_market_page_cache(&response).unwrap();
        let cached = db
            .load_market_page_cache(&response.cache_key, PAGE_CACHE_TTL_MS)
            .unwrap()
            .unwrap();
        assert!(cached.cached);
        assert_eq!(cached.consistency, "bestEffort");
        assert_eq!(cached.source_count, 2);
        assert_eq!(cached.cache_key, response.cache_key);
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn watchlist_rejects_duplicates_only_within_the_same_lane() {
        let path = test_db_path("watchlist");
        let mut db = StorageDb::open(&path).unwrap();
        let rows = fixture_rows();
        let hash = code_set_hash(rows.iter().map(|row| row.screen.instrument_id.clone()));
        db.begin_market_generations("sync-1", "sina", "hs_a", "q-1", "m-1")
            .unwrap();
        db.promote_market_generations("sina", "hs_a", "q-1", "m-1", 2, 2, &hash, &rows)
            .unwrap();
        for lane in ["lane-1", "lane-2"] {
            db.connection.execute(
                "INSERT INTO stock_lanes(id,name,sort_order,created_at,updated_at,row_version) VALUES(?1,?1,0,'1','1',1)",
                params![lane],
            ).unwrap();
        }
        let instrument_id = &rows[0].screen.instrument_id;
        db.add_market_stock_to_lane("lane-1", instrument_id)
            .unwrap();
        assert_eq!(
            db.add_market_stock_to_lane("lane-1", instrument_id)
                .unwrap_err(),
            "duplicate_instrument_in_lane"
        );
        assert!(db.add_market_stock_to_lane("lane-2", instrument_id).is_ok());
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn stock_card_backfill_excludes_etfs_and_keeps_a_shares() {
        let path = test_db_path("card-backfill");
        let db = StorageDb::open(&path).unwrap();
        db.connection.execute(
            "INSERT INTO stock_lanes(id,name,sort_order,created_at,updated_at,row_version) VALUES('lane','lane',0,'1','1',1)",
            [],
        ).unwrap();
        for (id, market, symbol) in [("stock", "SH", "600519"), ("etf", "SH", "510300")] {
            db.connection.execute(
                "INSERT INTO stock_cards(id,lane_id,market,symbol,name,planned_buy_price,planned_sell_price,pinned,sort_order,created_at,updated_at,row_version)
                 VALUES(?1,'lane',?2,?3,?3,NULL,NULL,0,0,'1','1',1)",
                params![id, market, symbol],
            ).unwrap();
        }
        normalize_stock_card_instrument_ids(&db.connection).unwrap();
        let stock: Option<String> = db
            .connection
            .query_row(
                "SELECT instrument_id FROM stock_cards WHERE id='stock'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let etf: Option<String> = db
            .connection
            .query_row(
                "SELECT instrument_id FROM stock_cards WHERE id='etf'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(stock.as_deref(), Some("CN:SH:600519"));
        assert_eq!(etf, None);
        drop(db);
        let _ = std::fs::remove_file(path);
    }

    fn fixture_rows() -> Vec<ParsedPageRow> {
        parse_page_rows(
            r#"[
                {"symbol":"sh600000","code":"600000","name":"浦发银行","trade":"10","settlement":"9.9","pricechange":"0.1","changepercent":"1","volume":"10","amount":"100","turnoverratio":"1","per":"6","pb":"0.7","mktcap":"10","nmc":"9"},
                {"symbol":"sz000001","code":"000001","name":"平安银行","trade":"11","settlement":"11.1","pricechange":"-0.1","changepercent":"-1","volume":"20","amount":"220","turnoverratio":"2","per":"7","pb":"0.8","mktcap":"11","nmc":"10"}
            ]"#,
            &now_stamp(),
        ).unwrap()
    }

    fn test_db_path(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "stock-watch-market-{label}-{}.sqlite3",
            next_id("test")
        ))
    }
}
