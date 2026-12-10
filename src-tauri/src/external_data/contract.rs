use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const BASE: &str = "/api/v1";
pub const CONTRACT: &str = "1.0.0";

#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize, JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Board,
    Quotes,
    Plans,
    AlertRules,
    AlertEvents,
    Positions,
    Technical,
    ReportIndex,
    ReportBody,
    Runtime,
}

pub const SCOPES: &[Scope] = &[
    Scope::Board,
    Scope::Quotes,
    Scope::Plans,
    Scope::AlertRules,
    Scope::AlertEvents,
    Scope::Positions,
    Scope::Technical,
    Scope::ReportIndex,
    Scope::ReportBody,
    Scope::Runtime,
];

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Validity {
    Current,
    Stale,
    Unavailable,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum QuoteStatus {
    Ok,
    Stale,
    Error,
    NotFound,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    pub market: String,
    pub symbol: String,
    pub name: String,
    pub quote_provider_id: String,
    pub price: Option<f64>,
    pub change_amount: Option<f64>,
    pub change_percent: Option<f64>,
    pub previous_close: Option<f64>,
    pub open: Option<f64>,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub volume: Option<f64>,
    pub turnover_amount: Option<f64>,
    pub updated_at: String,
    pub currency: Option<String>,
    pub trading_date: Option<String>,
    pub trading_time: Option<String>,
    pub status: QuoteStatus,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublishedQuote {
    pub quote: Quote,
    pub cached_at: Option<String>,
    pub published_at: Option<String>,
    pub validity: Validity,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Lane {
    pub id: String,
    pub name: String,
    pub sort_order: i64,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub id: String,
    pub lane_id: String,
    pub market: String,
    pub symbol: String,
    pub name: Option<String>,
    pub instrument_id: Option<String>,
    pub sort_order: i64,
    pub is_pinned: bool,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub stock_card_id: String,
    pub planned_buy_price: Option<f64>,
    pub planned_sell_price: Option<f64>,
    pub planned_buy_quantity: Option<String>,
    pub planned_sell_quantity: Option<String>,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PriceRuleSettings {
    pub notifications_enabled: bool,
    pub notify_near_buy_enabled: bool,
    pub notify_near_sell_enabled: bool,
    pub near_price_threshold: f64,
    pub notification_cooldown_ms: i64,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PriceCondition {
    pub stock_card_id: String,
    pub alert_kind: String,
    pub target_price: f64,
    pub last_state: String,
    pub last_entered_at: Option<String>,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalRule {
    pub id: String,
    pub stock_card_id: String,
    pub enabled: bool,
    pub revision_id: String,
    pub revision_number: i64,
    pub interval: String,
    pub condition: Value,
    pub match_state: String,
    pub evaluation_status: String,
    pub last_evaluated_bar_time: Option<String>,
    pub technical_rules_version: String,
    pub alert_evaluator_contract_version: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PriceEvent {
    pub id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub alert_kind: String,
    pub target_price: f64,
    pub current_price: f64,
    pub notified_at: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalEvent {
    pub id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub subscription_id: String,
    pub revision_id: String,
    pub interval: String,
    pub condition: Value,
    pub evidence: Value,
    pub message_code: String,
    pub message_params: Value,
    pub evaluation_mode: String,
    pub completed_bar_time: String,
    pub triggered_at: String,
    pub notification_status: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Position {
    pub stock_card_id: String,
    pub has_transactions: bool,
    pub is_closed: bool,
    pub position_quantity: String,
    pub remaining_cost: String,
    pub average_cost: Option<String>,
    pub realized_profit: String,
    pub total_buy_amount: String,
    pub total_sell_amount: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PositionProfit {
    pub stock_card_id: String,
    pub currency: String,
    pub unrealized_profit: Option<f64>,
    pub cumulative_profit: Option<f64>,
    pub quote_updated_at: Option<String>,
    pub validity: Validity,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProfitTotal {
    pub currency: String,
    pub cents: Option<String>,
    pub validity: Validity,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalResult {
    pub market: String,
    pub symbol: String,
    pub status: String,
    pub version: u32,
    pub rules_version: String,
    pub interval: String,
    pub chart_provider_id: String,
    pub source_fingerprint: String,
    pub point_count: usize,
    pub first_point_time: Option<String>,
    pub last_point_time: Option<String>,
    pub current_close: Option<f64>,
    pub moving_averages: Value,
    pub macd: Value,
    pub rsi14: Value,
    pub atr14: Value,
    pub volume: Value,
    pub short_trend: Value,
    pub medium_trend: Value,
    pub market_structure: Value,
    pub supports: Value,
    pub resistances: Value,
    pub patterns: Value,
    pub warnings: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublishedTechnical {
    pub result: TechnicalResult,
    pub published_at: String,
    pub validity: Validity,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct MarketSession {
    pub market: String,
    pub symbol: String,
    pub trading: Option<bool>,
    pub observed_at: String,
    pub validity: Validity,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct InstrumentStatus {
    pub market: String,
    pub symbol: String,
    pub provider_id: String,
    pub trading_status: String,
    pub source_updated_at: Option<String>,
    pub fetched_at: String,
    pub freshness: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Refresh {
    pub requested_quote_provider_id: String,
    pub effective_quote_provider_id: String,
    pub requested: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub started_at: String,
    pub finished_at: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProducerStatus {
    pub online: bool,
    pub last_heartbeat_at: Option<String>,
    pub state: Option<ProducerState>,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ProducerState {
    Loading,
    Ready,
    Error,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Runtime {
    pub app_version: String,
    pub producer: ProducerStatus,
    pub quote_provider_id: Option<String>,
    pub auto_refresh_mode: Option<String>,
    pub auto_refresh_active: Option<bool>,
    pub last_refresh: Option<Refresh>,
    pub stale_after_ms: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSync {
    pub provider_id: String,
    pub node_id: String,
    pub sync_state: String,
    pub updated_at: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReportKind {
    StockAi,
    TechnicalAi,
    Research,
}

impl ReportKind {
    pub fn path(self) -> &'static str {
        match self {
            Self::StockAi => "stock_ai",
            Self::TechnicalAi => "technical_ai",
            Self::Research => "research",
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReportIndex {
    pub id: String,
    pub kind: ReportKind,
    pub stock_card_id: Option<String>,
    pub created_at: String,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub id: String,
    pub kind: ReportKind,
    pub result: ReportResult,
}

#[derive(Serialize, JsonSchema)]
#[serde(tag = "format", content = "body", rename_all = "snake_case")]
pub enum ReportResult {
    Markdown(String),
    Json(Value),
}

#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
#[serde(tag = "dataset", content = "data", rename_all = "snake_case")]
pub enum Row {
    Lanes(Lane),
    Cards(Card),
    Plans(Plan),
    Quotes(PublishedQuote),
    MarketSessions(MarketSession),
    InstrumentStatuses(InstrumentStatus),
    PriceRules(PriceRuleSettings),
    PriceConditions(PriceCondition),
    TechnicalRules(TechnicalRule),
    PriceEvents(PriceEvent),
    TechnicalEvents(TechnicalEvent),
    Positions(Position),
    PositionProfits(PositionProfit),
    ProfitTotals(ProfitTotal),
    TechnicalResults(Box<PublishedTechnical>),
    Reports(ReportIndex),
    Runtime(Runtime),
    ProviderSync(ProviderSync),
}

impl Row {
    pub fn scope(&self) -> Scope {
        match self {
            Self::Lanes(_) | Self::Cards(_) => Scope::Board,
            Self::Plans(_) => Scope::Plans,
            Self::Quotes(_) | Self::MarketSessions(_) | Self::InstrumentStatuses(_) => {
                Scope::Quotes
            }
            Self::PriceRules(_) | Self::PriceConditions(_) | Self::TechnicalRules(_) => {
                Scope::AlertRules
            }
            Self::PriceEvents(_) | Self::TechnicalEvents(_) => Scope::AlertEvents,
            Self::Positions(_) | Self::PositionProfits(_) | Self::ProfitTotals(_) => {
                Scope::Positions
            }
            Self::TechnicalResults(_) => Scope::Technical,
            Self::Reports(_) => Scope::ReportIndex,
            Self::Runtime(_) | Self::ProviderSync(_) => Scope::Runtime,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub key: String,
    pub record: Row,
}

#[derive(Clone, Debug, Serialize, JsonSchema)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Change {
    Upsert { record: std::sync::Arc<Record> },
    Delete { key: String },
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Delta {
    pub cursor: String,
    pub change: Change,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub cursor: String,
    pub generated_at: String,
    pub next_page: Option<String>,
    pub records: Vec<std::sync::Arc<Record>>,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    pub cursor: String,
    pub has_more: bool,
    pub events: Vec<Delta>,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub alive: bool,
    pub ready: bool,
    pub projection_current: bool,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    pub service_id: &'static str,
    pub protocol_version: u32,
    pub contract_version: &'static str,
    pub scopes: Vec<Scope>,
    pub transports: [&'static str; 2],
    pub replay_seconds: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Unauthorized,
    Forbidden,
    InvalidRequest,
    MethodNotAllowed,
    NotFound,
    ResyncRequired,
    Unavailable,
    Capacity,
    ResponseTooLarge,
}

#[derive(Serialize, JsonSchema)]
pub struct ErrorBody {
    pub code: ErrorCode,
}

#[derive(Serialize, JsonSchema)]
pub struct StreamReset {
    pub code: ErrorCode,
}

pub const SERVICE_ID: &str = "guanyan-desk.external-data";
