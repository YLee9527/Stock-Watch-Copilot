use crate::market_intelligence::MarketScreenRow;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SnapshotMode {
    Close,
    Evening,
    Intraday,
    Unverified,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Board {
    Main,
    Growth,
    Star,
    Beijing,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum RiskState {
    Checked,
    Unknown,
    Excluded,
    NotApplicable,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RiskCheck {
    pub item: String,
    pub state: RiskState,
    pub source: Option<String>,
    pub checked_at_ms: Option<i64>,
    pub valid_until_ms: Option<i64>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Instrument {
    pub quote: MarketScreenRow,
    pub board: Option<Board>,
    pub listed_trading_days: Option<u32>,
    pub industry: Option<String>,
    pub industry_version: Option<String>,
    pub quote_date: Option<String>,
    pub risks: Vec<RiskCheck>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FrozenUniverse {
    pub version: u32,
    pub provider_id: String,
    pub node_id: String,
    pub quote_generation_id: String,
    pub membership_generation_id: String,
    pub market_date: Option<String>,
    pub information_cutoff_ms: i64,
    pub captured_at_ms: i64,
    pub mode: SnapshotMode,
    pub complete: bool,
    pub completed_session: bool,
    pub calendar_verified: bool,
    pub license_verified: bool,
    pub rows: Vec<Instrument>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum Field {
    Price,
    ChangePercent,
    Amount,
    TurnoverRate,
    MarketCap,
    FloatMarketCap,
    Pe,
    Pb,
}

impl Field {
    pub fn value(self, row: &MarketScreenRow) -> Option<f64> {
        let value = match self {
            Self::Price => row.price,
            Self::ChangePercent => row.change_percent,
            Self::Amount => row.amount,
            Self::TurnoverRate => row.turnover_rate,
            Self::MarketCap => row.market_cap,
            Self::FloatMarketCap => row.float_market_cap,
            Self::Pe => {
                if matches!(row.pe.status.as_str(), "valid" | "negative") {
                    row.pe.value
                } else {
                    None
                }
            }
            Self::Pb => {
                if matches!(row.pb.status.as_str(), "valid" | "negative") {
                    row.pb.value
                } else {
                    None
                }
            }
        };
        value.filter(|n| n.is_finite())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ConditionOrigin {
    User,
    Template,
    Model,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Condition {
    pub field: Field,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub origin: ConditionOrigin,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SelectionRequest {
    pub strategy_id: String,
    pub strategy_version: String,
    pub boards: Vec<Board>,
    pub conditions: Vec<Condition>,
    pub sort_by: Field,
    pub descending: bool,
    pub confirmed: bool,
    pub preview: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draft: Option<ConditionDraft>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConditionDraft {
    pub version: String,
    pub draft_id: String,
    pub request_text: String,
    pub model: String,
    pub created_at_ms: i64,
    pub parsed: ParsedDraft,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ParsedDraft {
    pub conditions: Vec<ProposedCondition>,
    pub boards: Vec<Board>,
    pub scope_explanation: String,
    pub segments: Vec<DraftSegment>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProposedCondition {
    pub field: Field,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub unit: ConditionUnit,
    pub definition: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ConditionUnit {
    Cny,
    Percent,
    Ratio,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SegmentState {
    Supported,
    Unsupported,
    Clarification,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftSegment {
    pub text: String,
    pub state: SegmentState,
    pub supports: Vec<usize>,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum RuleState {
    Matching,
    Unmatched,
    InsufficientData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleResult {
    pub field: Field,
    pub value: Option<f64>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub state: RuleState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub instrument_id: String,
    pub name: String,
    pub market: String,
    pub symbol: String,
    pub industry: Option<String>,
    pub rules: Vec<RuleResult>,
    pub rule_state: RuleState,
    pub risk_state: RiskState,
    pub risks: Vec<RiskCheck>,
    pub reasons: Vec<String>,
    pub formal: bool,
    pub preview_eligible: bool,
    pub evidence_state: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    pub universe: usize,
    pub identity_eligible: usize,
    pub computable: usize,
    pub risk_checked: usize,
    pub matching: usize,
    pub preview_matching: usize,
    pub primary_exclusions: BTreeMap<String, usize>,
    pub missing_by_industry: BTreeMap<String, usize>,
    pub missing_by_market: BTreeMap<String, usize>,
    pub missing_by_size: BTreeMap<String, usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionResult {
    pub engine_version: String,
    pub formal_ready: bool,
    pub blockers: Vec<String>,
    pub coverage: Coverage,
    pub candidates: Vec<Candidate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrategyStatus {
    pub id: String,
    pub name: String,
    pub version: String,
    pub locked: bool,
    pub dependencies: Vec<String>,
}
