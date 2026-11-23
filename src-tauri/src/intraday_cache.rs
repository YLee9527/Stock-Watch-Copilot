use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, time::Duration};
use tauri::{AppHandle, Manager};

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    time: String,
    price: f64,
    average_price: Option<f64>,
    volume: Option<f64>,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Series {
    market: String,
    symbol: String,
    kind: String,
    provider_symbol: String,
    chart_provider_id: String,
    trading_date: String,
    previous_close: Option<f64>,
    updated_at: String,
    points: Vec<Point>,
}
fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn init(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS intraday_cache (
        market TEXT NOT NULL,symbol TEXT NOT NULL,provider TEXT NOT NULL,trading_date TEXT NOT NULL,
        updated_at TEXT NOT NULL,payload TEXT NOT NULL,saved_at INTEGER NOT NULL,
        PRIMARY KEY(market,symbol,provider,trading_date));",
    )
    .map_err(error)
}
fn open(app: &AppHandle) -> Result<Connection, String> {
    let root = app.path().app_data_dir().map_err(error)?;
    std::fs::create_dir_all(&root).map_err(error)?;
    let db = Connection::open(root.join("intraday-cache.sqlite3")).map_err(error)?;
    db.busy_timeout(Duration::from_secs(3)).map_err(error)?;
    init(&db)?;
    Ok(db)
}
fn validate_key(db: &Connection, market: &str, symbol: &str, date: &str) -> Result<(), String> {
    let valid_date: bool = db
        .query_row("SELECT coalesce(date(?1,'+0 days')=?1,0)", [date], |r| {
            r.get(0)
        })
        .map_err(error)?;
    if !matches!(market, "SH" | "SZ" | "BJ" | "ETF" | "HK" | "US")
        || symbol.is_empty()
        || symbol.len() > 32
        || !symbol
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
        || date.len() != 10
        || !valid_date
    {
        return Err("Invalid intraday cache identity".into());
    }
    Ok(())
}
fn validate(db: &Connection, series: &Series) -> Result<(), String> {
    validate_key(db, &series.market, &series.symbol, &series.trading_date)?;
    if series.kind != "intraday"
        || !matches!(
            series.chart_provider_id.as_str(),
            "sina" | "tencent" | "eastmoney" | "tonghuashun"
        )
        || series.provider_symbol.len() > 64
        || series.points.is_empty()
        || series.points.len() > 1500
        || series
            .previous_close
            .is_some_and(|n| !n.is_finite() || n <= 0.0)
        || series.points.iter().any(|p| {
            !p.price.is_finite()
                || p.price <= 0.0
                || p.time.len() > 32
                || !p.time.ends_with('Z')
                || p.average_price.is_some_and(|n| !n.is_finite() || n <= 0.0)
                || p.volume.is_some_and(|n| !n.is_finite() || n < 0.0)
        })
    {
        return Err("Invalid intraday cache series".into());
    }
    Ok(())
}
fn read(
    db: &Connection,
    market: &str,
    symbol: &str,
    date: &str,
    providers: &[String],
) -> Result<Option<Series>, String> {
    validate_key(db, market, symbol, date)?;
    if providers.len() > 4
        || providers
            .iter()
            .any(|p| !matches!(p.as_str(), "sina" | "tencent" | "eastmoney" | "tonghuashun"))
    {
        return Err("Invalid intraday cache sources".into());
    }
    let mut latest: Option<Series> = None;
    for provider in providers {
        let payload: Option<String> = db.query_row("SELECT payload FROM intraday_cache WHERE market=? AND symbol=? AND provider=? AND trading_date=?", params![market,symbol,provider,date], |r| r.get(0)).optional().map_err(error)?;
        if let Some(value) = payload
            .filter(|s| s.len() <= 256 * 1024)
            .and_then(|s| serde_json::from_str::<Series>(&s).ok())
        {
            if value.market == market
                && value.symbol == symbol
                && value.trading_date == date
                && value.chart_provider_id == *provider
                && validate(db, &value).is_ok()
                && latest
                    .as_ref()
                    .is_none_or(|s| value.updated_at > s.updated_at)
            {
                latest = Some(value);
            }
        }
    }
    Ok(latest)
}
fn save(db: &mut Connection, mut series: Series) -> Result<Series, String> {
    validate(db, &series)?;
    let tx = db.transaction().map_err(error)?;
    let previous = read(
        &tx,
        &series.market,
        &series.symbol,
        &series.trading_date,
        std::slice::from_ref(&series.chart_provider_id),
    )?;
    let mut points: BTreeMap<String, Point> = BTreeMap::new();
    if let Some(previous) = previous {
        if series.previous_close.is_none() {
            series.previous_close = previous.previous_close;
        }
        points.extend(previous.points.into_iter().map(|p| (p.time.clone(), p)));
    }
    points.extend(series.points.into_iter().map(|p| (p.time.clone(), p)));
    series.points = points.into_values().collect();
    series.updated_at = series.points.last().unwrap().time.clone();
    validate(&tx, &series)?;
    let payload = serde_json::to_string(&series).map_err(error)?;
    if payload.len() > 256 * 1024 {
        return Err("Intraday cache payload too large".into());
    }
    tx.execute("INSERT INTO intraday_cache VALUES(?1,?2,?3,?4,?5,?6,unixepoch()) ON CONFLICT(market,symbol,provider,trading_date) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload,saved_at=excluded.saved_at", params![series.market,series.symbol,series.chart_provider_id,series.trading_date,series.updated_at,payload]).map_err(error)?;
    tx.execute(
        "DELETE FROM intraday_cache WHERE market=?1 AND trading_date<>?2",
        params![series.market, series.trading_date],
    )
    .map_err(error)?;
    tx.execute("DELETE FROM intraday_cache WHERE rowid IN (SELECT rowid FROM intraday_cache ORDER BY saved_at DESC,rowid DESC LIMIT -1 OFFSET 500)", []).map_err(error)?;
    tx.commit().map_err(error)?;
    Ok(series)
}
#[tauri::command]
pub fn load_card_intraday_cache(
    app: AppHandle,
    market: String,
    symbol: String,
    trading_date: String,
    providers: Vec<String>,
) -> Result<Option<Series>, String> {
    read(&open(&app)?, &market, &symbol, &trading_date, &providers)
}
#[tauri::command]
pub fn save_card_intraday_cache(app: AppHandle, series: Series) -> Result<Series, String> {
    save(&mut open(&app)?, series)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(date: &str, minutes: &[&str]) -> Series {
        Series {
            market: "SZ".into(),
            symbol: "000960".into(),
            kind: "intraday".into(),
            provider_symbol: "sz000960".into(),
            chart_provider_id: "tencent".into(),
            trading_date: date.into(),
            previous_close: Some(23.0),
            updated_at: "".into(),
            points: minutes
                .iter()
                .map(|m| Point {
                    time: format!("{date}T{m}:00.000Z"),
                    price: 22.37,
                    average_price: None,
                    volume: Some(10.0),
                })
                .collect(),
        }
    }
    #[test]
    fn merges_minutes_and_isolates_sources_and_dates() {
        let mut db = Connection::open_in_memory().unwrap();
        init(&db).unwrap();
        save(&mut db, sample("2026-11-13", &["01:30", "01:31"])).unwrap();
        let result = save(&mut db, sample("2026-11-13", &["01:31", "01:32"])).unwrap();
        assert_eq!(result.points.len(), 3);
        assert!(read(&db, "SZ", "000960", "2026-11-13", &["sina".into()])
            .unwrap()
            .is_none());
        assert!(read(&db, "SZ", "000960", "2026-11-14", &["tencent".into()])
            .unwrap()
            .is_none());
        assert_eq!(
            read(&db, "SZ", "000960", "2026-11-13", &["tencent".into()])
                .unwrap()
                .unwrap()
                .points
                .len(),
            3
        );
        assert!(save(&mut db, sample("2026-02-30", &["01:30"])).is_err());
        assert_eq!(
            read(&db, "SZ", "000960", "2026-11-13", &["tencent".into()])
                .unwrap()
                .unwrap()
                .points
                .len(),
            3
        );
        save(&mut db, sample("2026-11-16", &["01:30"])).unwrap();
        assert!(read(&db, "SZ", "000960", "2026-11-13", &["tencent".into()])
            .unwrap()
            .is_none());
    }
    #[test]
    fn caches_new_providers_by_source() {
        let mut db = Connection::open_in_memory().unwrap();
        init(&db).unwrap();
        let date = "2026-11-13";
        for provider in ["eastmoney", "tonghuashun"] {
            let mut series = sample(date, &["01:30"]);
            series.chart_provider_id = provider.into();
            save(&mut db, series).unwrap();
        }
        for provider in ["eastmoney", "tonghuashun"] {
            let loaded = read(&db, "SZ", "000960", date, &[provider.into()])
                .unwrap()
                .unwrap();
            assert_eq!(loaded.chart_provider_id, provider);
        }
    }
    #[test]
    fn saved_series_survives_reopening_the_database() {
        let path = std::env::temp_dir().join(format!(
            "intraday-reopen-{}-{}.sqlite3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        {
            let mut db = Connection::open(&path).unwrap();
            init(&db).unwrap();
            save(&mut db, sample("2026-11-13", &["01:30", "01:31"])).unwrap();
        }
        {
            let db = Connection::open(&path).unwrap();
            init(&db).unwrap();
            let saved = read(&db, "SZ", "000960", "2026-11-13", &["tencent".into()])
                .unwrap()
                .unwrap();
            assert_eq!(saved.points.len(), 2);
            assert_eq!(saved.updated_at, "2026-11-13T01:31:00.000Z");
        }
        std::fs::remove_file(path).unwrap();
    }
}
