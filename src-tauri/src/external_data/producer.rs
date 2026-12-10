use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::Deserialize;
use uuid::Uuid;

use crate::market_intelligence::{freshness_at, AGING_MAX_AGE_MS, FRESH_MAX_AGE_MS};

use super::contract::*;
use super::projection::{self, Persisted, Rows};

const HEARTBEAT_TTL: Duration = Duration::from_secs(20);
const MAX_SOURCE_ROWS: usize = 4_000;
const MAX_TECHNICAL_ROWS: usize = 256;
const TECHNICAL_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const SESSION_TTL_MS: i64 = 90_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Heartbeat {
    pub session: Uuid,
    pub started_at: u64,
    pub state: ProducerState,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub session: Uuid,
    pub revision: u64,
    pub quotes: Option<Vec<Quote>>,
    pub refresh: Option<Refresh>,
    pub sessions: Option<Vec<MarketSession>>,
    pub active: Option<bool>,
    pub profits: Option<Vec<PositionProfit>>,
    pub totals: Option<Vec<ProfitTotal>>,
    pub technical: Option<TechnicalResult>,
}

#[derive(Default)]
pub struct Producer {
    pub version: u64,
    pub last: Option<Instant>,
    heartbeat: Option<Heartbeat>,
    heartbeat_at: Option<String>,
    revision: u64,
    pub active: Option<bool>,
    pub refresh: Option<Refresh>,
    quotes: BTreeMap<String, (Quote, String)>,
    sessions: Vec<MarketSession>,
    profits: Vec<PositionProfit>,
    totals: Vec<ProfitTotal>,
    technical: BTreeMap<String, (Instant, String, TechnicalResult)>,
}

impl Producer {
    pub fn online(&self) -> bool {
        self.last.is_some_and(|last| last.elapsed() < HEARTBEAT_TTL)
            && self.heartbeat_at.as_ref().is_some_and(|seen| {
                projection::age_ms(seen, Utc::now())
                    .is_some_and(|age| (-5_000..HEARTBEAT_TTL.as_millis() as i64).contains(&age))
            })
    }

    pub fn heartbeat(&mut self, heartbeat: Heartbeat) -> bool {
        if let Some(last) = &self.heartbeat {
            if last.session != heartbeat.session {
                if heartbeat.started_at <= last.started_at && self.online() {
                    return false;
                }
                let version = self.version;
                *self = Self {
                    version,
                    ..Self::default()
                };
            }
        }
        self.heartbeat = Some(heartbeat);
        self.heartbeat_at = Some(projection::now());
        self.last = Some(Instant::now());
        self.version = self.version.wrapping_add(1);
        true
    }

