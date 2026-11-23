use rusqlite::Connection;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};

pub const TABLES: [&str; 4] = [
    "removed_card_archives",
    "research_tasks",
    "research_runs",
    "research_tool_events",
];
fn rows<'a>(
    tables: &'a BTreeMap<String, Vec<Map<String, Value>>>,
    table: &str,
) -> &'a [Map<String, Value>] {
    tables.get(table).map(Vec::as_slice).unwrap_or(&[])
}
fn text<'a>(row: &'a Map<String, Value>, key: &str, max: usize) -> Result<&'a str, String> {
    row.get(key)
        .and_then(Value::as_str)
        .filter(|v| v.chars().count() <= max)
        .ok_or_else(|| format!("Invalid research backup field: {key}"))
}
fn json(row: &Map<String, Value>, key: &str, max: usize) -> Result<Value, String> {
    serde_json::from_str(text(row, key, max)?)
        .map_err(|_| format!("Invalid research backup JSON: {key}"))
}
fn ids(rows: &[Map<String, Value>]) -> Result<BTreeSet<String>, String> {
    let mut result = BTreeSet::new();
    for row in rows {
        let id = text(row, "id", 200)?;
        if id.trim().is_empty() || !result.insert(id.into()) {
            return Err("Duplicate or empty research backup ID".into());
        }
    }
    Ok(result)
}

