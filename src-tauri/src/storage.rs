use std::{
    fs,
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

const INITIAL_SCHEMA_VERSION: &str = "001_initial_storage";
const LEGACY_LOCAL_STORAGE_VERSION: &str = "legacy_local_storage_v1";
const SETTINGS_ID: &str = "default";

pub struct AppStorage {
    db: Mutex<StorageDb>,
}

impl AppStorage {
    pub fn new(path: &Path) -> Result<Self, String> {
        Ok(Self {
            db: Mutex::new(StorageDb::open(path)?),
        })
    }

    fn with_db<T>(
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
    connection: Connection,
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockCardPayload {
    pub id: String,
    pub lane_id: String,
    pub market: String,
    pub symbol: String,
    pub name: Option<String>,
    pub planned_buy_price: Option<f64>,
    pub planned_sell_price: Option<f64>,
    pub pinned: bool,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsPayload {
    pub active_provider_id: String,
    pub fallback_provider_ids: Vec<String>,
    pub refresh_interval_ms: i64,
    pub auto_refresh_enabled: bool,
    pub request_timeout_ms: i64,
    pub near_price_threshold: f64,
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

    pub fn load_business_state(
        &mut self,
        legacy_state: Option<BusinessStatePayload>,
    ) -> Result<LoadBusinessStateResponse, String> {
        let legacy_imported = self.import_legacy_if_eligible(legacy_state)?;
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
                    id, lane_id, market, symbol, name, planned_buy_price, planned_sell_price,
                    pinned, sort_order, created_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    card.id,
                    card.lane_id,
                    card.market,
                    card.symbol,
                    name,
                    card.planned_buy_price,
                    card.planned_sell_price,
                    bool_to_int(card.pinned),
                    card.sort_order,
                    card.created_at,
                    card.updated_at
                ],
            )
            .map_err(|error| format!("failed to insert stock card: {error}"))?;
        }

        let fallback_provider_ids = serde_json::to_string(&state.settings.fallback_provider_ids)
            .map_err(|error| format!("failed to encode fallback providers: {error}"))?;
        tx.execute(
            "INSERT INTO app_settings (
                id, active_provider_id, fallback_provider_ids, refresh_interval_ms,
                auto_refresh_enabled, request_timeout_ms, near_price_threshold, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                SETTINGS_ID,
                state.settings.active_provider_id,
                fallback_provider_ids,
                state.settings.refresh_interval_ms,
                bool_to_int(state.settings.auto_refresh_enabled),
                state.settings.request_timeout_ms,
                state.settings.near_price_threshold,
                now_iso()
            ],
        )
        .map_err(|error| format!("failed to insert app settings: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit business state: {error}"))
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

        if self.migration_applied(INITIAL_SCHEMA_VERSION)? {
            return Ok(());
        }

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
                refresh_interval_ms INTEGER NOT NULL,
                auto_refresh_enabled INTEGER NOT NULL,
                request_timeout_ms INTEGER NOT NULL,
                near_price_threshold REAL NOT NULL,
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
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![INITIAL_SCHEMA_VERSION, now_iso()],
        )
        .map_err(|error| format!("failed to record initial migration: {error}"))?;

        tx.commit()
            .map_err(|error| format!("failed to commit initial migration: {error}"))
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

    fn load_lanes(&self) -> Result<Vec<StockLanePayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT id, name, sort_order, created_at, updated_at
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
                })
            })
            .map_err(|error| format!("failed to load stock lanes: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read stock lane row: {error}"))
    }

    fn load_cards(&self) -> Result<Vec<StockCardPayload>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT id, lane_id, market, symbol, name, planned_buy_price, planned_sell_price,
                    pinned, sort_order, created_at, updated_at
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
                    planned_buy_price: row.get(5)?,
                    planned_sell_price: row.get(6)?,
                    pinned: int_to_bool(row.get::<_, i64>(7)?),
                    sort_order: row.get(8)?,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                })
            })
            .map_err(|error| format!("failed to load stock cards: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("failed to read stock card row: {error}"))
    }

    fn load_settings(&self) -> Result<AppSettingsPayload, String> {
        self.connection
            .query_row(
                "SELECT active_provider_id, fallback_provider_ids, refresh_interval_ms,
                    auto_refresh_enabled, request_timeout_ms, near_price_threshold
                FROM app_settings
                WHERE id = ?1",
                params![SETTINGS_ID],
                |row| {
                    let fallback_provider_ids: String = row.get(1)?;
                    Ok(AppSettingsPayload {
                        active_provider_id: row.get(0)?,
                        fallback_provider_ids: serde_json::from_str(&fallback_provider_ids)
                            .unwrap_or_default(),
                        refresh_interval_ms: row.get(2)?,
                        auto_refresh_enabled: int_to_bool(row.get::<_, i64>(3)?),
                        request_timeout_ms: row.get(4)?,
                        near_price_threshold: row.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(|error| format!("failed to load app settings: {error}"))?
            .ok_or_else(|| "app settings row is missing".to_string())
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
pub fn load_business_state(
    storage: tauri::State<'_, AppStorage>,
    legacy_state: Option<BusinessStatePayload>,
) -> Result<LoadBusinessStateResponse, String> {
    storage.with_db(|db| db.load_business_state(legacy_state))
}

#[tauri::command]
pub fn save_business_state(
    storage: tauri::State<'_, AppStorage>,
    state: BusinessStatePayload,
) -> Result<(), String> {
    storage.with_db(|db| db.save_business_state(state))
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

    #[test]
    fn creates_schema_and_records_initial_migration() {
        let db = test_db();

        assert!(db.migration_applied(INITIAL_SCHEMA_VERSION).unwrap());
        assert_eq!(db.table_count("stock_lanes").unwrap(), 0);
    }

    #[test]
    fn saves_and_loads_business_state() {
        let mut db = test_db();
        db.save_business_state(sample_state()).unwrap();

        let loaded = db.load_business_state(None).unwrap().state.unwrap();

        assert_eq!(loaded.lanes[0].id, "lane-a");
        assert_eq!(loaded.cards[0].name.as_deref(), Some("比亚迪"));
        assert_eq!(loaded.settings.active_provider_id, "tencent");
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

    fn test_db() -> StorageDb {
        let millis = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("stock-watch-storage-test-{millis}.sqlite3"));
        StorageDb::open(&path).unwrap()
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
            }],
            cards: vec![StockCardPayload {
                id: "card-a".to_string(),
                lane_id: lane_id.to_string(),
                market: "SZ".to_string(),
                symbol: "002594".to_string(),
                name: Some("比亚迪".to_string()),
                planned_buy_price: Some(180.0),
                planned_sell_price: None,
                pinned: true,
                sort_order: 0,
                created_at: "2026-06-02T00:00:00.000Z".to_string(),
                updated_at: "2026-06-02T00:00:00.000Z".to_string(),
            }],
            settings: AppSettingsPayload {
                active_provider_id: "tencent".to_string(),
                fallback_provider_ids: vec!["sina".to_string(), "mock".to_string()],
                refresh_interval_ms: 3000,
                auto_refresh_enabled: true,
                request_timeout_ms: 5000,
                near_price_threshold: 0.01,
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
}
