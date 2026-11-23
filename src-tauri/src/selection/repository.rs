use super::{engine, types::*};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub const MAX_RUNS: i64 = 100;
const MAX_BYTES: i64 = 256 * 1024 * 1024;

pub fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS selection_runs(
        id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE,
        created_at_ms INTEGER NOT NULL, name TEXT NOT NULL,
        fingerprint TEXT NOT NULL, payload TEXT NOT NULL
    ); CREATE INDEX IF NOT EXISTS selection_history ON selection_runs(created_at_ms DESC,id);
    CREATE TABLE IF NOT EXISTS selection_configs(
        id TEXT PRIMARY KEY CHECK(id='default'), provider_id TEXT NOT NULL, request TEXT NOT NULL
    );",
    )
    .map_err(err)?;
    super::company_leads::initialize(db)?;
    super::drafts::initialize(db)?;
    super::batches::initialize(db)?;
    super::studies::initialize(db)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SavedRun {
    pub id: String,
    pub created_at_ms: i64,
    pub name: String,
    pub fingerprint: String,
    pub request: SelectionRequest,
    pub input: FrozenUniverse,
    pub result: SelectionResult,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryRow {
    pub id: String,
    pub created_at_ms: i64,
    pub name: String,
    pub strategy_id: String,
    pub market_date: Option<String>,
    pub mode: SnapshotMode,
    pub preview: bool,
    pub matching: usize,
    pub preview_matching: usize,
}

pub fn get(db: &Connection, id: &str) -> Result<SavedRun, String> {
    let raw: String = db
        .query_row("SELECT payload FROM selection_runs WHERE id=?", [id], |r| {
            r.get(0)
        })
        .map_err(err)?;
    let run: SavedRun = serde_json::from_str(&raw).map_err(err)?;
    verify(&run)?;
    Ok(run)
}

pub fn existing(db: &Connection, key: &str) -> Result<Option<SavedRun>, String> {
    let id: Option<String> = db
        .query_row(
            "SELECT id FROM selection_runs WHERE request_key=?",
            [key],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    id.map(|id| get(db, &id)).transpose()
}

pub fn save(
    db: &mut Connection,
    key: &str,
    input: FrozenUniverse,
    request: SelectionRequest,
) -> Result<SavedRun, String> {
    if key.is_empty()
        || key.len() > 100
        || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        return Err("invalid_request_key".into());
    }
    if let Some(run) = existing(db, key)? {
        // A duplicate click returns the committed run, but a reused key cannot change its request.
        if serde_json::to_value(&run.request).map_err(err)?
            != serde_json::to_value(&request).map_err(err)?
        {
            return Err("request_key_conflict".into());
        }
        return Ok(run);
    }
    let result = engine::screen(&input, &request)?;
    let fingerprint = engine::fingerprint(&input, &request)?;
    let (id, now): (String, i64) = db
        .query_row(
            "SELECT lower(hex(randomblob(16))), unixepoch()*1000",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    let run = SavedRun {
        id,
        created_at_ms: now,
        name: "".into(),
        fingerprint,
        request,
        input,
        result,
    };
    let payload = serde_json::to_string(&run).map_err(err)?;
    let tx = db.transaction().map_err(err)?;
    let (count, bytes): (i64, i64) = tx
        .query_row(
            "SELECT count(*),coalesce(sum(length(CAST(payload AS BLOB))),0) FROM selection_runs",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    if count >= MAX_RUNS || bytes + payload.len() as i64 > MAX_BYTES {
        return Err("selection_history_quota_reached".into());
    }
    tx.execute("INSERT INTO selection_runs(id,request_key,created_at_ms,name,fingerprint,payload) VALUES(?1,?2,?3,?4,?5,?6)",
        params![run.id,key,run.created_at_ms,run.name,run.fingerprint,payload]).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(run)
}

pub fn history(db: &Connection) -> Result<Vec<HistoryRow>, String> {
    let mut stmt = db
        .prepare("SELECT payload FROM selection_runs ORDER BY created_at_ms DESC,id LIMIT 100")
        .map_err(err)?;
    let raws = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    raws.into_iter()
        .map(|raw| {
            let run: SavedRun = serde_json::from_str(&raw).map_err(err)?;
            Ok(HistoryRow {
                id: run.id,
                created_at_ms: run.created_at_ms,
                name: run.name,
                strategy_id: run.request.strategy_id,
                market_date: run.input.market_date,
                mode: run.input.mode,
                preview: run.request.preview,
                matching: run.result.coverage.matching,
                preview_matching: run.result.coverage.preview_matching,
            })
        })
        .collect()
}

pub fn rename(db: &Connection, id: &str, name: &str) -> Result<(), String> {
    let name = name.trim();
    if name.chars().count() > 80 {
        return Err("history_name_too_long".into());
    }
    let mut run = get(db, id)?;
    run.name = name.into();
    db.execute(
        "UPDATE selection_runs SET name=?1,payload=?2 WHERE id=?3",
        params![name, serde_json::to_string(&run).map_err(err)?, id],
    )
    .map_err(err)?;
    Ok(())
}

pub fn verify(run: &SavedRun) -> Result<(), String> {
    if run.fingerprint != engine::fingerprint(&run.input, &run.request)? {
        return Err("selection_input_integrity_error".into());
    }
    let result = engine::screen(&run.input, &run.request)?;
    if serde_json::to_value(result).map_err(err)?
        != serde_json::to_value(&run.result).map_err(err)?
    {
        return Err("selection_result_integrity_error".into());
    }
    Ok(())
}

pub fn validate_backup(rows: &[serde_json::Map<String, serde_json::Value>]) -> Result<(), String> {
    if rows.len() as i64 > MAX_RUNS {
        return Err("selection_history_quota_reached".into());
    }
    let mut ids = std::collections::BTreeSet::new();
    let mut keys = std::collections::BTreeSet::new();
    let mut bytes = 0_i64;
    for row in rows {
        let raw = row
            .get("payload")
            .and_then(|v| v.as_str())
            .ok_or("selection_backup_payload_missing")?;
        bytes += raw.len() as i64;
        if bytes > MAX_BYTES {
            return Err("selection_history_quota_reached".into());
        }
        let run: SavedRun = serde_json::from_str(raw).map_err(err)?;
        verify(&run)?;
        let key = row
            .get("request_key")
            .and_then(|v| v.as_str())
            .ok_or("selection_backup_key_missing")?;
        if !ids.insert(run.id.clone())
            || !keys.insert(key)
            || key.is_empty()
            || key.len() > 100
            || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
            || run.name.chars().count() > 80
            || run.id.len() != 32
            || !run.id.bytes().all(|c| c.is_ascii_hexdigit())
            || row.get("id").and_then(|v| v.as_str()) != Some(&run.id)
            || row.get("name").and_then(|v| v.as_str()) != Some(&run.name)
            || row.get("fingerprint").and_then(|v| v.as_str()) != Some(&run.fingerprint)
            || row.get("created_at_ms").and_then(|v| v.as_i64()) != Some(run.created_at_ms)
        {
            return Err("selection_backup_metadata_mismatch".into());
        }
    }
    Ok(())
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> (FrozenUniverse, SelectionRequest) {
        let quote = serde_json::from_value(serde_json::json!({
            "instrumentId":"CN:SH:600000","market":"SH","symbol":"600000","name":"fixture","providerSymbol":"sh600000",
            "price":10,"previousClose":10,"changeAmount":0,"changePercent":0,"volume":1,"amount":10,"turnoverRate":1,
            "pe":{"status":"missing","value":null,"basis":"sourceReported"},"pb":{"status":"missing","value":null,"basis":"sourceReported"},
            "marketCap":null,"floatMarketCap":null,"tradingStatus":"Unknown","freshness":"Stale","sourceUpdatedAt":null,"fetchedAt":"1"
        })).unwrap();
        (
            FrozenUniverse {
                version: 1,
                provider_id: "fixture".into(),
                node_id: "hs_a".into(),
                quote_generation_id: "q".into(),
                membership_generation_id: "m".into(),
                market_date: None,
                information_cutoff_ms: 100,
                captured_at_ms: 100,
                mode: SnapshotMode::Intraday,
                complete: true,
                completed_session: false,
                calendar_verified: false,
                license_verified: false,
                rows: vec![Instrument {
                    quote,
                    board: None,
                    listed_trading_days: None,
                    industry: None,
                    industry_version: None,
                    quote_date: None,
                    risks: vec![],
                }],
            },
            SelectionRequest {
                strategy_id: "quote".into(),
                strategy_version: engine::EXPERIMENTAL_VERSION.into(),
                boards: vec![Board::Main],
                conditions: vec![],
                sort_by: Field::Price,
                descending: true,
                confirmed: true,
                preview: true,
                draft: None,
            },
        )
    }

    #[test]
    fn persisted_run_is_independent_and_duplicate_clicks_do_not_add_runs() {
        let mut db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let (input, request) = sample();
        let first = save(&mut db, "click-1", input.clone(), request.clone()).unwrap();
        let again = save(&mut db, "click-1", input.clone(), request.clone()).unwrap();
        assert_eq!(first.id, again.id);
        assert_eq!(history(&db).unwrap().len(), 1);
        rename(&db, &first.id, "研究样本").unwrap();
        assert_eq!(get(&db, &first.id).unwrap().name, "研究样本");
        let mut new_input = input;
        new_input.rows[0].quote.price = Some(99.);
        let second = save(&mut db, "click-2", new_input, request).unwrap();
        assert_ne!(first.fingerprint, second.fingerprint);
        assert_eq!(
            get(&db, &first.id).unwrap().input.rows[0].quote.price,
            Some(10.)
        );
    }

    #[test]
    fn fractional_market_values_round_trip_through_sqlite_without_changing_fingerprints() {
        let mut db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let (mut input, request) = sample();
        let prototype = input.rows[0].clone();
        input.rows.clear();
        let mut state = 0x517cc1b727220a95_u64;
        for i in 0..128 {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let value = f64::from_bits(((1023 + state % 20) << 52) | (state >> 12));
            let mut row = prototype.clone();
            row.quote.symbol = format!("{:06}", 600000 + i);
            row.quote.instrument_id = format!("CN:SH:{}", row.quote.symbol);
            row.quote.price = Some(value / 100.);
            row.quote.amount = Some(value * 1e6);
            row.quote.market_cap = Some(value * 1e8);
            row.quote.float_market_cap = Some(value * 7.3e7);
            row.quote.change_percent = Some(value % 20. - 10.);
            row.quote.turnover_rate = Some(value / 3.);
            input.rows.push(row);
        }
        let saved = save(&mut db, "fractional-market", input, request).unwrap();
        let loaded = get(&db, &saved.id)
            .expect("A stored frozen market snapshot must replay exactly after JSON parsing");
        assert_eq!(loaded.fingerprint, saved.fingerprint);
        for (a, b) in loaded.input.rows.iter().zip(&saved.input.rows) {
            assert_eq!(
                a.quote.amount.unwrap().to_bits(),
                b.quote.amount.unwrap().to_bits()
            );
            assert_eq!(
                a.quote.market_cap.unwrap().to_bits(),
                b.quote.market_cap.unwrap().to_bits()
            );
        }
        rename(&db, &saved.id, "fractional round-trip").unwrap();
        assert_eq!(get(&db, &saved.id).unwrap().name, "fractional round-trip");
        assert_eq!(
            save(
                &mut db,
                "fractional-market",
                saved.input.clone(),
                saved.request.clone()
            )
            .unwrap()
            .id,
            saved.id
        );
    }
    #[test]
    fn corruption_is_detected_and_key_reuse_cannot_change_request() {
        let mut db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let (input, mut request) = sample();
        let mut run = save(&mut db, "click", input.clone(), request.clone()).unwrap();
        request.descending = false;
        assert!(save(&mut db, "click", input, request)
            .unwrap_err()
            .contains("request_key_conflict"));
        run.result.coverage.matching = 99;
        db.execute(
            "UPDATE selection_runs SET payload=?",
            [serde_json::to_string(&run).unwrap()],
        )
        .unwrap();
        assert!(get(&db, &run.id).unwrap_err().contains("integrity"));
    }
}
