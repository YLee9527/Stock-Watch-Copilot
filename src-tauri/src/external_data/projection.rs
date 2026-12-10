use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, OpenFlags, OptionalExtension, Row as SqlRow};
use serde_json::Value;

use crate::storage::{AppSettingsPayload, StorageDb};
use crate::trading::research_position;

use super::contract::*;

pub type Rows = BTreeMap<String, Arc<Record>>;
type Positions = HashMap<String, (Vec<(String, String)>, Position)>;

pub fn open(path: &Path) -> Result<StorageDb, String> {
    let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?;
    connection
        .busy_timeout(std::time::Duration::from_millis(250))
        .map_err(|error| error.to_string())?;
    Ok(StorageDb { connection })
}

pub fn now() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn add(rows: &mut Rows, prefix: &str, id: &str, record: Row) {
    let key = format!("{prefix}/{id}");
    rows.insert(key.clone(), Arc::new(Record { key, record }));
}

pub fn data_version(db: &StorageDb) -> Result<i64, String> {
    db.connection
        .query_row("PRAGMA data_version", [], |row| row.get(0))
        .map_err(|error| error.to_string())
}

pub struct Persisted {
    pub rows: Rows,
    pub settings: AppSettingsPayload,
    positions: Positions,
}

impl Persisted {
    pub fn load(db: &StorageDb, previous: Option<&Self>) -> Result<Self, String> {
        let transaction = db
            .connection
            .unchecked_transaction()
            .map_err(|error| error.to_string())?;
        let projection = Self::read(db, previous)?;
        transaction.commit().map_err(|error| error.to_string())?;
        Ok(projection)
    }

