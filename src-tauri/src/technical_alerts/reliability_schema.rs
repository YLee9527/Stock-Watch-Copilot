use rusqlite::{params, Connection, OptionalExtension};

pub(super) const VERSION: &str = "013_reliability_performance";

pub(super) fn apply(connection: &mut Connection, applied_at: &str) -> Result<(), String> {
    let applied = connection
        .query_row(
            "SELECT 1 FROM schema_migrations WHERE version=?1",
            params![VERSION],
            |_| Ok(()),
        )
        .optional()
        .map_err(|error| error.to_string())?
        .is_some();
    if applied {
        return Ok(());
    }

    let tx = connection
        .transaction()
        .map_err(|error| format!("failed to start reliability migration: {error}"))?;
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
         CREATE INDEX idx_technical_notification_outbox_due ON technical_notification_outbox(status,next_attempt_at);",
    )
    .map_err(|error| format!("failed to apply reliability schema: {error}"))?;

    add_row_versions(&tx)?;
    add_optional_timeline_indexes(&tx)?;
    backfill_condition_signatures(&tx)?;
    tx.execute(
        "INSERT INTO schema_migrations(version,applied_at) VALUES(?1,?2)",
        params![VERSION, applied_at],
    )
    .map_err(|error| error.to_string())?;
    tx.commit()
        .map_err(|error| format!("failed to commit reliability migration: {error}"))
}

fn add_row_versions(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    for table in ["stock_lanes", "stock_cards"] {
        if table_exists(tx, table)? {
            tx.execute(
                &format!("ALTER TABLE {table} ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1"),
                [],
            )
            .map_err(|error| format!("failed to add {table} row version: {error}"))?;
        }
    }
    Ok(())
}

fn add_optional_timeline_indexes(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    for (table, index, columns) in [
        (
            "stock_trades",
            "idx_stock_trades_timeline_cursor",
            "stock_card_id,executed_at DESC,id DESC",
        ),
        (
            "alert_events",
            "idx_alert_events_timeline_cursor",
            "stock_card_id,created_at DESC,id DESC",
        ),
        (
            "stock_analysis_reports",
            "idx_stock_analysis_timeline_cursor",
            "stock_card_id,status,analysis_completed_at DESC,id DESC",
        ),
        (
            "technical_ai_reports",
            "idx_technical_ai_timeline_cursor",
            "stock_card_id,status,analysis_completed_at DESC,id DESC",
        ),
    ] {
        if table_exists(tx, table)? {
            tx.execute(
                &format!("CREATE INDEX IF NOT EXISTS {index} ON {table}({columns})"),
                [],
            )
            .map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

fn backfill_condition_signatures(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    let rows = {
        let mut statement = tx.prepare(
            "SELECT s.id,s.stock_card_id,s.market,s.symbol,r.interval,r.condition_json,r.technical_rules_version,r.alert_evaluator_contract_version
             FROM technical_alert_subscriptions s JOIN technical_alert_subscription_revisions r ON r.id=s.current_revision_id",
        ).map_err(|error| error.to_string())?;
        let mapped = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                ))
            })
            .map_err(|error| error.to_string())?;
        mapped
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
    };
    for (id, card, market, symbol, interval, condition_json, rules, evaluator) in rows {
        let condition: serde_json::Value =
            serde_json::from_str(&condition_json).unwrap_or(serde_json::Value::Null);
        let signature = serde_json::to_string(&serde_json::json!({
            "stockCardId": card,
            "market": market,
            "symbol": symbol,
            "interval": interval,
            "condition": condition,
            "technicalRulesVersion": rules,
            "alertEvaluatorContractVersion": evaluator
        }))
        .map_err(|error| error.to_string())?;
        tx.execute(
            "UPDATE technical_alert_subscriptions SET condition_signature=?2 WHERE id=?1",
            params![id, signature],
        )
        .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn table_exists(tx: &rusqlite::Transaction<'_>, table: &str) -> Result<bool, String> {
    tx.query_row(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",
        params![table],
        |_| Ok(()),
    )
    .optional()
    .map(|value| value.is_some())
    .map_err(|error| error.to_string())
}