pub fn validate(
    db: &Connection,
    tables: &BTreeMap<String, Vec<Map<String, Value>>>,
) -> Result<(), String> {
    let tasks = rows(tables, "research_tasks");
    let runs = rows(tables, "research_runs");
    let events = rows(tables, "research_tool_events");
    let archives = rows(tables, "removed_card_archives");
    if tasks.len() > 10_000
        || runs.len() > 100_000
        || events.len() > 2_000_000
        || archives.len() > 10_000
    {
        return Err("Research backup exceeds row limits".into());
    }
    let task_ids = ids(tasks)?;
    let run_ids = ids(runs)?;
    ids(archives)?;
    for task in tasks {
        if let Some(mode) = task.get("task_mode") {
            if !matches!(mode.as_str(), Some("research" | "snapshot")) {
                return Err("Invalid task execution mode".into());
            }
        }
        let instrument = text(task, "instrument", 30)?;
        let parts: Vec<_> = instrument.split(':').collect();
        let target: Option<super::task_targets::Target> = task
            .get("target_json")
            .filter(|v| !v.is_null())
            .map(|v| {
                serde_json::from_str(v.as_str().ok_or("Invalid task target")?)
                    .map_err(|e| e.to_string())
            })
            .transpose()?;
        if target
            .as_ref()
            .is_none_or(|t| matches!(t, super::task_targets::Target::Stock { .. }))
            && (parts.len() != 3
                || parts[0] != "CN"
                || !matches!(parts[1], "SH" | "SZ" | "BJ")
                || parts[2].len() != 6
                || !parts[2].bytes().all(|b| b.is_ascii_digit()))
        {
            return Err("Invalid research security identity".into());
        }
        if text(task, "goal", 4000)?.trim().is_empty() {
            return Err("Missing research goal".into());
        }
        if let Some(v) = task.get("delivery_json").filter(|v| !v.is_null()) {
            let d: super::task_targets::Delivery =
                serde_json::from_str(v.as_str().ok_or("Invalid task delivery")?)
                    .map_err(|e| e.to_string())?;
            d.validate()?;
        }
        text(task, "stock_name", 1000)?;
        text(task, "card", 200)?;
        if !matches!(text(task, "language", 20)?, "zh-CN" | "en-US") {
            return Err("Invalid research language".into());
        }
        let scope: super::context::Scope =
            serde_json::from_value(json(task, "scope", 2000)?).map_err(|e| e.to_string())?;
        scope.validate(db)?;
        if target
            .as_ref()
            .is_some_and(|t| !matches!(t, super::task_targets::Target::Stock { .. }))
            && scope.private()
        {
            return Err("Group task backup contains private-data scope".into());
        }
        if let Some(value) = task.get("capabilities").filter(|v| !v.is_null()) {
            let capabilities: Option<Vec<String>> =
                serde_json::from_str(value.as_str().ok_or("Invalid capability snapshot")?)
                    .map_err(|e| e.to_string())?;
            super::usage::validate_selection(capabilities.as_deref())?;
        }
        if let Some(raw) = task.get("schedule_json").filter(|v| !v.is_null()) {
            let value: Value =
                serde_json::from_str(raw.as_str().ok_or("Invalid research schedule")?)
                    .map_err(|e| e.to_string())?;
            if !value.is_object() {
                return Err("Invalid research schedule".into());
            }
            let _: super::schedules::Schedule =
                serde_json::from_value(value).map_err(|_| "Invalid research schedule shape")?;
        }
        if task.get("selection_context").is_some_and(|v| !v.is_null()) {
            let context = json(task, "selection_context", 1024 * 1024)?;
            if !text(task, "card", 200)?.is_empty()
                || scope.private()
                || context["publicSourceOnly"] != true
                || context["candidate"]["instrumentId"].as_str() != Some(instrument)
                || context["frozenSecurity"]["quote"]["instrumentId"].as_str() != Some(instrument)
            {
                return Err("Invalid public selection research scope".into());
            }
        }
    }
    let mut open_tasks = BTreeSet::new();
    for run in runs {
        if let Some(mode) = run.get("task_mode") {
            if !matches!(mode.as_str(), Some("research" | "snapshot")) {
                return Err("Invalid run execution mode".into());
            }
        }
        if let Some(value) = run.get("delivery_json").filter(|v| !v.is_null()) {
            let d: super::task_targets::Delivery =
                serde_json::from_str(value.as_str().ok_or("Invalid run delivery")?)
                    .map_err(|e| e.to_string())?;
            d.validate()?;
        }
        if let Some(value) = run.get("delivery_decision") {
            if !matches!(value.as_i64(), Some(0 | 1)) {
                return Err("Invalid run delivery decision".into());
            }
        }

        if !task_ids.contains(text(run, "task_id", 200)?) {
            return Err("Research backup task reference missing".into());
        }
        if !matches!(
            text(run, "status", 30)?,
            "queued" | "running" | "completed" | "failed" | "cancelled" | "interrupted"
        ) {
            return Err("Invalid research run status".into());
        }
        if matches!(text(run, "status", 30)?, "queued" | "running")
            && !open_tasks.insert(text(run, "task_id", 200)?)
        {
            return Err("Duplicate open research request".into());
        }
        text(run, "question", 4000)?;
        text(run, "report", 4 * 1024 * 1024)?;
        text(run, "error", 32 * 1024)?;
        text(run, "reason", 32 * 1024)?;
        text(run, "model", 1000)?;
        if !json(run, "snapshot", 1024 * 1024)?.is_object()
            || !json(run, "sources", 128 * 1024)?.is_array()
            || !json(run, "plugin_usage", 128 * 1024)?.is_object()
        {
            return Err("Invalid research run snapshot".into());
        }
        super::usage::validate_metadata(&json(run, "plugin_usage", 128 * 1024)?)?;
    }
    let mut calls = BTreeSet::new();
    let mut counts = BTreeMap::<&str, usize>::new();
    for event in events {
        let run = text(event, "run_id", 200)?;
        let call = text(event, "call_id", 1024)?;
        if !run_ids.contains(run) || !calls.insert((run, call)) {
            return Err("Invalid research event reference".into());
        }
        let count = counts.entry(run).or_default();
        *count += 1;
        if *count > 200 {
            return Err("Research tool event limit exceeded".into());
        }
        text(event, "tool", 1024)?;
        if !matches!(
            text(event, "status", 20)?,
            "running" | "completed" | "failed"
        ) {
            return Err("Invalid research tool status".into());
        }
    }
    for archive in archives {
        text(archive, "market", 10)?;
        text(archive, "symbol", 20)?;
        text(archive, "name", 1000)?;
        if !json(archive, "card_json", 1024 * 1024)?.is_object()
            || !json(archive, "trades_json", 8 * 1024 * 1024)?.is_array()
        {
            return Err("Invalid removed-card archive".into());
        }
    }
    Ok(())
}

/// Import never resumes paid work or re-enables schedules, even if the exported process was active.
pub fn after_restore(db: &Connection) -> Result<(), String> {
    db.execute("UPDATE research_runs SET status='interrupted',error='Restored request outcome unknown; retry explicitly' WHERE status IN ('queued','running')",[]).map_err(|e|e.to_string())?;
    db.execute(
        "UPDATE research_tasks SET schedule_enabled=0,next_due=NULL",
        [],
    )
    .map_err(|e| e.to_string())?;
    db.execute("UPDATE research_tasks SET selection_run_id=NULL WHERE selection_run_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM selection_runs s WHERE s.id=research_tasks.selection_run_id AND s.fingerprint=json_extract(research_tasks.selection_context,'$.selectionFingerprint'))",[]).map_err(|e|e.to_string())?;
    Ok(())
}