    fn read(db: &StorageDb, previous: Option<&Self>) -> Result<Self, String> {
        let connection = &db.connection;
        let mut rows = Rows::new();
        let cards = db.load_cards()?;
        let settings = db.load_app_settings()?;
        let stocks: std::collections::HashSet<_> = cards
            .iter()
            .map(|card| identity(&card.market, &card.symbol))
            .collect();
        let pins: std::collections::HashSet<_> = db
            .load_pinned_floating_stock_windows()?
            .into_iter()
            .map(|pin| pin.stock_card_id)
            .collect();
        for lane in db.load_lanes()? {
            add(
                &mut rows,
                "lanes",
                &lane.id.clone(),
                Row::Lanes(Lane {
                    id: lane.id,
                    name: lane.name,
                    sort_order: lane.sort_order,
                    updated_at: lane.updated_at,
                }),
            );
        }
        let trading_revisions = query(
            connection,
            "SELECT stock_card_id,id,updated_at FROM stock_trades ORDER BY stock_card_id,id",
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )?;
        let mut by_card: HashMap<String, Vec<_>> = HashMap::new();
        for (card, id, version) in trading_revisions {
            by_card.entry(card).or_default().push((id, version));
        }
        let mut positions = Positions::new();
        for card in cards {
            let id = &card.id;
            add(
                &mut rows,
                "cards",
                id,
                Row::Cards(Card {
                    id: id.clone(),
                    lane_id: card.lane_id,
                    market: card.market.clone(),
                    symbol: card.symbol.clone(),
                    name: card.name,
                    instrument_id: card.instrument_id,
                    sort_order: card.sort_order,
                    is_pinned: pins.contains(id),
                    updated_at: card.updated_at.clone(),
                }),
            );
            if card.planned_buy_price.is_some() || card.planned_sell_price.is_some() {
                add(
                    &mut rows,
                    "plans",
                    id,
                    Row::Plans(Plan {
                        stock_card_id: id.clone(),
                        planned_buy_price: card.planned_buy_price,
                        planned_sell_price: card.planned_sell_price,
                        planned_buy_quantity: card.planned_buy_quantity,
                        planned_sell_quantity: card.planned_sell_quantity,
                        updated_at: card.updated_at,
                    }),
                );
            }
            if let Some(revision) = by_card.remove(id) {
                let cached = previous
                    .and_then(|old| old.positions.get(id))
                    .filter(|(old, _)| old == &revision);
                let position = match cached {
                    Some((_, value)) => value.clone(),
                    None => {
                        let value = research_position(connection, id)?;
                        Position {
                            stock_card_id: value.stock_card_id,
                            has_transactions: value.has_transactions,
                            is_closed: value.is_closed,
                            position_quantity: value.position_quantity,
                            remaining_cost: value.remaining_cost,
                            average_cost: value.average_cost,
                            realized_profit: value.realized_profit,
                            total_buy_amount: value.total_buy_amount,
                            total_sell_amount: value.total_sell_amount,
                        }
                    }
                };
                add(&mut rows, "positions", id, Row::Positions(position.clone()));
                positions.insert(id.clone(), (revision, position));
            }
        }

        // Rows arrive ascending by cache time. At a timestamp tie prefer the configured provider.
        let mut latest = BTreeMap::new();
        for cached in db.load_quote_cache()? {
            let id = identity(&cached.market, &cached.symbol);
            if !stocks.contains(&id) {
                continue;
            }
            let rank = (
                cached.cached_at.clone(),
                cached.provider_id == settings.quote_provider_id,
                cached.provider_id.clone(),
            );
            if latest
                .get(&id)
                .is_some_and(|(existing, _)| existing >= &rank)
            {
                continue;
            }
            let status = if cached.error.is_some() {
                QuoteStatus::Error
            } else if cached.stale {
                QuoteStatus::Stale
            } else {
                QuoteStatus::Ok
            };
            latest.insert(
                id,
                (
                    rank,
                    PublishedQuote {
                        quote: Quote {
                            market: cached.market,
                            symbol: cached.symbol,
                            name: cached.name,
                            quote_provider_id: cached.provider_id,
                            price: cached.price,
                            change_amount: cached.change_amount,
                            change_percent: cached.change_percent,
                            previous_close: cached.previous_close,
                            open: cached.open,
                            high: cached.high,
                            low: cached.low,
                            volume: cached.volume,
                            turnover_amount: cached.turnover_amount,
                            updated_at: cached.quote_updated_at,
                            currency: None,
                            trading_date: None,
                            trading_time: None,
                            status,
                        },
                        cached_at: Some(cached.cached_at),
                        published_at: None,
                        validity: Validity::Unavailable,
                    },
                ),
            );
        }
        for (id, (_, quote)) in latest {
            add(&mut rows, "quotes", &id, Row::Quotes(quote));
        }
        read_instrument_status(connection, &mut rows)?;

        add(
            &mut rows,
            "price_rules",
            "settings",
            Row::PriceRules(PriceRuleSettings {
                notifications_enabled: settings.notifications_enabled,
                notify_near_buy_enabled: settings.notify_near_buy_enabled,
                notify_near_sell_enabled: settings.notify_near_sell_enabled,
                near_price_threshold: settings.near_price_threshold,
                notification_cooldown_ms: settings.notification_cooldown_ms,
            }),
        );
        for state in db.load_alert_states()? {
            // Older target states remain in storage for evaluator continuity. Publish only
            // states whose target remains configured on the current card.
            let plan = rows.get(&format!("plans/{}", state.stock_card_id));
            let Some(Row::Plans(plan)) = plan.map(|record| &record.record) else {
                continue;
            };
            let target = match state.alert_kind.as_str() {
                "near_buy" => plan.planned_buy_price,
                "near_sell" => plan.planned_sell_price,
                _ => None,
            };
            if target != Some(state.target_price) {
                continue;
            }
            let key = format!(
                "{}/{}/{}",
                state.stock_card_id, state.alert_kind, state.target_price
            );
            add(
                &mut rows,
                "price_conditions",
                &key,
                Row::PriceConditions(PriceCondition {
                    stock_card_id: state.stock_card_id,
                    alert_kind: state.alert_kind,
                    target_price: state.target_price,
                    last_state: state.last_state,
                    last_entered_at: state.last_entered_at,
                    updated_at: state.updated_at,
                }),
            );
        }
        for subscription in db.load_technical_alert_subscriptions(None, false)? {
            let revision = subscription.current_revision;
            add(
                &mut rows,
                "technical_rules",
                &subscription.id.clone(),
                Row::TechnicalRules(TechnicalRule {
                    id: subscription.id,
                    stock_card_id: subscription.stock_card_id,
                    enabled: subscription.enabled,
                    revision_id: revision.id,
                    revision_number: revision.revision_number,
                    interval: revision.interval,
                    condition: revision.condition,
                    match_state: subscription.match_state,
                    evaluation_status: subscription.evaluation_status,
                    last_evaluated_bar_time: subscription.last_evaluated_bar_time,
                    technical_rules_version: revision.technical_rules_version,
                    alert_evaluator_contract_version: revision.alert_evaluator_contract_version,
                    updated_at: subscription.updated_at,
                }),
            );
        }
        read_events(connection, &mut rows)?;
        read_reports(connection, &mut rows)?;
        for status in query(connection, "SELECT provider_id,node_id,sync_state,COALESCE(completed_at,started_at)
            FROM market_snapshot_generations q
            WHERE generation_kind='QuoteSnapshot' AND rowid=(SELECT max(rowid) FROM market_snapshot_generations
              WHERE provider_id=q.provider_id AND node_id=q.node_id AND generation_kind=q.generation_kind)", |row| {
            Ok(ProviderSync { provider_id: row.get(0)?, node_id: row.get(1)?, sync_state: row.get(2)?, updated_at: row.get(3)? })
        })? {
            let id = identity(&status.provider_id, &status.node_id);
            add(&mut rows, "provider_sync", &id, Row::ProviderSync(status));
        }
        Ok(Self {
            rows,
            settings,
            positions,
        })
    }
}

