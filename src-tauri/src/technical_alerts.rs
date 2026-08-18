use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::storage::{AppStorage, StorageDb};

const SCHEMA_VERSION: &str = "012_technical_alerts_and_review";
const RELIABILITY_SCHEMA_VERSION: &str = "013_reliability_performance";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalAlertRevisionPayload {
    pub id: String,
    pub subscription_id: String,
    pub revision_number: i64,
    pub interval: String,
    pub condition: serde_json::Value,
    pub technical_rules_version: String,
    pub alert_evaluator_contract_version: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalAlertSubscriptionPayload {
    pub id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub enabled: bool,
    pub current_revision_id: String,
    pub current_revision: TechnicalAlertRevisionPayload,
    pub match_state: String,
    pub evaluation_status: String,
    pub signature_version: String,
    pub condition_signature: String,
    pub market_calendar_version: Option<String>,
    pub last_evaluation_attempt_at: Option<String>,
    pub consecutive_failures: i64,
    pub last_evaluation_error_code: Option<String>,
    pub last_evaluation_error_message: Option<String>,
    pub next_evaluation_at: Option<String>,
    pub last_evaluated_bar_time: Option<String>,
    pub last_triggered_at: Option<String>,
    pub last_notified_at: Option<String>,
    pub recovery_gap_from: Option<String>,
    pub recovery_gap_to: Option<String>,
    pub recovery_gap_reason: Option<String>,
    pub recovery_gap_provider_id: Option<String>,
    pub recovery_gap_first_detected_at: Option<String>,
    pub recovery_gap_last_attempted_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchTechnicalAlertRevisionRequest {
    pub subscription_id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub enabled: bool,
    pub expected_current_revision_id: Option<String>,
    pub revision: TechnicalAlertRevisionPayload,
    pub baseline_match_state: String,
    pub baseline_bar_time: String,
    pub signature_version: String,
    pub condition_signature: String,
    pub market_calendar_version: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalAlertEventPayload {
    pub id: String,
    pub idempotency_key: String,
    pub subscription_id: String,
    pub revision_id: String,
    pub stock_card_id: String,
    pub market: String,
    pub symbol: String,
    pub interval: String,
    pub condition_match_key: String,
    pub condition: serde_json::Value,
    pub technical_rules_version: String,
    pub alert_evaluator_contract_version: String,
    pub market_calendar_version: Option<String>,
    pub completed_bar_time: String,
    pub evidence: serde_json::Value,
    pub message_code: String,
    pub message_params: serde_json::Value,
    pub evaluation_mode: String,
    pub notification_status: String,
    pub notification_error: Option<String>,
    pub triggered_at: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyTechnicalAlertEvaluationRequest {
    pub subscription_id: String,
    pub expected_revision_id: String,
    pub match_state: String,
    pub last_evaluated_bar_time: Option<String>,
    pub last_triggered_at: Option<String>,
    pub recovery_gap_from: Option<String>,
    pub recovery_gap_to: Option<String>,
    pub recovery_gap_reason: Option<String>,
    pub recovery_gap_provider_id: Option<String>,
    pub recovery_gap_first_detected_at: Option<String>,
    pub recovery_gap_last_attempted_at: Option<String>,
    pub market_calendar_version: Option<String>,
    pub events: Vec<TechnicalAlertEventPayload>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordTechnicalAlertEvaluationFailureRequest {
    pub subscription_id: String,
    pub expected_revision_id: String,
    pub status: String,
    pub error_code: String,
    pub error_message: String,
    pub attempted_at: String,
    pub consecutive_failures: i64,
    pub next_evaluation_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartDisplayPreferencesPayload {
    pub stock_card_id: String,
    pub interval: String,
    pub ma5: bool,
    pub ma10: bool,
    pub ma20: bool,
    pub ma60: bool,
    pub price_levels: bool,
    pub planned_prices: bool,
    pub include_far_planned_prices: bool,
    pub volume: bool,
    pub macd: bool,
    pub rsi: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockReviewNotePayload {
    pub id: String,
    pub stock_card_id: String,
    pub content: String,
    pub tags: Vec<String>,
    pub occurred_at: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTimelineItemPayload {
    pub stock_card_id: String,
    pub source_type: String,
    pub source_id: String,
    pub source_rank: i64,
    pub occurred_at: String,
    pub title_code: String,
    pub title_params: serde_json::Value,
    pub detail_code: String,
    pub detail_params: serde_json::Value,
    pub payload_json: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTimelineCursorPayload {
    pub occurred_at: String,
    pub source_rank: i64,
    pub source_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTimelinePagePayload {
    pub items: Vec<StockTimelineItemPayload>,
    pub next_cursor: Option<StockTimelineCursorPayload>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanPriceUpdateRequest {
    pub stock_card_id: String,
    pub planned_buy_price: Option<f64>,
    pub planned_sell_price: Option<f64>,
    pub updated_at: String,
    pub audit_event_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanPriceUpdateResult {
    pub changed: bool,
    pub updated_at: String,
    pub row_version: i64,
}

pub(crate) fn apply_schema(connection: &mut Connection) -> Result<(), String> {
    let applied = connection
        .query_row(
            "SELECT 1 FROM schema_migrations WHERE version = ?1",
            params![SCHEMA_VERSION],
            |_| Ok(()),
        )
        .optional()
        .map_err(|error| format!("failed to check technical alert migration: {error}"))?
        .is_some();
    if applied {
        return apply_reliability_schema(connection);
    }
    let tx = connection
        .transaction()
        .map_err(|error| format!("failed to start technical alert migration: {error}"))?;
    tx.execute_batch(
        "
        CREATE TABLE technical_alert_subscriptions (
            id TEXT PRIMARY KEY,
            stock_card_id TEXT NOT NULL,
            market TEXT NOT NULL,
            symbol TEXT NOT NULL,
            enabled INTEGER NOT NULL,
            current_revision_id TEXT NOT NULL,
            match_state TEXT NOT NULL,
            evaluation_status TEXT NOT NULL,
            last_evaluated_bar_time TEXT,
            last_triggered_at TEXT,
            last_notified_at TEXT,
            recovery_gap_from TEXT,
            recovery_gap_to TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX idx_technical_alert_subscriptions_card
            ON technical_alert_subscriptions(stock_card_id, enabled);

        CREATE TABLE technical_alert_subscription_revisions (
            id TEXT PRIMARY KEY,
            subscription_id TEXT NOT NULL,
            revision_number INTEGER NOT NULL,
            interval TEXT NOT NULL,
            condition_json TEXT NOT NULL,
            technical_rules_version TEXT NOT NULL,
            alert_evaluator_contract_version TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE(subscription_id, revision_number)
        );
        CREATE INDEX idx_technical_alert_revisions_subscription
            ON technical_alert_subscription_revisions(subscription_id, revision_number DESC);

        CREATE TABLE technical_alert_events (
            id TEXT PRIMARY KEY,
            idempotency_key TEXT NOT NULL UNIQUE,
            subscription_id TEXT NOT NULL,
            revision_id TEXT NOT NULL,
            stock_card_id TEXT NOT NULL,
            market TEXT NOT NULL,
            symbol TEXT NOT NULL,
            interval TEXT NOT NULL,
            condition_match_key TEXT NOT NULL,
            condition_json TEXT NOT NULL,
            technical_rules_version TEXT NOT NULL,
            alert_evaluator_contract_version TEXT NOT NULL,
            completed_bar_time TEXT NOT NULL,
            evidence_json TEXT NOT NULL,
            message_code TEXT NOT NULL,
            message_params_json TEXT NOT NULL,
            evaluation_mode TEXT NOT NULL,
            notification_status TEXT NOT NULL,
            notification_error TEXT,
            triggered_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX idx_technical_alert_events_card_time
            ON technical_alert_events(stock_card_id, triggered_at DESC);

        CREATE TABLE stock_review_entries (
            id TEXT PRIMARY KEY,
            stock_card_id TEXT NOT NULL,
            entry_kind TEXT NOT NULL,
            content TEXT NOT NULL,
            tags_json TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            occurred_at TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX idx_stock_review_entries_card_time
            ON stock_review_entries(stock_card_id, occurred_at DESC);

        CREATE TABLE chart_display_preferences (
            stock_card_id TEXT NOT NULL,
            interval TEXT NOT NULL,
            ma5 INTEGER NOT NULL,
            ma10 INTEGER NOT NULL,
            ma20 INTEGER NOT NULL,
            ma60 INTEGER NOT NULL,
            price_levels INTEGER NOT NULL,
            planned_prices INTEGER NOT NULL,
            volume INTEGER NOT NULL,
            macd INTEGER NOT NULL,
            rsi INTEGER NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY(stock_card_id, interval)
        );
        ",
    )
    .map_err(|error| format!("failed to apply technical alert schema: {error}"))?;
    tx.execute(
        "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, ?2)",
        params![SCHEMA_VERSION, now_iso()],
    )
    .map_err(|error| format!("failed to record technical alert migration: {error}"))?;
    tx.commit()
        .map_err(|error| format!("failed to commit technical alert migration: {error}"))?;
    apply_reliability_schema(connection)
}

fn apply_reliability_schema(connection: &mut Connection) -> Result<(), String> {
    let applied = connection.query_row(
        "SELECT 1 FROM schema_migrations WHERE version=?1",
        params![RELIABILITY_SCHEMA_VERSION],
        |_| Ok(()),
    ).optional().map_err(|error| error.to_string())?.is_some();
    if applied { return Ok(()); }
    let tx = connection.transaction().map_err(|error| format!("failed to start reliability migration: {error}"))?;
    tx.execute_batch(
        "ALTER TABLE technical_alert_subscriptions ADD COLUMN signature_version TEXT NOT NULL DEFAULT 'technical-condition-signature-v1';
         ALTER TABLE technical_alert_subscriptions ADD COLUMN condition_signature TEXT NOT NULL DEFAULT '';
         ALTER TABLE technical_alert_subscriptions ADD COLUMN market_calendar_version TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN last_evaluation_attempt_at TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN consecutive_failures INTEGER NOT NULL DEFAULT 0;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN last_evaluation_error_code TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN last_evaluation_error_message TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN next_evaluation_at TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN recovery_gap_reason TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN recovery_gap_provider_id TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN recovery_gap_first_detected_at TEXT;
         ALTER TABLE technical_alert_subscriptions ADD COLUMN recovery_gap_last_attempted_at TEXT;
         ALTER TABLE technical_alert_events ADD COLUMN market_calendar_version TEXT;
         ALTER TABLE chart_display_preferences ADD COLUMN include_far_planned_prices INTEGER NOT NULL DEFAULT 0;
         CREATE INDEX idx_technical_alert_subscription_signature ON technical_alert_subscriptions(stock_card_id,signature_version,condition_signature);
         CREATE INDEX idx_technical_alert_events_card_cursor ON technical_alert_events(stock_card_id,triggered_at DESC,id DESC);
         CREATE INDEX idx_stock_review_entries_card_cursor ON stock_review_entries(stock_card_id,occurred_at DESC,id DESC);
         CREATE TABLE technical_notification_outbox(
           event_id TEXT PRIMARY KEY,
           subscription_id TEXT NOT NULL,
           status TEXT NOT NULL,
           attempt_count INTEGER NOT NULL DEFAULT 0,
           next_attempt_at TEXT NOT NULL,
           lease_until TEXT,
           last_error TEXT,
           created_at TEXT NOT NULL,
           updated_at TEXT NOT NULL
         );
         CREATE INDEX idx_technical_notification_outbox_due ON technical_notification_outbox(status,next_attempt_at);"
    ).map_err(|error| format!("failed to apply reliability schema: {error}"))?;
    for table in ["stock_lanes", "stock_cards"] {
        let exists = tx.query_row("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",params![table],|_|Ok(())).optional().map_err(|error| error.to_string())?.is_some();
        if exists {
            tx.execute(&format!("ALTER TABLE {table} ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1"),[]).map_err(|error| format!("failed to add {table} row version: {error}"))?;
        }
    }
    for (table, index, columns) in [
        ("stock_trades", "idx_stock_trades_timeline_cursor", "stock_card_id,executed_at DESC,id DESC"),
        ("alert_events", "idx_alert_events_timeline_cursor", "stock_card_id,created_at DESC,id DESC"),
        ("stock_analysis_reports", "idx_stock_analysis_timeline_cursor", "stock_card_id,status,analysis_completed_at DESC,id DESC"),
        ("technical_ai_reports", "idx_technical_ai_timeline_cursor", "stock_card_id,status,analysis_completed_at DESC,id DESC"),
    ] {
        let exists = tx.query_row("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",params![table],|_|Ok(())).optional().map_err(|error| error.to_string())?.is_some();
        if exists { tx.execute(&format!("CREATE INDEX IF NOT EXISTS {index} ON {table}({columns})"),[]).map_err(|error| error.to_string())?; }
    }

    let rows = {
        let mut statement = tx.prepare(
            "SELECT s.id,s.stock_card_id,s.market,s.symbol,r.interval,r.condition_json,r.technical_rules_version,r.alert_evaluator_contract_version
             FROM technical_alert_subscriptions s JOIN technical_alert_subscription_revisions r ON r.id=s.current_revision_id"
        ).map_err(|error| error.to_string())?;
        let mapped = statement.query_map([], |row| Ok((
            row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?, row.get::<_, String>(3)?,
            row.get::<_, String>(4)?, row.get::<_, String>(5)?, row.get::<_, String>(6)?, row.get::<_, String>(7)?
        ))).map_err(|error| error.to_string())?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?
    };
    for (id, card, market, symbol, interval, condition_json, rules, evaluator) in rows {
        let condition: serde_json::Value = serde_json::from_str(&condition_json).unwrap_or(serde_json::Value::Null);
        let signature = serde_json::to_string(&serde_json::json!({
            "stockCardId": card, "market": market, "symbol": symbol, "interval": interval,
            "condition": condition, "technicalRulesVersion": rules, "alertEvaluatorContractVersion": evaluator
        })).map_err(|error| error.to_string())?;
        tx.execute("UPDATE technical_alert_subscriptions SET condition_signature=?2 WHERE id=?1", params![id, signature])
            .map_err(|error| error.to_string())?;
    }
    tx.execute("INSERT INTO schema_migrations(version,applied_at) VALUES(?1,?2)", params![RELIABILITY_SCHEMA_VERSION, now_iso()])
        .map_err(|error| error.to_string())?;
    tx.commit().map_err(|error| format!("failed to commit reliability migration: {error}"))
}

impl StorageDb {
    fn load_technical_alert_subscriptions(
        &self,
        stock_card_id: Option<&str>,
        enabled_only: bool,
    ) -> Result<Vec<TechnicalAlertSubscriptionPayload>, String> {
        let mut sql = String::from(
            "SELECT s.id, s.stock_card_id, s.market, s.symbol, s.enabled, s.current_revision_id,
                    s.match_state, s.evaluation_status, s.last_evaluated_bar_time, s.last_triggered_at,
                    s.last_notified_at, s.recovery_gap_from, s.recovery_gap_to, s.created_at, s.updated_at,
                    r.revision_number, r.interval, r.condition_json, r.technical_rules_version,
                    r.alert_evaluator_contract_version, r.created_at,
                    s.signature_version,s.condition_signature,s.market_calendar_version,s.last_evaluation_attempt_at,
                    s.consecutive_failures,s.last_evaluation_error_code,s.last_evaluation_error_message,s.next_evaluation_at,
                    s.recovery_gap_reason,s.recovery_gap_provider_id,s.recovery_gap_first_detected_at,s.recovery_gap_last_attempted_at
             FROM technical_alert_subscriptions s
             JOIN technical_alert_subscription_revisions r ON r.id = s.current_revision_id WHERE 1=1",
        );
        if stock_card_id.is_some() {
            sql.push_str(" AND s.stock_card_id = ?1");
        }
        if enabled_only {
            sql.push_str(" AND s.enabled = 1");
        }
        sql.push_str(" ORDER BY s.created_at ASC");
        let mut statement = self
            .connection
            .prepare(&sql)
            .map_err(|error| format!("failed to prepare subscription load: {error}"))?;
        let map_row =
            |row: &rusqlite::Row<'_>| -> rusqlite::Result<TechnicalAlertSubscriptionPayload> {
                let condition_json: String = row.get(17)?;
                let id: String = row.get(0)?;
                let revision_id: String = row.get(5)?;
                Ok(TechnicalAlertSubscriptionPayload {
                    id: id.clone(),
                    stock_card_id: row.get(1)?,
                    market: row.get(2)?,
                    symbol: row.get(3)?,
                    enabled: row.get::<_, i64>(4)? != 0,
                    current_revision_id: revision_id.clone(),
                    match_state: row.get(6)?,
                    evaluation_status: row.get(7)?,
                    signature_version: row.get(21)?,
                    condition_signature: row.get(22)?,
                    market_calendar_version: row.get(23)?,
                    last_evaluation_attempt_at: row.get(24)?,
                    consecutive_failures: row.get(25)?,
                    last_evaluation_error_code: row.get(26)?,
                    last_evaluation_error_message: row.get(27)?,
                    next_evaluation_at: row.get(28)?,
                    last_evaluated_bar_time: row.get(8)?,
                    last_triggered_at: row.get(9)?,
                    last_notified_at: row.get(10)?,
                    recovery_gap_from: row.get(11)?,
                    recovery_gap_to: row.get(12)?,
                    recovery_gap_reason: row.get(29)?,
                    recovery_gap_provider_id: row.get(30)?,
                    recovery_gap_first_detected_at: row.get(31)?,
                    recovery_gap_last_attempted_at: row.get(32)?,
                    created_at: row.get(13)?,
                    updated_at: row.get(14)?,
                    current_revision: TechnicalAlertRevisionPayload {
                        id: revision_id,
                        subscription_id: id,
                        revision_number: row.get(15)?,
                        interval: row.get(16)?,
                        condition: serde_json::from_str(&condition_json)
                            .unwrap_or(serde_json::Value::Null),
                        technical_rules_version: row.get(18)?,
                        alert_evaluator_contract_version: row.get(19)?,
                        created_at: row.get(20)?,
                    },
                })
            };
        let rows = if let Some(card_id) = stock_card_id {
            statement.query_map(params![card_id], map_row)
        } else {
            statement.query_map([], map_row)
        }
        .map_err(|error| format!("failed to load subscriptions: {error}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read subscriptions: {error}"))
    }

    fn switch_technical_alert_revision(
        &mut self,
        request: SwitchTechnicalAlertRevisionRequest,
    ) -> Result<TechnicalAlertSubscriptionPayload, String> {
        validate_match_state(&request.baseline_match_state)?;
        if request.revision.subscription_id != request.subscription_id {
            return Err("revision subscriptionId mismatch".to_string());
        }
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start revision switch: {error}"))?;
        let existing: Option<String> = tx
            .query_row(
                "SELECT current_revision_id FROM technical_alert_subscriptions WHERE id = ?1",
                params![request.subscription_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| format!("failed to read current revision: {error}"))?;
        if existing != request.expected_current_revision_id {
            return Err("technical alert revision conflict".to_string());
        }
        let duplicate: Option<String> = tx.query_row(
            "SELECT id FROM technical_alert_subscriptions WHERE stock_card_id=?1 AND signature_version=?2 AND condition_signature=?3 AND id<>?4 LIMIT 1",
            params![request.stock_card_id,request.signature_version,request.condition_signature,request.subscription_id],
            |row| row.get(0),
        ).optional().map_err(|error| error.to_string())?;
        if let Some(id) = duplicate { return Err(format!("duplicate_subscription:{id}")); }
        let condition_json = serde_json::to_string(&request.revision.condition)
            .map_err(|error| error.to_string())?;
        tx.execute(
            "INSERT INTO technical_alert_subscription_revisions
             (id, subscription_id, revision_number, interval, condition_json, technical_rules_version, alert_evaluator_contract_version, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![request.revision.id, request.subscription_id, request.revision.revision_number,
                request.revision.interval, condition_json, request.revision.technical_rules_version,
                request.revision.alert_evaluator_contract_version, request.revision.created_at]
        ).map_err(|error| format!("failed to insert subscription revision: {error}"))?;
        if existing.is_some() {
            tx.execute(
                "UPDATE technical_alert_subscriptions SET enabled=?2, current_revision_id=?3, match_state=?4,
                 evaluation_status='ready', last_evaluated_bar_time=?5, recovery_gap_from=NULL, recovery_gap_to=NULL,
                 signature_version=?7,condition_signature=?8,market_calendar_version=?9,last_evaluation_attempt_at=?6,
                 consecutive_failures=0,last_evaluation_error_code=NULL,last_evaluation_error_message=NULL,next_evaluation_at=NULL,
                 recovery_gap_reason=NULL,recovery_gap_provider_id=NULL,recovery_gap_first_detected_at=NULL,recovery_gap_last_attempted_at=NULL,updated_at=?6 WHERE id=?1",
                params![request.subscription_id, bool_to_int(request.enabled), request.revision.id,
                    request.baseline_match_state, request.baseline_bar_time, request.updated_at,request.signature_version,
                    request.condition_signature,request.market_calendar_version]
            ).map_err(|error| format!("failed to switch subscription revision: {error}"))?;
        } else {
            tx.execute(
                "INSERT INTO technical_alert_subscriptions
                 (id, stock_card_id, market, symbol, enabled, current_revision_id, match_state, evaluation_status,
                  last_evaluated_bar_time, last_triggered_at, last_notified_at, recovery_gap_from, recovery_gap_to, created_at, updated_at,
                  signature_version,condition_signature,market_calendar_version,last_evaluation_attempt_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'ready', ?8, NULL, NULL, NULL, NULL, ?9, ?9, ?10, ?11, ?12, ?9)",
                params![request.subscription_id, request.stock_card_id, request.market, request.symbol,
                    bool_to_int(request.enabled), request.revision.id, request.baseline_match_state,
                    request.baseline_bar_time, request.updated_at,request.signature_version,request.condition_signature,request.market_calendar_version]
            ).map_err(|error| format!("failed to create technical subscription: {error}"))?;
        }
        tx.commit()
            .map_err(|error| format!("failed to commit revision switch: {error}"))?;
        self.load_technical_alert_subscriptions(Some(&request.stock_card_id), false)?
            .into_iter()
            .find(|item| item.id == request.subscription_id)
            .ok_or_else(|| "saved subscription not found".to_string())
    }

    fn apply_technical_alert_evaluation(
        &mut self,
        request: ApplyTechnicalAlertEvaluationRequest,
    ) -> Result<Vec<TechnicalAlertEventPayload>, String> {
        validate_match_state(&request.match_state)?;
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start alert evaluation transaction: {error}"))?;
        let current: String = tx
            .query_row(
                "SELECT current_revision_id FROM technical_alert_subscriptions WHERE id=?1",
                params![request.subscription_id],
                |row| row.get(0),
            )
            .map_err(|error| format!("failed to load subscription revision: {error}"))?;
        if current != request.expected_revision_id {
            return Err("technical alert revision conflict".to_string());
        }
        let mut inserted = Vec::new();
        for event in request.events {
            let condition_json =
                serde_json::to_string(&event.condition).map_err(|error| error.to_string())?;
            let evidence_json =
                serde_json::to_string(&event.evidence).map_err(|error| error.to_string())?;
            let params_json =
                serde_json::to_string(&event.message_params).map_err(|error| error.to_string())?;
            let changed = tx.execute(
                "INSERT OR IGNORE INTO technical_alert_events
                 (id,idempotency_key,subscription_id,revision_id,stock_card_id,market,symbol,interval,condition_match_key,
                  condition_json,technical_rules_version,alert_evaluator_contract_version,completed_bar_time,evidence_json,
                  message_code,message_params_json,evaluation_mode,notification_status,notification_error,triggered_at,created_at,market_calendar_version)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22)",
                params![event.id,event.idempotency_key,event.subscription_id,event.revision_id,event.stock_card_id,
                    event.market,event.symbol,event.interval,event.condition_match_key,condition_json,event.technical_rules_version,
                    event.alert_evaluator_contract_version,event.completed_bar_time,evidence_json,event.message_code,params_json,
                    event.evaluation_mode,event.notification_status,event.notification_error,event.triggered_at,event.created_at,event.market_calendar_version]
            ).map_err(|error| format!("failed to insert technical alert event: {error}"))?;
            if changed > 0 {
                if event.notification_status == "pending" {
                    tx.execute(
                        "INSERT OR IGNORE INTO technical_notification_outbox(event_id,subscription_id,status,attempt_count,next_attempt_at,created_at,updated_at)
                         VALUES(?1,?2,'pending',0,?3,?3,?3)",
                        params![event.id,event.subscription_id,event.created_at]
                    ).map_err(|error| format!("failed to enqueue technical notification: {error}"))?;
                }
                inserted.push(event);
            }
        }
        tx.execute(
            "UPDATE technical_alert_subscriptions SET match_state=?2, evaluation_status='ready', last_evaluated_bar_time=?3,
             last_triggered_at=?4, recovery_gap_from=?5, recovery_gap_to=?6, updated_at=?7,market_calendar_version=?8,
             last_evaluation_attempt_at=?7,consecutive_failures=0,last_evaluation_error_code=NULL,last_evaluation_error_message=NULL,
             next_evaluation_at=NULL,recovery_gap_reason=?9,recovery_gap_provider_id=?10,recovery_gap_first_detected_at=?11,recovery_gap_last_attempted_at=?12 WHERE id=?1",
            params![request.subscription_id,request.match_state,request.last_evaluated_bar_time,request.last_triggered_at,
                request.recovery_gap_from,request.recovery_gap_to,request.updated_at,request.market_calendar_version,
                request.recovery_gap_reason,request.recovery_gap_provider_id,request.recovery_gap_first_detected_at,request.recovery_gap_last_attempted_at]
        ).map_err(|error| format!("failed to save technical alert state: {error}"))?;
        tx.commit()
            .map_err(|error| format!("failed to commit technical alert evaluation: {error}"))?;
        Ok(inserted)
    }

    fn update_plan_prices(
        &mut self,
        request: PlanPriceUpdateRequest,
    ) -> Result<PlanPriceUpdateResult, String> {
        validate_price(request.planned_buy_price)?;
        validate_price(request.planned_sell_price)?;
        let tx = self
            .connection
            .transaction()
            .map_err(|error| format!("failed to start plan price transaction: {error}"))?;
        let old: (Option<f64>, Option<f64>) = tx
            .query_row(
                "SELECT planned_buy_price, planned_sell_price FROM stock_cards WHERE id=?1",
                params![request.stock_card_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(|error| format!("failed to load plan prices: {error}"))?;
        let changed = old.0 != request.planned_buy_price || old.1 != request.planned_sell_price;
        if changed {
            tx.execute(
                "UPDATE stock_cards SET planned_buy_price=?2, planned_sell_price=?3, updated_at=?4,row_version=row_version+1 WHERE id=?1",
                params![request.stock_card_id,request.planned_buy_price,request.planned_sell_price,request.updated_at]
            ).map_err(|error| format!("failed to update plan prices: {error}"))?;
            let payload = serde_json::json!({
                "oldPlannedBuyPrice": old.0, "newPlannedBuyPrice": request.planned_buy_price,
                "oldPlannedSellPrice": old.1, "newPlannedSellPrice": request.planned_sell_price
            });
            tx.execute(
                "INSERT INTO stock_review_entries(id,stock_card_id,entry_kind,content,tags_json,payload_json,occurred_at,created_at,updated_at)
                 VALUES (?1,?2,'plan_price_change','','[]',?3,?4,?4,?4)",
                params![request.audit_event_id,request.stock_card_id,payload.to_string(),request.updated_at]
            ).map_err(|error| format!("failed to append plan price audit: {error}"))?;
        }
        let row_version = tx.query_row("SELECT row_version FROM stock_cards WHERE id=?1",params![request.stock_card_id],|row|row.get(0)).map_err(|error| error.to_string())?;
        tx.commit()
            .map_err(|error| format!("failed to commit plan price transaction: {error}"))?;
        Ok(PlanPriceUpdateResult {
            changed,
            updated_at: request.updated_at,
            row_version,
        })
    }

    fn save_review_note(
        &mut self,
        note: StockReviewNotePayload,
    ) -> Result<StockReviewNotePayload, String> {
        validate_note(&note)?;
        let tags = serde_json::to_string(&note.tags).map_err(|error| error.to_string())?;
        self.connection.execute(
            "INSERT INTO stock_review_entries(id,stock_card_id,entry_kind,content,tags_json,payload_json,occurred_at,created_at,updated_at)
             VALUES (?1,?2,'review_note',?3,?4,'{}',?5,?6,?7)
             ON CONFLICT(id) DO UPDATE SET content=excluded.content,tags_json=excluded.tags_json,occurred_at=excluded.occurred_at,updated_at=excluded.updated_at
             WHERE entry_kind='review_note'",
            params![note.id,note.stock_card_id,note.content,tags,note.occurred_at,note.created_at,note.updated_at]
        ).map_err(|error| format!("failed to save review note: {error}"))?;
        Ok(note)
    }

    fn load_timeline(
        &self,
        stock_card_id: &str,
        source_types: &[String],
        cursor: Option<&StockTimelineCursorPayload>,
        limit: usize,
    ) -> Result<StockTimelinePagePayload, String> {
        let safe_limit = limit.clamp(1, 100);
        let selected = |source: &str| source_types.is_empty() || source_types.iter().any(|item| item == source);
        let mut branches = Vec::new();
        let cursor_filter = |time: &str, rank: &str, id: &str| format!(
            "(?2 IS NULL OR {time}<?2 OR ({time}=?2 AND {rank}<?3) OR ({time}=?2 AND {rank}=?3 AND {id}<?4))"
        );
        if selected("review_note") {
            branches.push(format!("SELECT * FROM (SELECT 'review_note' source_type,id source_id,10 source_rank,occurred_at,'timeline.review_note.title' title_code,'{{}}' title_params_json,'timeline.review_note.detail' detail_code,json_object('content',content) detail_params_json,payload_json,tags_json FROM stock_review_entries WHERE stock_card_id=?1 AND entry_kind='review_note' AND {} ORDER BY occurred_at DESC,id DESC LIMIT ?5)", cursor_filter("occurred_at","10","id")));
        }
        if selected("plan_price_change") {
            branches.push(format!("SELECT * FROM (SELECT 'plan_price_change' source_type,id source_id,60 source_rank,occurred_at,'timeline.plan_price_change.title' title_code,'{{}}' title_params_json,'timeline.plan_price_change.detail' detail_code,json_object('content',content) detail_params_json,payload_json,tags_json FROM stock_review_entries WHERE stock_card_id=?1 AND entry_kind='plan_price_change' AND {} ORDER BY occurred_at DESC,id DESC LIMIT ?5)", cursor_filter("occurred_at","60","id")));
        }
        if selected("trade") {
            branches.push(format!("SELECT * FROM (SELECT 'trade' source_type,id source_id,70 source_rank,executed_at occurred_at,'timeline.trade.title' title_code,json_object('side',side) title_params_json,'timeline.trade.detail' detail_code,json_object('quantity',quantity,'unitPrice',unit_price,'amount',amount,'note',note) detail_params_json,'{{}}' payload_json,'[]' tags_json FROM stock_trades WHERE stock_card_id=?1 AND {} ORDER BY executed_at DESC,id DESC LIMIT ?5)", cursor_filter("executed_at","70","id")));
        }
        if selected("price_alert") {
            branches.push(format!("SELECT * FROM (SELECT 'price_alert' source_type,id source_id,40 source_rank,created_at occurred_at,'timeline.price_alert.title' title_code,json_object('kind',alert_kind) title_params_json,'timeline.price_alert.detail' detail_code,json_object('targetPrice',target_price,'currentPrice',current_price,'message',message) detail_params_json,'{{}}' payload_json,'[]' tags_json FROM alert_events WHERE stock_card_id=?1 AND {} ORDER BY created_at DESC,id DESC LIMIT ?5)", cursor_filter("created_at","40","id")));
        }
        if selected("technical_alert") {
            branches.push(format!("SELECT * FROM (SELECT 'technical_alert' source_type,id source_id,50 source_rank,triggered_at occurred_at,message_code title_code,message_params_json title_params_json,'timeline.technical_alert.detail' detail_code,'{{}}' detail_params_json,json_object('condition',json(condition_json),'evidence',json(evidence_json)) payload_json,'[]' tags_json FROM technical_alert_events WHERE stock_card_id=?1 AND {} ORDER BY triggered_at DESC,id DESC LIMIT ?5)", cursor_filter("triggered_at","50","id")));
        }
        if selected("technical_ai_report") {
            branches.push(format!("SELECT * FROM (SELECT 'technical_ai_report' source_type,id source_id,30 source_rank,analysis_completed_at occurred_at,'timeline.technical_ai_report.title' title_code,'{{}}' title_params_json,'timeline.technical_ai_report.detail' detail_code,json_object('summary',summary) detail_params_json,'{{}}' payload_json,'[]' tags_json FROM technical_ai_reports WHERE stock_card_id=?1 AND status='success' AND analysis_completed_at IS NOT NULL AND {} ORDER BY analysis_completed_at DESC,id DESC LIMIT ?5)", cursor_filter("analysis_completed_at","30","id")));
        }
        if selected("ai_report") {
            branches.push(format!("SELECT * FROM (SELECT 'ai_report' source_type,id source_id,20 source_rank,analysis_completed_at occurred_at,'timeline.ai_report.title' title_code,'{{}}' title_params_json,'timeline.ai_report.detail' detail_code,json_object('summary',summary) detail_params_json,'{{}}' payload_json,'[]' tags_json FROM stock_analysis_reports WHERE stock_card_id=?1 AND status='success' AND analysis_completed_at IS NOT NULL AND {} ORDER BY analysis_completed_at DESC,id DESC LIMIT ?5)", cursor_filter("analysis_completed_at","20","id")));
        }
        if branches.is_empty() { return Ok(StockTimelinePagePayload { items: vec![], next_cursor: None }); }
        let sql = format!("SELECT source_type,source_id,source_rank,occurred_at,title_code,title_params_json,detail_code,detail_params_json,payload_json,tags_json FROM ({}) ORDER BY occurred_at DESC,source_rank DESC,source_id DESC LIMIT ?6", branches.join(" UNION ALL "));
        let mut statement = self.connection.prepare(&sql).map_err(|error| format!("failed to prepare timeline page: {error}"))?;
        let cursor_time = cursor.map(|item| item.occurred_at.as_str());
        let cursor_rank = cursor.map(|item| item.source_rank).unwrap_or(0);
        let cursor_id = cursor.map(|item| item.source_id.as_str());
        let rows = statement.query_map(params![stock_card_id,cursor_time,cursor_rank,cursor_id,(safe_limit+1) as i64,(safe_limit+1) as i64], |row| {
            let title_params: String = row.get(5)?; let detail_params: String = row.get(7)?; let tags: String = row.get(9)?;
            Ok(StockTimelineItemPayload { stock_card_id:stock_card_id.into(),source_type:row.get(0)?,source_id:row.get(1)?,source_rank:row.get(2)?,occurred_at:row.get(3)?,title_code:row.get(4)?,title_params:serde_json::from_str(&title_params).unwrap_or_default(),detail_code:row.get(6)?,detail_params:serde_json::from_str(&detail_params).unwrap_or_default(),payload_json:row.get(8)?,tags:serde_json::from_str(&tags).unwrap_or_default() })
        }).map_err(|error| format!("failed to query timeline page: {error}"))?;
        let mut items = rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
        let has_more = items.len() > safe_limit;
        if has_more { items.truncate(safe_limit); }
        let next_cursor = if has_more {
            items.last().map(|item| StockTimelineCursorPayload {
                occurred_at: item.occurred_at.clone(),
                source_rank: item.source_rank,
                source_id: item.source_id.clone(),
            })
        } else {
            None
        };
        Ok(StockTimelinePagePayload { items, next_cursor })
    }

}

fn validate_match_state(value: &str) -> Result<(), String> {
    if value == "armed" || value == "matched" {
        Ok(())
    } else {
        Err("invalid technical alert match state".into())
    }
}
fn validate_price(value: Option<f64>) -> Result<(), String> {
    if value.is_some_and(|v| !v.is_finite() || v <= 0.0) {
        Err("planned price must be positive".into())
    } else {
        Ok(())
    }
}
fn validate_note(note: &StockReviewNotePayload) -> Result<(), String> {
    if note.content.trim().is_empty() || note.content.chars().count() > 4000 {
        return Err("review note must contain 1-4000 characters".into());
    }
    if note.tags.len() > 8
        || note
            .tags
            .iter()
            .any(|tag| tag.trim().is_empty() || tag.chars().count() > 24)
    {
        return Err("review note tags are invalid".into());
    }
    Ok(())
}
fn bool_to_int(value: bool) -> i64 {
    if value {
        1
    } else {
        0
    }
}
fn now_iso() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("{millis}")
}

#[tauri::command]
pub fn load_technical_alert_subscriptions(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: Option<String>,
    enabled_only: Option<bool>,
) -> Result<Vec<TechnicalAlertSubscriptionPayload>, String> {
    storage.with_db(|db| {
        db.load_technical_alert_subscriptions(
            stock_card_id.as_deref(),
            enabled_only.unwrap_or(false),
        )
    })
}

#[tauri::command]
pub fn load_technical_alert_revisions(
    storage: tauri::State<'_, AppStorage>,
    subscription_id: String,
) -> Result<Vec<TechnicalAlertRevisionPayload>, String> {
    storage.with_db(|db| {
        let mut statement = db.connection.prepare(
            "SELECT id,subscription_id,revision_number,interval,condition_json,technical_rules_version,alert_evaluator_contract_version,created_at
             FROM technical_alert_subscription_revisions WHERE subscription_id=?1 ORDER BY revision_number DESC"
        ).map_err(|error| error.to_string())?;
        let rows = statement.query_map(params![subscription_id], |row| {
            let condition:String=row.get(4)?;
            Ok(TechnicalAlertRevisionPayload{id:row.get(0)?,subscription_id:row.get(1)?,revision_number:row.get(2)?,interval:row.get(3)?,condition:serde_json::from_str(&condition).unwrap_or_default(),technical_rules_version:row.get(5)?,alert_evaluator_contract_version:row.get(6)?,created_at:row.get(7)?})
        }).map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>,_>>().map_err(|error| error.to_string())
    })
}
#[tauri::command]
pub fn switch_technical_alert_revision(
    storage: tauri::State<'_, AppStorage>,
    request: SwitchTechnicalAlertRevisionRequest,
) -> Result<TechnicalAlertSubscriptionPayload, String> {
    storage.with_db(|db| db.switch_technical_alert_revision(request))
}
#[tauri::command]
pub fn apply_technical_alert_evaluation(
    storage: tauri::State<'_, AppStorage>,
    request: ApplyTechnicalAlertEvaluationRequest,
) -> Result<Vec<TechnicalAlertEventPayload>, String> {
    storage.with_db(|db| db.apply_technical_alert_evaluation(request))
}

#[tauri::command]
pub fn record_technical_alert_evaluation_failure(
    storage: tauri::State<'_, AppStorage>,
    request: RecordTechnicalAlertEvaluationFailureRequest,
) -> Result<(), String> {
    storage.with_db(|db| {
        let changed = db.connection.execute(
            "UPDATE technical_alert_subscriptions SET evaluation_status=?3,last_evaluation_attempt_at=?4,
             consecutive_failures=?5,last_evaluation_error_code=?6,last_evaluation_error_message=?7,next_evaluation_at=?8,updated_at=?4
             WHERE id=?1 AND current_revision_id=?2",
            params![request.subscription_id,request.expected_revision_id,request.status,request.attempted_at,
                request.consecutive_failures,request.error_code,request.error_message,request.next_evaluation_at]
        ).map_err(|error| error.to_string())?;
        if changed == 0 { return Err("technical alert revision conflict".to_string()); }
        Ok(())
    })
}
#[tauri::command]
pub fn set_technical_alert_enabled(
    storage: tauri::State<'_, AppStorage>,
    subscription_id: String,
    enabled: bool,
    updated_at: String,
) -> Result<(), String> {
    storage.with_db(|db| {
        db.connection
            .execute(
                "UPDATE technical_alert_subscriptions SET enabled=?2,updated_at=?3 WHERE id=?1",
                params![subscription_id, bool_to_int(enabled), updated_at],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    })
}
#[tauri::command]
pub fn delete_technical_alert_subscription(
    storage: tauri::State<'_, AppStorage>,
    subscription_id: String,
) -> Result<(), String> {
    storage.with_db(|db| {
        let tx = db.connection.transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM technical_alert_events WHERE subscription_id=?1",
            params![subscription_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM technical_alert_subscription_revisions WHERE subscription_id=?1",
            params![subscription_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM technical_alert_subscriptions WHERE id=?1",
            params![subscription_id],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    })
}
#[tauri::command]
pub fn delete_stock_technical_data(
    storage: tauri::State<'_, AppStorage>,
    stock_card_ids: Vec<String>,
) -> Result<(), String> {
    storage.with_db(|db|{let tx=db.connection.transaction().map_err(|e|e.to_string())?;for card_id in stock_card_ids{tx.execute("DELETE FROM technical_alert_events WHERE stock_card_id=?1",params![card_id]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM technical_alert_subscription_revisions WHERE subscription_id IN (SELECT id FROM technical_alert_subscriptions WHERE stock_card_id=?1)",params![card_id]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM technical_alert_subscriptions WHERE stock_card_id=?1",params![card_id]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM stock_review_entries WHERE stock_card_id=?1",params![card_id]).map_err(|e|e.to_string())?;tx.execute("DELETE FROM chart_display_preferences WHERE stock_card_id=?1",params![card_id]).map_err(|e|e.to_string())?;}tx.commit().map_err(|e|e.to_string())})
}

#[tauri::command]
pub fn delete_stock_entities(
    storage: tauri::State<'_, AppStorage>,
    lane_id: Option<String>,
    stock_card_ids: Vec<String>,
) -> Result<(), String> {
    storage.with_db(|db| {
        let tx = db.connection.transaction().map_err(|error| error.to_string())?;
        for card_id in &stock_card_ids {
            tx.execute("DELETE FROM technical_notification_outbox WHERE event_id IN (SELECT id FROM technical_alert_events WHERE stock_card_id=?1)",params![card_id]).map_err(|error| error.to_string())?;
            tx.execute("DELETE FROM technical_alert_events WHERE stock_card_id=?1",params![card_id]).map_err(|error| error.to_string())?;
            tx.execute("DELETE FROM technical_alert_subscription_revisions WHERE subscription_id IN (SELECT id FROM technical_alert_subscriptions WHERE stock_card_id=?1)",params![card_id]).map_err(|error| error.to_string())?;
            for table in ["technical_alert_subscriptions","stock_review_entries","chart_display_preferences","stock_trades","alert_events","alert_states","stock_analysis_reports","technical_ai_reports","floating_stock_windows"] {
                let sql = format!("DELETE FROM {table} WHERE stock_card_id=?1");
                tx.execute(&sql,params![card_id]).map_err(|error| format!("failed to delete {table}: {error}"))?;
            }
            tx.execute("DELETE FROM stock_cards WHERE id=?1",params![card_id]).map_err(|error| error.to_string())?;
        }
        if let Some(id)=lane_id { tx.execute("DELETE FROM stock_lanes WHERE id=?1",params![id]).map_err(|error| error.to_string())?; }
        tx.commit().map_err(|error| error.to_string())
    })
}
#[tauri::command]
pub fn update_technical_alert_notification(
    storage: tauri::State<'_, AppStorage>,
    event_id: String,
    subscription_id: String,
    status: String,
    error: Option<String>,
    notified_at: Option<String>,
) -> Result<(), String> {
    storage.with_db(|db|{let tx=db.connection.transaction().map_err(|e|e.to_string())?;tx.execute("UPDATE technical_alert_events SET notification_status=?2,notification_error=?3 WHERE id=?1",params![event_id,status,error]).map_err(|e|e.to_string())?;
        if status == "failed" {
            tx.execute("UPDATE technical_notification_outbox SET status='pending',attempt_count=attempt_count+1,lease_until=NULL,last_error=?2,next_attempt_at=?3,updated_at=?3 WHERE event_id=?1",params![event_id,error,now_iso()]).map_err(|e|e.to_string())?;
        } else {
            tx.execute("UPDATE technical_notification_outbox SET status=?2,lease_until=NULL,last_error=?3,updated_at=?4 WHERE event_id=?1",params![event_id,status,error,now_iso()]).map_err(|e|e.to_string())?;
        }
        if let Some(at)=notified_at{tx.execute("UPDATE technical_alert_subscriptions SET last_notified_at=?2 WHERE id=?1",params![subscription_id,at]).map_err(|e|e.to_string())?;}tx.commit().map_err(|e|e.to_string())})
}

#[tauri::command]
pub fn claim_due_technical_notifications(
    storage: tauri::State<'_, AppStorage>,
    now: String,
    lease_until: String,
    limit: Option<usize>,
) -> Result<Vec<TechnicalAlertEventPayload>, String> {
    storage.with_db(|db| {
        let tx = db.connection.transaction().map_err(|error| error.to_string())?;
        tx.execute("UPDATE technical_notification_outbox SET status='pending',lease_until=NULL WHERE status='leased' AND lease_until<=?1",params![now]).map_err(|error| error.to_string())?;
        tx.execute_batch(
            "WITH ranked AS (
               SELECT o.event_id,ROW_NUMBER() OVER(PARTITION BY o.subscription_id ORDER BY e.completed_bar_time DESC,e.id DESC) position
               FROM technical_notification_outbox o JOIN technical_alert_events e ON e.id=o.event_id WHERE o.status='pending'
             )
             UPDATE technical_notification_outbox SET status='suppressed',updated_at=datetime('now')
             WHERE event_id IN (SELECT event_id FROM ranked WHERE position>1);"
        ).map_err(|error| error.to_string())?;
        tx.execute("UPDATE technical_alert_events SET notification_status='suppressed' WHERE id IN (SELECT event_id FROM technical_notification_outbox WHERE status='suppressed') AND notification_status='pending'",[]).map_err(|error| error.to_string())?;
        let max = limit.unwrap_or(50).clamp(1, 100) as i64;
        let ids = {
            let mut statement = tx.prepare("SELECT event_id FROM technical_notification_outbox WHERE status='pending' AND next_attempt_at<=?1 ORDER BY next_attempt_at ASC,event_id ASC LIMIT ?2").map_err(|error| error.to_string())?;
            let mapped = statement.query_map(params![now,max], |row| row.get::<_,String>(0)).map_err(|error| error.to_string())?;
            mapped.collect::<Result<Vec<_>,_>>().map_err(|error| error.to_string())?
        };
        let mut events = Vec::new();
        for id in ids {
            tx.execute("UPDATE technical_notification_outbox SET status='leased',lease_until=?2,updated_at=?3 WHERE event_id=?1 AND status='pending'",params![id,lease_until,now]).map_err(|error| error.to_string())?;
            let event = tx.query_row(
                "SELECT id,idempotency_key,subscription_id,revision_id,stock_card_id,market,symbol,interval,condition_match_key,condition_json,technical_rules_version,alert_evaluator_contract_version,market_calendar_version,completed_bar_time,evidence_json,message_code,message_params_json,evaluation_mode,notification_status,notification_error,triggered_at,created_at FROM technical_alert_events WHERE id=?1",
                params![id],
                |row| {
                    let condition:String=row.get(9)?; let evidence:String=row.get(14)?; let message_params:String=row.get(16)?;
                    Ok(TechnicalAlertEventPayload{id:row.get(0)?,idempotency_key:row.get(1)?,subscription_id:row.get(2)?,revision_id:row.get(3)?,stock_card_id:row.get(4)?,market:row.get(5)?,symbol:row.get(6)?,interval:row.get(7)?,condition_match_key:row.get(8)?,condition:serde_json::from_str(&condition).unwrap_or_default(),technical_rules_version:row.get(10)?,alert_evaluator_contract_version:row.get(11)?,market_calendar_version:row.get(12)?,completed_bar_time:row.get(13)?,evidence:serde_json::from_str(&evidence).unwrap_or_default(),message_code:row.get(15)?,message_params:serde_json::from_str(&message_params).unwrap_or_default(),evaluation_mode:row.get(17)?,notification_status:row.get(18)?,notification_error:row.get(19)?,triggered_at:row.get(20)?,created_at:row.get(21)?})
                }
            ).map_err(|error| error.to_string())?;
            events.push(event);
        }
        tx.commit().map_err(|error| error.to_string())?;
        Ok(events)
    })
}
#[tauri::command]
pub fn update_stock_plan_prices(
    storage: tauri::State<'_, AppStorage>,
    request: PlanPriceUpdateRequest,
) -> Result<PlanPriceUpdateResult, String> {
    storage.with_db(|db| db.update_plan_prices(request))
}
#[tauri::command]
pub fn save_stock_review_note(
    storage: tauri::State<'_, AppStorage>,
    note: StockReviewNotePayload,
) -> Result<StockReviewNotePayload, String> {
    storage.with_db(|db| db.save_review_note(note))
}
#[tauri::command]
pub fn delete_stock_review_note(
    storage: tauri::State<'_, AppStorage>,
    note_id: String,
) -> Result<(), String> {
    storage.with_db(|db| {
        db.connection
            .execute(
                "DELETE FROM stock_review_entries WHERE id=?1 AND entry_kind='review_note'",
                params![note_id],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    })
}
#[tauri::command]
pub fn load_stock_timeline(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
    source_types: Vec<String>,
    cursor: Option<StockTimelineCursorPayload>,
    limit: Option<usize>,
) -> Result<StockTimelinePagePayload, String> {
    storage.with_db(|db| {
        db.load_timeline(
            &stock_card_id,
            &source_types,
            cursor.as_ref(),
            limit.unwrap_or(50),
        )
    })
}
#[tauri::command]
pub fn load_chart_display_preferences(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
    interval: String,
) -> Result<Option<ChartDisplayPreferencesPayload>, String> {
    storage.with_db(|db|db.connection.query_row("SELECT stock_card_id,interval,ma5,ma10,ma20,ma60,price_levels,planned_prices,include_far_planned_prices,volume,macd,rsi,updated_at FROM chart_display_preferences WHERE stock_card_id=?1 AND interval=?2",params![stock_card_id,interval],|r|Ok(ChartDisplayPreferencesPayload{stock_card_id:r.get(0)?,interval:r.get(1)?,ma5:r.get::<_,i64>(2)?!=0,ma10:r.get::<_,i64>(3)?!=0,ma20:r.get::<_,i64>(4)?!=0,ma60:r.get::<_,i64>(5)?!=0,price_levels:r.get::<_,i64>(6)?!=0,planned_prices:r.get::<_,i64>(7)?!=0,include_far_planned_prices:r.get::<_,i64>(8)?!=0,volume:r.get::<_,i64>(9)?!=0,macd:r.get::<_,i64>(10)?!=0,rsi:r.get::<_,i64>(11)?!=0,updated_at:r.get(12)?})).optional().map_err(|e|e.to_string()))
}
#[tauri::command]
pub fn save_chart_display_preferences(
    storage: tauri::State<'_, AppStorage>,
    preferences: ChartDisplayPreferencesPayload,
) -> Result<ChartDisplayPreferencesPayload, String> {
    storage.with_db(|db|{db.connection.execute("INSERT INTO chart_display_preferences(stock_card_id,interval,ma5,ma10,ma20,ma60,price_levels,planned_prices,include_far_planned_prices,volume,macd,rsi,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(stock_card_id,interval) DO UPDATE SET ma5=excluded.ma5,ma10=excluded.ma10,ma20=excluded.ma20,ma60=excluded.ma60,price_levels=excluded.price_levels,planned_prices=excluded.planned_prices,include_far_planned_prices=excluded.include_far_planned_prices,volume=excluded.volume,macd=excluded.macd,rsi=excluded.rsi,updated_at=excluded.updated_at",params![preferences.stock_card_id,preferences.interval,bool_to_int(preferences.ma5),bool_to_int(preferences.ma10),bool_to_int(preferences.ma20),bool_to_int(preferences.ma60),bool_to_int(preferences.price_levels),bool_to_int(preferences.planned_prices),bool_to_int(preferences.include_far_planned_prices),bool_to_int(preferences.volume),bool_to_int(preferences.macd),bool_to_int(preferences.rsi),preferences.updated_at]).map_err(|e|e.to_string())?;Ok(preferences)})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn database() -> StorageDb {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(
            "CREATE TABLE schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
             CREATE TABLE stock_lanes(id TEXT PRIMARY KEY);
             CREATE TABLE stock_cards(id TEXT PRIMARY KEY, planned_buy_price REAL, planned_sell_price REAL, updated_at TEXT);
             CREATE TABLE stock_trades(id TEXT PRIMARY KEY,stock_card_id TEXT,side TEXT,quantity TEXT,unit_price TEXT,amount TEXT,executed_at TEXT,note TEXT);
             CREATE TABLE alert_events(id TEXT PRIMARY KEY,stock_card_id TEXT,alert_kind TEXT,target_price REAL,current_price REAL,message TEXT,created_at TEXT);
             CREATE TABLE stock_analysis_reports(id TEXT PRIMARY KEY,stock_card_id TEXT,summary TEXT,analysis_completed_at TEXT,status TEXT);
             CREATE TABLE technical_ai_reports(id TEXT PRIMARY KEY,stock_card_id TEXT,summary TEXT,analysis_completed_at TEXT,status TEXT);"
        ).unwrap();
        let mut db = StorageDb { connection };
        apply_schema(&mut db.connection).unwrap();
        db
    }

    fn revision(subscription_id: &str, number: i64) -> TechnicalAlertRevisionPayload {
        TechnicalAlertRevisionPayload {
            id: format!("revision-{number}"),
            subscription_id: subscription_id.into(),
            revision_number: number,
            interval: "5m".into(),
            condition: serde_json::json!({"kind":"volume_expansion","minimumVolumeRatio":1.5}),
            technical_rules_version: "technical-rules-v1".into(),
            alert_evaluator_contract_version: "technical-alert-contract-v1".into(),
            created_at: format!("2026-01-0{number}T00:00:00Z"),
        }
    }

    fn create_subscription(db: &mut StorageDb) -> TechnicalAlertSubscriptionPayload {
        db.switch_technical_alert_revision(SwitchTechnicalAlertRevisionRequest {
            subscription_id: "subscription".into(),
            stock_card_id: "card".into(),
            market: "SH".into(),
            symbol: "600000".into(),
            enabled: true,
            expected_current_revision_id: None,
            revision: revision("subscription", 1),
            baseline_match_state: "armed".into(),
            baseline_bar_time: "2026-01-01T01:35:00Z".into(),
            signature_version: "technical-condition-signature-v1".into(),
            condition_signature: "signature-1".into(),
            market_calendar_version: Some("calendar-v1".into()),
            updated_at: "2026-01-01T01:36:00Z".into(),
        })
        .unwrap()
    }

    #[test]
    fn revision_switch_is_atomic_and_detects_conflicts() {
        let mut db = database();
        let original = create_subscription(&mut db);
        let error = db
            .switch_technical_alert_revision(SwitchTechnicalAlertRevisionRequest {
                subscription_id: "subscription".into(),
                stock_card_id: "card".into(),
                market: "SH".into(),
                symbol: "600000".into(),
                enabled: true,
                expected_current_revision_id: Some("wrong".into()),
                revision: revision("subscription", 2),
                baseline_match_state: "matched".into(),
                baseline_bar_time: "2026-01-01T01:40:00Z".into(),
                signature_version: "technical-condition-signature-v1".into(),
                condition_signature: "signature-2".into(),
                market_calendar_version: Some("calendar-v1".into()),
                updated_at: "2026-01-01T01:41:00Z".into(),
            })
            .unwrap_err();
        assert!(error.contains("conflict"));
        let loaded = db
            .load_technical_alert_subscriptions(Some("card"), false)
            .unwrap();
        assert_eq!(loaded[0].current_revision_id, original.current_revision_id);
        assert_eq!(
            db.connection
                .query_row(
                    "SELECT COUNT(*) FROM technical_alert_subscription_revisions",
                    [],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
            1
        );
    }

    #[test]
    fn technical_event_idempotency_is_enforced_by_database() {
        let mut db = database();
        create_subscription(&mut db);
        let event = TechnicalAlertEventPayload {
            id: "event".into(),
            idempotency_key: "same-key".into(),
            subscription_id: "subscription".into(),
            revision_id: "revision-1".into(),
            stock_card_id: "card".into(),
            market: "SH".into(),
            symbol: "600000".into(),
            interval: "5m".into(),
            condition_match_key: "volume_expansion".into(),
            condition: serde_json::json!({"kind":"volume_expansion"}),
            technical_rules_version: "technical-rules-v1".into(),
            alert_evaluator_contract_version: "technical-alert-contract-v1".into(),
            market_calendar_version: Some("calendar-v1".into()),
            completed_bar_time: "2026-01-01T01:40:00Z".into(),
            evidence: serde_json::json!({}),
            message_code: "technicalAlert.volume_expansion".into(),
            message_params: serde_json::json!({}),
            evaluation_mode: "live".into(),
            notification_status: "pending".into(),
            notification_error: None,
            triggered_at: "2026-01-01T01:41:00Z".into(),
            created_at: "2026-01-01T01:41:00Z".into(),
        };
        let request = |events| ApplyTechnicalAlertEvaluationRequest {
            subscription_id: "subscription".into(),
            expected_revision_id: "revision-1".into(),
            match_state: "matched".into(),
            last_evaluated_bar_time: Some("2026-01-01T01:40:00Z".into()),
            last_triggered_at: Some("2026-01-01T01:41:00Z".into()),
            recovery_gap_from: None,
            recovery_gap_to: None,
            recovery_gap_reason: None,
            recovery_gap_provider_id: None,
            recovery_gap_first_detected_at: None,
            recovery_gap_last_attempted_at: None,
            market_calendar_version: Some("calendar-v1".into()),
            events,
            updated_at: "2026-01-01T01:41:00Z".into(),
        };
        assert_eq!(
            db.apply_technical_alert_evaluation(request(vec![event.clone()]))
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            db.apply_technical_alert_evaluation(request(vec![event]))
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            db.connection
                .query_row("SELECT COUNT(*) FROM technical_alert_events", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(db.connection.query_row("SELECT COUNT(*) FROM technical_notification_outbox",[],|row|row.get::<_,i64>(0)).unwrap(),1);
    }

    #[test]
    fn reliability_migration_adds_versioned_signature_and_outbox() {
        let db = database();
        assert!(db.connection.query_row("SELECT 1 FROM schema_migrations WHERE version=?1",params![RELIABILITY_SCHEMA_VERSION],|_|Ok(())).optional().unwrap().is_some());
        assert!(db.connection.prepare("SELECT signature_version,condition_signature,market_calendar_version,next_evaluation_at FROM technical_alert_subscriptions").is_ok());
        assert!(db.connection.prepare("SELECT event_id,status,lease_until FROM technical_notification_outbox").is_ok());
    }

    #[test]
    fn duplicate_signature_is_rejected_transactionally() {
        let mut db = database();
        create_subscription(&mut db);
        let mut next_revision=revision("other",1); next_revision.id="other-revision".into();
        let request = SwitchTechnicalAlertRevisionRequest {
            subscription_id:"other".into(),stock_card_id:"card".into(),market:"SH".into(),symbol:"600000".into(),enabled:true,
            expected_current_revision_id:None,revision:next_revision,baseline_match_state:"armed".into(),baseline_bar_time:"2026-01-01T01:35:00Z".into(),
            signature_version:"technical-condition-signature-v1".into(),condition_signature:"signature-1".into(),market_calendar_version:Some("calendar-v1".into()),updated_at:"2026-01-01T01:36:00Z".into()
        };
        assert_eq!(db.switch_technical_alert_revision(request).unwrap_err(),"duplicate_subscription:subscription");
    }

    #[test]
    fn timeline_cursor_index_is_selected_by_sqlite() {
        let db=database();
        for (query,index) in [
            ("EXPLAIN QUERY PLAN SELECT id FROM technical_alert_events WHERE stock_card_id=?1 AND triggered_at<?2 ORDER BY triggered_at DESC,id DESC LIMIT 51","idx_technical_alert_events_card_cursor"),
            ("EXPLAIN QUERY PLAN SELECT id FROM stock_review_entries WHERE stock_card_id=?1 AND occurred_at<?2 ORDER BY occurred_at DESC,id DESC LIMIT 51","idx_stock_review_entries_card_cursor"),
        ] {
            let mut statement=db.connection.prepare(query).unwrap();
            let plans=statement.query_map(params!["card","2026-12-31"],|row|row.get::<_,String>(3)).unwrap().collect::<Result<Vec<_>,_>>().unwrap();
            assert!(plans.iter().any(|line|line.contains(index)),"{index}: {plans:?}");
        }
    }

    #[test]
    fn plan_price_and_audit_commit_together() {
        let mut db = database();
        db.connection
            .execute("INSERT INTO stock_cards(id,planned_buy_price,planned_sell_price,updated_at) VALUES('card',10.0,20.0,'old')", [])
            .unwrap();
        let result = db
            .update_plan_prices(PlanPriceUpdateRequest {
                stock_card_id: "card".into(),
                planned_buy_price: Some(11.0),
                planned_sell_price: None,
                updated_at: "2026-01-01T00:00:00Z".into(),
                audit_event_id: "audit".into(),
            })
            .unwrap();
        assert!(result.changed);
        assert_eq!(
            db.connection
                .query_row(
                    "SELECT planned_buy_price FROM stock_cards WHERE id='card'",
                    [],
                    |r| r.get::<_, f64>(0)
                )
                .unwrap(),
            11.0
        );
        assert_eq!(db.connection.query_row("SELECT COUNT(*) FROM stock_review_entries WHERE entry_kind='plan_price_change'",[],|r|r.get::<_,i64>(0)).unwrap(),1);
    }

    #[test]
    fn timeline_uses_fixed_source_rank_and_stable_cursor() {
        let mut db = database();
        db.save_review_note(StockReviewNotePayload {
            id: "note".into(),
            stock_card_id: "card".into(),
            content: "review".into(),
            tags: vec!["tag".into()],
            occurred_at: "2026-01-01T00:00:00Z".into(),
            created_at: "2026-01-01T00:00:00Z".into(),
            updated_at: "2026-01-01T00:00:00Z".into(),
        })
        .unwrap();
        db.connection.execute("INSERT INTO stock_review_entries VALUES('plan','card','plan_price_change','','[]','{}','2026-01-01T00:00:00Z','x','x')",[]).unwrap();
        db.connection.execute("INSERT INTO stock_trades VALUES('trade','card','buy','1','10','10','2026-01-01T00:00:00Z','')",[]).unwrap();
        let first = db.load_timeline("card", &[], None, 2).unwrap();
        assert_eq!(
            first
                .items
                .iter()
                .map(|item| item.source_rank)
                .collect::<Vec<_>>(),
            vec![70, 60]
        );
        let second = db
            .load_timeline("card", &[], first.next_cursor.as_ref(), 2)
            .unwrap();
        assert_eq!(second.items[0].source_type, "review_note");
        assert_eq!(second.items[0].source_id, "note");
    }
}