    pub fn frame(&mut self, frame: Frame) -> Result<(), &'static str> {
        if self
            .heartbeat
            .as_ref()
            .is_none_or(|heartbeat| heartbeat.session != frame.session)
        {
            return Err("producer_session_changed");
        }
        if frame.revision <= self.revision {
            return Ok(());
        }
        if frame
            .quotes
            .as_ref()
            .is_some_and(|rows| rows.len() > MAX_SOURCE_ROWS)
            || frame
                .sessions
                .as_ref()
                .is_some_and(|rows| rows.len() > MAX_SOURCE_ROWS)
            || frame
                .profits
                .as_ref()
                .is_some_and(|rows| rows.len() > MAX_SOURCE_ROWS)
            || frame.totals.as_ref().is_some_and(|rows| rows.len() > 10)
            || frame
                .technical
                .as_ref()
                .is_some_and(|row| serde_json::to_vec(row).is_ok_and(|body| body.len() > 64 * 1024))
        {
            return Err("producer_capacity");
        }
        if let Some(quotes) = frame.quotes {
            let now = projection::now();
            let mut result = BTreeMap::new();
            for quote in quotes {
                let key = projection::identity(&quote.market, &quote.symbol);
                let published = self
                    .quotes
                    .get(&key)
                    .filter(|(prior, _)| prior == &quote)
                    .map(|(_, old)| old.clone())
                    .unwrap_or_else(|| now.clone());
                result.insert(key, (quote, published));
            }
            self.quotes = result;
        }
        if let Some(refresh) = frame.refresh {
            self.refresh = Some(refresh);
        }
        if let Some(active) = frame.active {
            self.active = Some(active);
        }
        if let Some(sessions) = frame.sessions {
            self.sessions = sessions;
        }
        if let Some(profits) = frame.profits {
            self.profits = profits;
        }
        if let Some(totals) = frame.totals {
            self.totals = totals;
        }
        if let Some(technical) = frame.technical {
            let id = format!(
                "{}:{}",
                projection::identity(&technical.market, &technical.symbol),
                technical.interval
            );
            self.technical
                .insert(id, (Instant::now(), projection::now(), technical));
            if self.technical.len() > MAX_TECHNICAL_ROWS {
                if let Some(key) = self
                    .technical
                    .iter()
                    .min_by_key(|(_, (at, _, _))| at)
                    .map(|(key, _)| key.clone())
                {
                    self.technical.remove(&key);
                }
            }
        }
        self.revision = frame.revision;
        self.version = self.version.wrapping_add(1);
        Ok(())
    }

    pub fn expire_technical(&mut self) {
        let previous = self.technical.len();
        self.technical
            .retain(|_, (seen, _, _)| seen.elapsed() < TECHNICAL_TTL);
        if previous != self.technical.len() {
            self.version = self.version.wrapping_add(1);
        }
    }

    pub fn compose(&self, persisted: &Persisted) -> Rows {
        let mut rows = persisted.rows.clone();
        let clock = Utc::now();
        let online = self.online();
        let stale_after_ms = persisted.settings.stale_after_ms;
        let mut validities = HashMap::new();
        let cards: HashMap<_, _> = persisted
            .rows
            .values()
            .filter_map(|record| match &record.record {
                Row::Cards(card) => Some((
                    card.id.as_str(),
                    projection::identity(&card.market, &card.symbol),
                )),
                _ => None,
            })
            .collect();
        let watched: HashSet<_> = cards.values().collect();

        for (id, (quote, published_at)) in &self.quotes {
            if !watched.contains(id) {
                continue;
            }
            let existing = rows.get(&format!("quotes/{id}"));
            let cached_at = existing.and_then(|record| match &record.record {
                Row::Quotes(existing)
                    if existing.quote.updated_at == quote.updated_at
                        && existing.quote.quote_provider_id == quote.quote_provider_id
                        && existing.quote.price == quote.price =>
                {
                    existing.cached_at.clone()
                }
                _ => None,
            });
            projection::add(
                &mut rows,
                "quotes",
                id,
                Row::Quotes(PublishedQuote {
                    quote: quote.clone(),
                    cached_at,
                    published_at: Some(published_at.clone()),
                    validity: Validity::Unavailable,
                }),
            );
        }
        for record in rows.values_mut() {
            if matches!(record.record, Row::InstrumentStatuses(_)) {
                let Row::InstrumentStatuses(status) = &mut Arc::make_mut(record).record else {
                    unreachable!()
                };
                status.freshness =
                    freshness_at(status.source_updated_at.as_deref(), &status.fetched_at);
            }
            if matches!(record.record, Row::Quotes(_)) {
                let Row::Quotes(published) = &mut Arc::make_mut(record).record else {
                    unreachable!()
                };
                let quote = &published.quote;
                let validity = projection::validity(
                    quote.price,
                    quote.status,
                    &quote.updated_at,
                    stale_after_ms,
                    clock,
                );
                published.validity = validity;
                validities.insert(
                    projection::identity(&quote.market, &quote.symbol),
                    (validity, quote.updated_at.clone()),
                );
            }
        }

        for session in &self.sessions {
            let id = projection::identity(&session.market, &session.symbol);
            if watched.contains(&id) {
                let mut session = session.clone();
                session.validity = if session.trading.is_none() {
                    Validity::Unavailable
                } else if online
                    && projection::age_ms(&session.observed_at, clock)
                        .is_some_and(|age| age < SESSION_TTL_MS)
                {
                    Validity::Current
                } else {
                    Validity::Stale
                };
                projection::add(
                    &mut rows,
                    "market_sessions",
                    &id,
                    Row::MarketSessions(session),
                );
            }
        }
        let mut unavailable_totals = HashSet::new();
        for profit in &self.profits {
            let id = &profit.stock_card_id;
            let Some(identity) = cards.get(id.as_str()) else {
                continue;
            };
            let Some(record) = persisted.rows.get(&format!("positions/{id}")) else {
                continue;
            };
            let Row::Positions(position) = &record.record else {
                continue;
            };
            let current_quote = validities.get(identity).is_some_and(|(validity, date)| {
                *validity == Validity::Current && profit.quote_updated_at.as_ref() == Some(date)
            });
            let mut profit = profit.clone();
            if !current_quote || !online {
                profit.unrealized_profit = None;
                if !position.is_closed || !online {
                    profit.cumulative_profit = None;
                    unavailable_totals.insert(profit.currency.clone());
                }
            }
            profit.validity =
                if profit.unrealized_profit.is_some() || profit.cumulative_profit.is_some() {
                    Validity::Current
                } else {
                    Validity::Unavailable
                };
            projection::add(
                &mut rows,
                "position_profits",
                id,
                Row::PositionProfits(profit),
            );
        }
        for total in &self.totals {
            let mut total = total.clone();
            if unavailable_totals.contains(&total.currency) || !online {
                total.cents = None;
            }
            total.validity = if total.cents.is_some() {
                Validity::Current
            } else {
                Validity::Unavailable
            };
            projection::add(
                &mut rows,
                "profit_totals",
                &total.currency.clone(),
                Row::ProfitTotals(total),
            );
        }
        for (id, (_, published_at, technical)) in &self.technical {
            if watched.contains(&projection::identity(&technical.market, &technical.symbol)) {
                projection::add(
                    &mut rows,
                    "technical_results",
                    id,
                    Row::TechnicalResults(Box::new(PublishedTechnical {
                        result: technical.clone(),
                        published_at: published_at.clone(),
                        validity: if online {
                            Validity::Current
                        } else {
                            Validity::Stale
                        },
                    })),
                );
            }
        }
        let settings = &persisted.settings;
        projection::add(
            &mut rows,
            "runtime",
            "app",
            Row::Runtime(Runtime {
                app_version: env!("CARGO_PKG_VERSION").to_string(),
                producer: ProducerStatus {
                    online,
                    last_heartbeat_at: self.heartbeat_at.clone(),
                    state: self.heartbeat.as_ref().map(|status| status.state),
                },
                quote_provider_id: Some(settings.quote_provider_id.clone()),
                auto_refresh_mode: settings
                    .auto_refresh_mode
                    .map(|mode| format!("{mode:?}").to_lowercase()),
                auto_refresh_active: online.then_some(self.active).flatten(),
                last_refresh: self.refresh.clone(),
                stale_after_ms: Some(stale_after_ms),
            }),
        );
        rows
    }

    pub fn next_evaluation(&self, rows: &Rows, stale_after_ms: i64) -> Option<i64> {
        let clock = Utc::now().timestamp_millis();
        let until = |since: &str, interval: i64| {
            chrono::DateTime::parse_from_rfc3339(since)
                .ok()
                .map(|time| {
                    time.timestamp_millis()
                        .saturating_add(interval)
                        .saturating_add(1)
                })
        };
        let freshness = rows.values().filter_map(|record| match &record.record {
            Row::Quotes(published) if published.validity == Validity::Current => {
                until(&published.quote.updated_at, stale_after_ms)
            }
            Row::MarketSessions(session) if session.validity == Validity::Current => {
                until(&session.observed_at, SESSION_TTL_MS)
            }
            Row::InstrumentStatuses(status) if status.freshness != "Stale" => {
                let age = if status.freshness == "Fresh" {
                    FRESH_MAX_AGE_MS
                } else {
                    AGING_MAX_AGE_MS
                };
                status
                    .source_updated_at
                    .as_deref()
                    .and_then(|time| time.parse::<i64>().ok())
                    .or_else(|| status.fetched_at.parse().ok())
                    .map(|time| time.saturating_add(age as i64).saturating_add(1))
            }
            _ => None,
        });
        freshness
            .chain(self.technical.values().map(|(seen, _, _)| {
                clock
                    .saturating_add(TECHNICAL_TTL.saturating_sub(seen.elapsed()).as_millis() as i64)
            }))
            .min()
    }
}