pub fn identity(market: &str, symbol: &str) -> String {
    format!("{market}:{symbol}")
}

pub fn validity(
    price: Option<f64>,
    status: QuoteStatus,
    since: &str,
    stale_after_ms: i64,
    time: DateTime<Utc>,
) -> Validity {
    if price.is_none() {
        return Validity::Unavailable;
    }
    let timely = DateTime::parse_from_rfc3339(since)
        .ok()
        .is_some_and(|parsed| {
            let age = time.signed_duration_since(parsed).num_milliseconds();
            (-5_000..=stale_after_ms.max(0)).contains(&age)
        });
    if status == QuoteStatus::Ok && timely {
        Validity::Current
    } else {
        Validity::Stale
    }
}

pub fn age_ms(since: &str, time: DateTime<Utc>) -> Option<i64> {
    DateTime::parse_from_rfc3339(since)
        .ok()
        .map(|since| time.signed_duration_since(since).num_milliseconds())
}

fn query<T>(
    db: &Connection,
    sql: &str,
    map: impl FnMut(&SqlRow<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>, String> {
    let mut statement = db.prepare_cached(sql).map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], map)
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

fn json_column(row: &SqlRow<'_>, column: usize) -> rusqlite::Result<Value> {
    let value = row.get::<_, String>(column)?;
    serde_json::from_str(&value).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            column,
            rusqlite::types::Type::Text,
            Box::new(error),
        )
    })
}

fn read_events(db: &Connection, rows: &mut Rows) -> Result<(), String> {
    for event in query(db, "SELECT id,stock_card_id,market,symbol,alert_kind,target_price,current_price,notified_at,created_at FROM alert_events", |row| {
        Ok(PriceEvent {
            id: row.get(0)?, stock_card_id: row.get(1)?, market: row.get(2)?, symbol: row.get(3)?,
            alert_kind: row.get(4)?, target_price: row.get(5)?, current_price: row.get(6)?,
            notified_at: row.get(7)?, created_at: row.get(8)?,
        })
    })? {
        add(rows, "price_events", &event.id.clone(), Row::PriceEvents(event));
    }
    for event in query(db, "SELECT id,stock_card_id,market,symbol,subscription_id,revision_id,interval,condition_json,evidence_json,
        message_code,message_params_json,evaluation_mode,completed_bar_time,triggered_at,notification_status FROM technical_alert_events", |row| {
        Ok(TechnicalEvent {
            id: row.get(0)?, stock_card_id: row.get(1)?, market: row.get(2)?, symbol: row.get(3)?,
            subscription_id: row.get(4)?, revision_id: row.get(5)?, interval: row.get(6)?,
            condition: json_column(row, 7)?, evidence: json_column(row, 8)?, message_code: row.get(9)?,
            message_params: json_column(row,10)?, evaluation_mode: row.get(11)?, completed_bar_time: row.get(12)?,
            triggered_at: row.get(13)?, notification_status: row.get(14)?,
        })
    })? {
        add(rows, "technical_events", &event.id.clone(), Row::TechnicalEvents(event));
    }
    Ok(())
}

