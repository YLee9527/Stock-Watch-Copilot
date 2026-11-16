//! Bounded execution metadata, never model reasoning, arguments or tool results.
use super::err;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
#[path = "token_usage.rs"]
mod tokens;

pub(super) fn set_snapshot(db: &Connection, run: &str, mut meta: Value) -> Result<(), String> {
    let old: String = db
        .query_row(
            "SELECT plugin_usage FROM research_runs WHERE id=?",
            [run],
            |r| r.get(0),
        )
        .map_err(err)?;
    let old: Value = serde_json::from_str(&old).map_err(err)?;
    for key in ["selectionAttempt", "tokenAccounting"] {
        if let Some(value) = old.get(key) {
            meta[key] = value.clone();
        }
    }
    db.execute(
        "UPDATE research_runs SET plugin_usage=?1 WHERE id=?2",
        params![meta.to_string(), run],
    )
    .map_err(err)?;
    Ok(())
}
pub(super) fn mark_attempt(
    db: &Connection,
    run: &str,
    batch: &str,
    instrument: &str,
    attempt: u8,
) -> Result<(), String> {
    let raw: String = db
        .query_row(
            "SELECT plugin_usage FROM research_runs WHERE id=?",
            [run],
            |r| r.get(0),
        )
        .map_err(err)?;
    let mut meta: Value = serde_json::from_str(&raw).map_err(err)?;
    meta["selectionAttempt"] = json!({"batchId":batch,"instrumentId":instrument,"attempt":attempt});
    validate_metadata(&meta)?;
    db.execute(
        "UPDATE research_runs SET plugin_usage=?1 WHERE id=?2",
        params![meta.to_string(), run],
    )
    .map_err(err)?;
    Ok(())
}
pub(super) fn validate_metadata(meta: &Value) -> Result<(), String> {
    tokens::summary(meta)?;
    if let Some(marker) = meta.get("selectionAttempt") {
        if !marker.is_object()
            || marker.as_object().is_none_or(|v| v.len() != 3)
            || !marker["batchId"]
                .as_str()
                .is_some_and(|s| !s.is_empty() && s.len() <= 200)
            || !marker["instrumentId"].as_str().is_some_and(|s| {
                s.len() == 12
                    && (s.starts_with("CN:SH:")
                        || s.starts_with("CN:SZ:")
                        || s.starts_with("CN:BJ:"))
                    && s[6..].bytes().all(|b| b.is_ascii_digit())
            })
            || !matches!(marker["attempt"].as_u64(), Some(1 | 2))
        {
            return Err("Invalid selection attempt accounting".into());
        }
    }
    Ok(())
}
pub(super) fn attempts(
    db: &Connection,
    task: &str,
    batch: &str,
    instrument: &str,
    current: &str,
) -> Result<Vec<Value>, String> {
    let mut query = db.prepare("SELECT id,status FROM research_runs WHERE task_id=?1 AND ((json_extract(plugin_usage,'$.selectionAttempt.batchId')=?2 AND json_extract(plugin_usage,'$.selectionAttempt.instrumentId')=?3) OR id=?4) ORDER BY created,rowid").map_err(err)?;
    let rows = query
        .query_map(params![task, batch, instrument, current], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    rows.into_iter()
        .map(|(id, status)| {
            Ok(json!({"runId":id,"status":status,"usage":history(db,&id).map_err(err)?}))
        })
        .collect()
}
pub(super) fn validate_selection(ids: Option<&[String]>) -> Result<(), String> {
    if ids.is_some_and(|ids| {
        ids.len() > 4
            || ids
                .iter()
                .any(|s| !crate::research_plugins::IDS.contains(&s.as_str()))
    }) {
        return Err("Unknown research capability".into());
    }
    Ok(())
}
pub(super) fn event(db: &Connection, run: &str, event: &Value) -> Result<(), String> {
    if matches!(event["type"].as_str(), Some("session" | "status" | "final")) {
        let raw: String = db
            .query_row(
                "SELECT plugin_usage FROM research_runs WHERE id=?",
                [run],
                |r| r.get(0),
            )
            .map_err(err)?;
        let mut meta: Value = serde_json::from_str(&raw).map_err(err)?;
        tokens::record(&mut meta, event)?;
        db.execute(
            "UPDATE research_runs SET plugin_usage=?1 WHERE id=?2",
            params![meta.to_string(), run],
        )
        .map_err(err)?;
        return Ok(());
    }
    let Some(id) = event["callId"].as_str().filter(|s| s.len() <= 128) else {
        return Ok(());
    };
    match event["type"].as_str() {
        Some("tool_call") => {
            let Some(tool) = event["tool"].as_str().filter(|s| {
                !s.is_empty()
                    && s.len() <= 200
                    && s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            }) else {
                return Ok(());
            };
            db.execute("INSERT OR IGNORE INTO research_tool_events SELECT ?1,?2,?3,'running',unixepoch() WHERE (SELECT count(*) FROM research_tool_events WHERE run_id=?1)<200",params![run,id,tool]).map_err(err)?;
        }
        Some("tool_result") => {
            db.execute(
                "UPDATE research_tool_events SET status=?3 WHERE run_id=?1 AND call_id=?2",
                params![
                    run,
                    id,
                    if event["status"] == "completed" {
                        "completed"
                    } else {
                        "failed"
                    }
                ],
            )
            .map_err(err)?;
        }
        _ => {}
    }
    Ok(())
}
pub(super) fn history(db: &Connection, run: &str) -> Result<Value, rusqlite::Error> {
    let meta: String = db.query_row(
        "SELECT plugin_usage FROM research_runs WHERE id=?",
        [run],
        |r| r.get(0),
    )?;
    let mut stmt=db.prepare("SELECT tool,status,created FROM research_tool_events WHERE run_id=? ORDER BY created,rowid")?;
    let events=stmt.query_map([run],|r|Ok(json!({"tool":r.get::<_,String>(0)?,"status":r.get::<_,String>(1)?,"created":r.get::<_,i64>(2)?})))?.collect::<Result<Vec<_>,_>>()?;
    let mut meta: Value = serde_json::from_str(&meta).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let tokens = tokens::summary(&meta).map_err(|_| rusqlite::Error::InvalidQuery)?;
    if let Some(object) = meta.as_object_mut() {
        object.remove("tokenAccounting");
        object.remove("selectionAttempt");
    }
    Ok(json!({"snapshot":meta,"events":events,"tokens":tokens}))
}
pub(super) fn final_text(event: &Value) -> Result<String, String> {
    if event["type"] != "final" || event["reason"]["kind"] != "completed" {
        return Err("DSH did not complete the research run".into());
    }
    event["text"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string)
        .ok_or("DSH returned no report".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retains_only_tool_metadata_and_matches_results() {
        let db = Connection::open_in_memory().unwrap();
        super::super::initialize_schema(&db).unwrap();
        db.execute("INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,language) VALUES('t','CN:SZ:002463','沪电股份','card','{}','复盘',1,'zh-CN')",[]).unwrap();
        db.execute("INSERT INTO research_runs(id,task_id,question,created,status) VALUES('r','t','复盘',1,'running')",[]).unwrap();
        event(&db,"r",&json!({"type":"tool_call","callId":"c","tool":"web_search","input":{"secret":"hidden"}})).unwrap();
        event(
            &db,
            "r",
            &json!({"type":"tool_result","callId":"c","status":"error","result":"secret"}),
        )
        .unwrap();
        let (name, status): (String, String) = db
            .query_row("SELECT tool,status FROM research_tool_events", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!((name, status), ("web_search".into(), "failed".into()));
        assert!(validate_selection(Some(&["shell".into()])).is_err());
    }
    #[test]
    fn rejects_partial_or_failed_answers() {
        assert!(final_text(&json!({"type":"text","text":"draft"})).is_err());
        assert!(
            final_text(&json!({"type":"final","reason":{"kind":"error"},"text":"draft"})).is_err()
        );
        assert_eq!(
            final_text(&json!({"type":"final","reason":{"kind":"completed"},"text":"report"}))
                .unwrap(),
            "report"
        );
    }
    #[test]
    fn token_records_survive_snapshot_updates_and_exclude_unrelated_followups() {
        let db = Connection::open_in_memory().unwrap();
        super::super::initialize_schema(&db).unwrap();
        db.execute("INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,language) VALUES('t','CN:SH:600519','茅台','','{}','核查',1,'zh-CN')",[]).unwrap();
        for run in ["first", "retry", "manual"] {
            db.execute("INSERT INTO research_runs(id,task_id,question,created,status) VALUES(?1,'t','核查',1,'completed')",[run]).unwrap();
        }
        mark_attempt(&db, "first", "batch", "CN:SH:600519", 1).unwrap();
        mark_attempt(&db, "retry", "batch", "CN:SH:600519", 2).unwrap();
        event(&db, "first", &json!({"type":"session","sessionId":"s"})).unwrap();
        event(
            &db,
            "first",
            &json!({"type":"status","phase":"step_start","turn":1,"step":1}),
        )
        .unwrap();
        event(&db,"first",&json!({"type":"status","phase":"step_end","turn":1,"step":1,"usage":{"inputTokens":10,"outputTokens":4,"totalTokens":14}})).unwrap();
        event(&db,"first",&json!({"type":"final","sessionId":"s","reason":{"kind":"completed"},"text":"must not be stored here"})).unwrap();
        set_snapshot(
            &db,
            "first",
            json!({"runtimeVersion":"0.2.2-rc.2","plugins":[]}),
        )
        .unwrap();
        let usage = history(&db, "first").unwrap();
        assert_eq!(usage["tokens"]["reportedTotalTokens"], 14);
        assert_eq!(usage["tokens"]["complete"], true);
        assert!(usage["snapshot"].get("tokenAccounting").is_none());
        assert!(usage.to_string().find("must not be stored").is_none());
        let all = attempts(&db, "t", "batch", "CN:SH:600519", "retry").unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0]["runId"], "first");
        assert_eq!(all[0]["usage"]["tokens"]["reportedTotalTokens"], 14);
        assert!(all[1]["usage"]["tokens"].is_null());
        assert!(validate_metadata(&json!({"selectionAttempt":{"batchId":"batch","instrumentId":"CN:SH:600519","attempt":3}})).is_err());
    }
}
