//! Bounded execution metadata, never model reasoning, arguments or tool results.
use super::err;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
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
    Ok(
        json!({"snapshot":serde_json::from_str::<Value>(&meta).unwrap_or(Value::Null),"events":events}),
    )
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
}