fn read_instrument_status(db: &Connection, rows: &mut Rows) -> Result<(), String> {
    for status in query(db, "SELECT w.market,w.symbol,g.provider_id,q.trading_status,q.source_updated_at,q.fetched_at
        FROM (SELECT DISTINCT market,symbol FROM stock_cards) w
        JOIN market_instruments i ON i.market=w.market AND i.symbol=w.symbol
        JOIN market_snapshot_generations g
          ON g.generation_kind='QuoteSnapshot' AND g.activation_state='active' AND g.sync_state='complete'
        JOIN market_quote_snapshots q ON q.instrument_id=i.instrument_id AND q.generation_id=g.generation_id
        ORDER BY CAST(q.fetched_at AS INTEGER), g.generation_id", |row| {
        Ok(InstrumentStatus {
            market: row.get(0)?, symbol: row.get(1)?, provider_id: row.get(2)?, trading_status: row.get(3)?,
            source_updated_at: row.get(4)?, fetched_at: row.get(5)?, freshness: String::new(),
        })
    })? {
        let id = format!("{}:{}", identity(&status.market, &status.symbol), status.provider_id);
        add(rows, "instrument_statuses", &id, Row::InstrumentStatuses(status));
    }
    Ok(())
}

fn read_reports(db: &Connection, rows: &mut Rows) -> Result<(), String> {
    for (kind, sql) in [
        (ReportKind::StockAi, "SELECT id,stock_card_id,created_at FROM stock_analysis_reports WHERE status='completed' OR status='success'"),
        (ReportKind::TechnicalAi, "SELECT id,stock_card_id,created_at FROM technical_ai_reports WHERE status='completed' OR status='success'"),
        (ReportKind::Research, "SELECT r.id,NULLIF(t.card,''),strftime('%Y-%m-%dT%H:%M:%SZ',r.created,'unixepoch')
            FROM research_runs r JOIN research_tasks t ON t.id=r.task_id WHERE r.status='completed'"),
    ] {
        for report in query(db, sql, |row| Ok(ReportIndex {
            kind, id: row.get(0)?, stock_card_id: row.get(1)?, created_at: row.get(2)?,
        }))? {
            let key = format!("{}/{}", kind.path(), report.id);
            add(rows, "reports", &key, Row::Reports(report));
        }
    }
    Ok(())
}

pub const MAX_REPORT_BYTES: usize = 2 * 1024 * 1024;

pub fn report(path: &Path, kind: ReportKind, id: String) -> Result<Report, ErrorCode> {
    let db = open(path).map_err(|_| ErrorCode::Unavailable)?;
    let (sql, markdown) = match kind {
        ReportKind::StockAi => ("SELECT length(CAST(result_json AS blob)),CASE WHEN length(CAST(result_json AS blob))<=?2 THEN result_json END
            FROM stock_analysis_reports WHERE id=?1 AND (status='success' OR status='completed')", false),
        ReportKind::TechnicalAi => ("SELECT length(CAST(result_json AS blob)),CASE WHEN length(CAST(result_json AS blob))<=?2 THEN result_json END
            FROM technical_ai_reports WHERE id=?1 AND (status='success' OR status='completed')", false),
        ReportKind::Research => ("SELECT length(CAST(report AS blob)),CASE WHEN length(CAST(report AS blob))<=?2 THEN report END
            FROM research_runs WHERE id=?1 AND status='completed'", true),
    };
    let (_, content) = db
        .connection
        .query_row(sql, rusqlite::params![id, MAX_REPORT_BYTES], |row| {
            Ok((row.get::<_, usize>(0)?, row.get::<_, Option<String>>(1)?))
        })
        .optional()
        .map_err(|_| ErrorCode::Unavailable)?
        .ok_or(ErrorCode::NotFound)?;
    let content = content.ok_or(ErrorCode::ResponseTooLarge)?;
    let result = if markdown {
        ReportResult::Markdown(content)
    } else {
        ReportResult::Json(serde_json::from_str(&content).map_err(|_| ErrorCode::Unavailable)?)
    };
    Ok(Report { id, kind, result })
}
