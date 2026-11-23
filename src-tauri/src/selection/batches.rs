use super::{handoff, repository, review, types::Candidate};
use crate::storage::AppStorage;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Policy {
    pub limit: usize,
    pub include_preview: bool,
    pub capabilities: Vec<String>,
    pub language: String,
    pub goal: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub run_id: String,
    pub request_key: String,
    pub policy: Policy,
    pub confirmed: bool,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub candidates: Vec<Candidate>,
    pub initial_dispatches: usize,
    pub maximum_dispatches: usize,
    pub preview: bool,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub instrument_id: String,
    pub name: String,
    pub task_id: String,
    pub run_id: String,
    pub attempts: i64,
    pub status: String,
    pub error: String,
    pub report: String,
    pub model: String,
    pub sources: serde_json::Value,
    pub review: Option<review::CheckedReview>,
    pub usage: serde_json::Value,
    pub attempt_usage: Vec<serde_json::Value>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub id: String,
    pub run_id: String,
    pub created_at_ms: i64,
    pub state: String,
    pub policy: Policy,
    pub items: Vec<Item>,
    pub completed: usize,
    pub failed: usize,
    pub total_dispatches: i64,
    pub maximum_dispatches: usize,
}

pub fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS selection_review_batches(
        id TEXT PRIMARY KEY,request_key TEXT NOT NULL UNIQUE,run_id TEXT NOT NULL REFERENCES selection_runs(id),
        created_at_ms INTEGER NOT NULL,policy_json TEXT NOT NULL,state TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS selection_review_items(
        batch_id TEXT NOT NULL REFERENCES selection_review_batches(id),instrument_id TEXT NOT NULL,name TEXT NOT NULL,
        task_id TEXT NOT NULL REFERENCES research_tasks(id),run_id TEXT NOT NULL REFERENCES research_runs(id),attempts INTEGER NOT NULL CHECK(attempts IN (1,2)),
        PRIMARY KEY(batch_id,instrument_id),UNIQUE(run_id));").map_err(err)
}
fn validate(policy: &Policy) -> Result<(), String> {
    if !matches!(policy.limit, 5 | 10 | 20)
        || !matches!(policy.language.as_str(), "zh-CN" | "en-US")
        || policy.goal.trim().is_empty()
        || policy.goal.chars().count() > 4000
    {
        return Err("selection_review_policy_invalid".into());
    }
    crate::research::validate_capabilities(Some(&policy.capabilities))
}
pub(crate) fn plan(db: &Connection, run_id: &str, policy: &Policy) -> Result<Plan, String> {
    validate(policy)?;
    let run = repository::get(db, run_id)?;
    let candidates: Vec<_> = run
        .result
        .candidates
        .into_iter()
        .filter(|c| {
            if policy.include_preview {
                c.preview_eligible
            } else {
                c.formal
            }
        })
        .take(policy.limit)
        .collect();
    let n = candidates.len();
    Ok(Plan {
        candidates,
        initial_dispatches: n,
        maximum_dispatches: n * 2,
        preview: policy.include_preview,
    })
}
fn prepared_plan(db: &Connection, run_id: &str, policy: &Policy) -> Result<Plan, String> {
    let result = plan(db, run_id, policy)?;
    if !result.candidates.is_empty()
        && crate::models::resolve(db, crate::models::Scope::Selection)?.is_none()
    {
        return Err("Select a model in Settings → Models".into());
    }
    Ok(result)
}
pub(crate) fn create(db: &mut Connection, request: Request) -> Result<Batch, String> {
    if !request.confirmed {
        return Err("confirm_selection_review_budget".into());
    }
    if request.request_key.is_empty()
        || request.request_key.len() > 100
        || !request
            .request_key
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        return Err("invalid_request_key".into());
    }
    let existing: Option<String> = db
        .query_row(
            "SELECT id FROM selection_review_batches WHERE request_key=?",
            [&request.request_key],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if let Some(id) = existing {
        let batch = get(db, &id)?;
        if batch.run_id != request.run_id
            || serde_json::to_value(&batch.policy).map_err(err)?
                != serde_json::to_value(&request.policy).map_err(err)?
        {
            return Err("request_key_conflict".into());
        }
        return Ok(batch);
    }
    let plan = plan(db, &request.run_id, &request.policy)?;
    if plan.candidates.is_empty() {
        return Err("selection_review_no_eligible_candidates".into());
    }
    let count: i64 = db
        .query_row("SELECT count(*) FROM selection_review_batches", [], |r| {
            r.get(0)
        })
        .map_err(err)?;
    if count >= 250 {
        return Err("selection_review_history_full".into());
    }
    let tx = db.transaction().map_err(err)?;
    let id:String=tx.query_row("INSERT INTO selection_review_batches(id,request_key,run_id,created_at_ms,policy_json,state) VALUES(lower(hex(randomblob(16))),?1,?2,unixepoch()*1000,?3,'active') RETURNING id",
        params![request.request_key,request.run_id,serde_json::to_string(&request.policy).map_err(err)?],|r|r.get(0)).map_err(err)?;
    for candidate in plan.candidates {
        let task = handoff::create_review(
            &tx,
            handoff::Request {
                run_id: request.run_id.clone(),
                instrument_id: candidate.instrument_id.clone(),
                goal: request.policy.goal.clone(),
                language: request.policy.language.clone(),
                capabilities: request.policy.capabilities.clone(),
            },
        )?;
        crate::research::queue(&tx, &task.task, &request.policy.goal, false)?;
        let run_id: String = tx
            .query_row(
                "SELECT id FROM research_runs WHERE task_id=? AND status='queued'",
                [&task.task],
                |r| r.get(0),
            )
            .map_err(err)?;
        tx.execute("INSERT INTO selection_review_items(batch_id,instrument_id,name,task_id,run_id,attempts) VALUES(?1,?2,?3,?4,?5,1)",params![id,candidate.instrument_id,candidate.name,task.task,run_id]).map_err(err)?;
        crate::research::selection_mark_attempt(&tx, &run_id, &id, &candidate.instrument_id, 1)?;
    }
    tx.commit().map_err(err)?;
    get(db, &id)
}

pub(crate) fn get(db: &Connection, id: &str) -> Result<Batch, String> {
    let (run_id,created_at_ms,raw,state):(String,i64,String,String)=db.query_row("SELECT run_id,created_at_ms,policy_json,state FROM selection_review_batches WHERE id=?",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).map_err(err)?;
    let policy: Policy = serde_json::from_str(&raw).map_err(err)?;
    let mut query=db.prepare("SELECT i.instrument_id,i.name,i.task_id,i.run_id,i.attempts,r.status,r.error,r.report,r.model,r.sources,r.selection_review FROM selection_review_items i JOIN research_runs r ON r.id=i.run_id WHERE i.batch_id=? ORDER BY i.rowid").map_err(err)?;
    let items = query
        .query_map([id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, String>(9)?,
                r.get::<_, Option<String>>(10)?,
            ))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    let items: Vec<Item> = items
        .into_iter()
        .map(
            |(
                instrument_id,
                name,
                task_id,
                run_id,
                attempts,
                status,
                error,
                report,
                model,
                sources,
                raw,
            )| {
                let review = raw
                    .map(|raw| serde_json::from_str(&raw).map_err(err))
                    .transpose()?;
                let usage = crate::research::selection_usage(db, &run_id)?;
                let attempt_usage = crate::research::selection_attempt_usage(
                    db,
                    &task_id,
                    id,
                    &instrument_id,
                    &run_id,
                )?;
                Ok(Item {
                    instrument_id,
                    name,
                    task_id,
                    run_id,
                    attempts,
                    status,
                    error,
                    report,
                    model,
                    sources: serde_json::from_str(&sources).map_err(err)?,
                    review,
                    usage,
                    attempt_usage,
                })
            },
        )
        .collect::<Result<_, String>>()?;
    let completed = items.iter().filter(|i| i.status == "completed").count();
    let failed = items
        .iter()
        .filter(|i| matches!(i.status.as_str(), "failed" | "interrupted" | "cancelled"))
        .count();
    let state = if state == "cancelled" {
        state
    } else if items
        .iter()
        .any(|i| matches!(i.status.as_str(), "queued" | "running"))
    {
        "reviewing".into()
    } else if completed == items.len() && !items.is_empty() {
        "completed".into()
    } else if completed > 0 {
        "partial".into()
    } else if state == "interrupted" {
        state
    } else {
        "failed".into()
    };
    let total_dispatches = items.iter().map(|i| i.attempts).sum();
    let maximum_dispatches = items.len() * 2;
    Ok(Batch {
        id: id.into(),
        run_id,
        created_at_ms,
        state,
        policy,
        items,
        completed,
        failed,
        total_dispatches,
        maximum_dispatches,
    })
}

pub(crate) fn cancel(db: &Connection, id: &str) -> Result<(), String> {
    let tx = db.unchecked_transaction().map_err(err)?;
    tx.execute(
        "UPDATE selection_review_batches SET state='cancelled' WHERE id=?",
        [id],
    )
    .map_err(err)?;
    tx.execute("UPDATE research_runs SET status='cancelled',error='Selection batch cancelled; actual usage may be unknown' WHERE id IN(SELECT run_id FROM selection_review_items WHERE batch_id=?1) AND status IN ('queued','running')",[id]).map_err(err)?;
    tx.commit().map_err(err)
}
pub(crate) fn retry(
    db: &mut Connection,
    id: &str,
    instrument: &str,
    confirmed: bool,
) -> Result<Batch, String> {
    if !confirmed {
        return Err("confirm_selection_review_retry".into());
    }
    let tx = db.transaction().map_err(err)?;
    let (task_id,attempts,status):(String,i64,String)=tx.query_row("SELECT i.task_id,i.attempts,r.status FROM selection_review_items i JOIN research_runs r ON r.id=i.run_id WHERE i.batch_id=?1 AND i.instrument_id=?2",params![id,instrument],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(err)?;
    if attempts >= 2 || !matches!(status.as_str(), "failed" | "interrupted" | "cancelled") {
        return Err("selection_review_retry_not_allowed".into());
    }
    let raw: String = tx
        .query_row(
            "SELECT policy_json FROM selection_review_batches WHERE id=?",
            [id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let policy: Policy = serde_json::from_str(&raw).map_err(err)?;
    let (current_goal, language, capabilities): (String, String, String) = tx
        .query_row(
            "SELECT goal,language,capabilities FROM research_tasks WHERE id=?",
            [&task_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(err)?;
    let current_capabilities: Vec<String> = serde_json::from_str(&capabilities).map_err(err)?;
    if current_goal != policy.goal.trim()
        || language != policy.language
        || current_capabilities != policy.capabilities
    {
        return Err("selection_review_task_changed_create_new_batch".into());
    }
    let goal: String = tx
        .query_row(
            "SELECT goal FROM research_tasks WHERE id=?",
            [&task_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    crate::research::queue(&tx, &task_id, &goal, false)?;
    let run: String = tx
        .query_row(
            "SELECT id FROM research_runs WHERE task_id=? AND status='queued'",
            [&task_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    tx.execute("UPDATE selection_review_items SET run_id=?1,attempts=2 WHERE batch_id=?2 AND instrument_id=?3",params![run,id,instrument]).map_err(err)?;
    crate::research::selection_mark_attempt(&tx, &run, id, instrument, 2)?;
    tx.execute(
        "UPDATE selection_review_batches SET state='active' WHERE id=?",
        [id],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    get(db, id)
}

#[tauri::command]
pub fn selection_review_plan(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    run_id: String,
    policy: Policy,
) -> Result<Plan, String> {
    let result = storage.with_db(|db| prepared_plan(&db.connection, &run_id, &policy))?;
    if !result.candidates.is_empty() {
        crate::research_runtime::require_queue_environment(&app)?;
    }
    Ok(result)
}
#[tauri::command]
pub fn selection_review_start(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    request: Request,
) -> Result<Batch, String> {
    crate::research_runtime::require_queue_environment(&app)?;
    storage.with_db(|db| {
        if crate::models::resolve(&db.connection, crate::models::Scope::Selection)?.is_none() {
            return Err("Select a model in Settings → Models".into());
        }
        create(&mut db.connection, request)
    })
}
#[tauri::command]
pub fn selection_review_get(storage: State<'_, AppStorage>, id: String) -> Result<Batch, String> {
    storage.with_db(|db| get(&db.connection, &id))
}
#[tauri::command]
pub fn selection_review_history(
    storage: State<'_, AppStorage>,
    run_id: String,
) -> Result<Vec<Batch>, String> {
    storage.with_db(|db|{
    let mut query=db.connection.prepare("SELECT id FROM selection_review_batches WHERE run_id=? ORDER BY created_at_ms DESC,id DESC LIMIT 30").map_err(err)?;
    let ids=query.query_map([run_id],|r|r.get::<_,String>(0)).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;
    ids.into_iter().map(|id|get(&db.connection,&id)).collect()
})
}
#[tauri::command]
pub fn selection_review_cancel(storage: State<'_, AppStorage>, id: String) -> Result<(), String> {
    storage.with_db(|db| cancel(&db.connection, &id))
}
#[tauri::command]
pub fn selection_review_retry(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    id: String,
    instrument_id: String,
    confirmed: bool,
) -> Result<Batch, String> {
    crate::research_runtime::require_queue_environment(&app)?;
    storage.with_db(|db| {
        if crate::models::resolve(&db.connection, crate::models::Scope::Selection)?.is_none() {
            return Err("Select a model in Settings → Models".into());
        }
        retry(&mut db.connection, &id, &instrument_id, confirmed)
    })
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub(crate) fn validate_backup(
    tables: &std::collections::BTreeMap<String, Vec<serde_json::Map<String, serde_json::Value>>>,
) -> Result<(), String> {
    use serde_json::Value;
    let rows = |name: &str| tables.get(name).map(Vec::as_slice).unwrap_or(&[]);
    let batches = rows("selection_review_batches");
    let items = rows("selection_review_items");
    if batches.len() > 250 || items.len() > 5000 {
        return Err("selection_review_backup_limit".into());
    }
    let text = |row: &serde_json::Map<String, Value>, key: &str| -> Result<String, String> {
        row.get(key)
            .and_then(Value::as_str)
            .filter(|s| s.len() <= 200)
            .map(String::from)
            .ok_or("selection_review_backup_field".into())
    };
    let mut ids = std::collections::BTreeSet::new();
    let mut keys = std::collections::BTreeSet::new();
    let mut refs = std::collections::BTreeMap::new();
    for batch in batches {
        let id = text(batch, "id")?;
        if id.is_empty()
            || !ids.insert(id.clone())
            || !keys.insert(text(batch, "request_key")?)
            || !matches!(
                text(batch, "state")?.as_str(),
                "active" | "cancelled" | "interrupted"
            )
        {
            return Err("selection_review_backup_batch".into());
        }
        let policy: Policy = serde_json::from_str(
            batch
                .get("policy_json")
                .and_then(Value::as_str)
                .filter(|s| s.len() <= 32000)
                .ok_or("selection_review_backup_policy")?,
        )
        .map_err(err)?;
        validate(&policy)?;
        let parent = text(batch, "run_id")?;
        let run = rows("selection_runs")
            .iter()
            .find(|r| r["id"] == parent)
            .ok_or("selection_review_backup_parent")?;
        let saved: repository::SavedRun = serde_json::from_str(
            run.get("payload")
                .and_then(Value::as_str)
                .ok_or("selection_review_backup_result")?,
        )
        .map_err(err)?;
        let allowed: Vec<_> = saved
            .result
            .candidates
            .iter()
            .filter(|c| {
                if policy.include_preview {
                    c.preview_eligible
                } else {
                    c.formal
                }
            })
            .take(policy.limit)
            .map(|c| (c.instrument_id.clone(), c.name.clone()))
            .collect();
        refs.insert(id, (parent, allowed));
    }
    let mut seen = std::collections::BTreeSet::new();
    let mut runs = std::collections::BTreeSet::new();
    let mut attempts_by_task =
        std::collections::BTreeMap::<&str, Vec<&serde_json::Map<String, Value>>>::new();
    for run in rows("research_runs") {
        if let Some(task) = run.get("task_id").and_then(Value::as_str) {
            attempts_by_task.entry(task).or_default().push(run);
        }
    }
    for item in items {
        let batch = text(item, "batch_id")?;
        let instrument = text(item, "instrument_id")?;
        let (parent, allowed) = refs
            .get(&batch)
            .ok_or("selection_review_backup_batch_reference")?;
        if !allowed.contains(&(instrument.clone(), text(item, "name")?))
            || !seen.insert((batch.clone(), instrument.clone()))
            || !matches!(item.get("attempts").and_then(Value::as_i64), Some(1 | 2))
        {
            return Err("selection_review_backup_item".into());
        }
        let task_id = text(item, "task_id")?;
        let run_id = text(item, "run_id")?;
        let task = rows("research_tasks")
            .iter()
            .find(|r| r["id"] == task_id)
            .ok_or("selection_review_backup_task")?;
        let run = rows("research_runs")
            .iter()
            .find(|r| r["id"] == run_id)
            .ok_or("selection_review_backup_run")?;
        if task["selection_run_id"] != *parent
            || task["instrument"] != instrument
            || run["task_id"] != task_id
            || !runs.insert(run_id)
        {
            return Err("selection_review_backup_reference".into());
        }
        let context: Value = serde_json::from_str(
            task.get("selection_context")
                .and_then(Value::as_str)
                .ok_or("selection_review_backup_context")?,
        )
        .map_err(err)?;
        let input: review::Input =
            serde_json::from_value(context["selectionReviewInput"].clone()).map_err(err)?;
        if input.instrument_id != instrument || input.quote.instrument_id != instrument {
            return Err("selection_review_backup_identity".into());
        }
        let mut attempt_numbers = std::collections::BTreeSet::new();
        for attempt in attempts_by_task.get(task_id.as_str()).into_iter().flatten() {
            let meta: Value = serde_json::from_str(
                attempt
                    .get("plugin_usage")
                    .and_then(Value::as_str)
                    .unwrap_or("{}"),
            )
            .map_err(err)?;
            if let Some(marker) = meta.get("selectionAttempt") {
                let number = marker["attempt"]
                    .as_i64()
                    .ok_or("selection_review_backup_attempt")?;
                if marker["batchId"] != batch
                    || marker["instrumentId"] != instrument
                    || number > item["attempts"].as_i64().unwrap_or(0)
                    || !attempt_numbers.insert(number)
                    || (attempt["id"] == item["run_id"] && marker["attempt"] != item["attempts"])
                {
                    return Err("selection_review_backup_attempt".into());
                }
            }
        }
        if let Some(raw) = run.get("selection_review").and_then(Value::as_str) {
            if raw.len() > 256 * 1024 {
                return Err("selection_review_backup_size".into());
            }
            let checked: review::CheckedReview = serde_json::from_str(raw).map_err(err)?;
            if checked.instrument_id != instrument
                || checked.version != review::VERSION
                || !matches!(
                    checked.evidence_state.as_str(),
                    "supported" | "insufficient" | "conflict"
                )
            {
                return Err("selection_review_backup_check".into());
            }
        }
    }
    for (id, (_, allowed)) in refs {
        if allowed.is_empty() || seen.iter().filter(|(b, _)| b == &id).count() != allowed.len() {
            return Err("selection_review_backup_incomplete".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn batch_confirmation_dedup_retry_cancel_delete_preserve_frozen_rules() {
        let path = std::env::temp_dir().join(format!(
            "selection-batch-{}.sqlite",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut storage = crate::storage::StorageDb::open(&path).unwrap();
        storage.connection.execute("INSERT INTO app_settings(id,active_provider_id,fallback_provider_ids,refresh_interval_ms,auto_refresh_enabled,request_timeout_ms,near_price_threshold,updated_at) VALUES('default','sina','[]',3000,0,5000,0.01,'fixture')",[]).unwrap();
        let db = &mut storage.connection;
        let (input, request) = super::super::engine::tests::fixture();
        let run = repository::save(db, "batch-parent", input, request).unwrap();
        let policy = Policy {
            limit: 5,
            include_preview: true,
            capabilities: vec![],
            language: "zh-CN".into(),
            goal: "核查原始披露和反证".into(),
        };
        assert_eq!(
            prepared_plan(db, &run.id, &policy).unwrap_err(),
            "Select a model in Settings → Models"
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM research_tasks", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
        db.execute("INSERT INTO model_profiles VALUES('fixture','fixture','deepseek','fixture-model','fixture-no-key',1)",[]).unwrap();
        assert!(!prepared_plan(db, &run.id, &policy)
            .unwrap()
            .candidates
            .is_empty());
        db.execute("DELETE FROM model_profiles WHERE id='fixture'", [])
            .unwrap();
        let make = |confirmed| Request {
            run_id: run.id.clone(),
            request_key: "batch-key".into(),
            policy: policy.clone(),
            confirmed,
        };
        assert!(create(db, make(false)).is_err());
        let batch = create(db, make(true)).unwrap();
        assert!(!batch.items.is_empty());
        assert_eq!(create(db, make(true)).unwrap().id, batch.id);
        assert_eq!(batch.total_dispatches, batch.items.len() as i64);
        assert!(batch.items.iter().all(|item| item.attempt_usage.len() == 1));
        let manifest = storage
            .export_backup_manifest(serde_json::json!({}))
            .unwrap();
        storage.validate_backup(&manifest).unwrap();
        let mut corrupt = manifest.clone();
        corrupt
            .data
            .tables
            .get_mut("selection_review_items")
            .unwrap()[0]
            .insert("instrument_id".into(), serde_json::json!("CN:SH:600001"));
        assert!(storage.validate_backup(&corrupt).is_err());
        storage.import_backup(&manifest).unwrap();
        let db = &mut storage.connection;
        assert!(get(db, &batch.id)
            .unwrap()
            .items
            .iter()
            .all(|i| i.status == "interrupted"));
        // Reset to queued to exercise cancellation as well as restore interruption.
        db.execute("UPDATE research_runs SET status='queued'", [])
            .unwrap();
        assert!(retry(db, &batch.id, &batch.items[0].instrument_id, true).is_err());
        cancel(db, &batch.id).unwrap();
        assert_eq!(get(db, &batch.id).unwrap().state, "cancelled");
        assert!(retry(db, &batch.id, &batch.items[0].instrument_id, false).is_err());
        let retried = retry(db, &batch.id, &batch.items[0].instrument_id, true).unwrap();
        assert_eq!(retried.items[0].attempts, 2);
        assert_eq!(retried.items[0].attempt_usage.len(), 2);
        assert_eq!(
            retried.items[0].attempt_usage[0]["runId"],
            batch.items[0].run_id
        );
        cancel(db, &batch.id).unwrap();
        assert!(retry(db, &batch.id, &batch.items[0].instrument_id, true).is_err());
        assert_eq!(
            repository::get(db, &run.id).unwrap().fingerprint,
            run.fingerprint
        );
        let impact = handoff::delete_impact(db, &run.id).unwrap();
        assert_eq!(impact.review_batches, 1);
        assert!(latest(db, &run.id, "wrong-fingerprint").is_err());
        assert_eq!(
            latest(db, &run.id, &run.fingerprint).unwrap()[0].status,
            "cancelled"
        );
        let accounting = serde_json::json!({"version":"root-tokens-1","sessionId":"fixture-session","finalized":true,"completed":true,"invalid":false,"truncated":false,
            "steps":{"1:1":{"ended":true,"sample":{"inputTokens":10,"outputTokens":5,"totalTokens":15,"cacheReadTokens":null,"cacheWriteTokens":null,"reasoningTokens":null}}}});
        db.execute("UPDATE research_runs SET plugin_usage=json_set(plugin_usage,'$.tokenAccounting',json(?1)) WHERE id=?2",params![accounting.to_string(),batch.items[0].run_id]).unwrap();
        let retry_manifest = storage
            .export_backup_manifest(serde_json::json!({}))
            .unwrap();
        storage.validate_backup(&retry_manifest).unwrap();
        let mut bad_marker = retry_manifest.clone();
        let row = bad_marker
            .data
            .tables
            .get_mut("research_runs")
            .unwrap()
            .iter_mut()
            .find(|r| r["id"] == batch.items[0].run_id)
            .unwrap();
        let mut meta: serde_json::Value =
            serde_json::from_str(row["plugin_usage"].as_str().unwrap()).unwrap();
        meta["selectionAttempt"]["instrumentId"] = serde_json::json!("CN:SH:600001");
        row.insert("plugin_usage".into(), serde_json::json!(meta.to_string()));
        assert!(storage.validate_backup(&bad_marker).is_err());
        meta["selectionAttempt"]["instrumentId"] = serde_json::json!(batch.items[0].instrument_id);
        meta["tokenAccounting"]["steps"]["1:1"]["sample"]["totalTokens"] = serde_json::json!(1);
        let row = bad_marker
            .data
            .tables
            .get_mut("research_runs")
            .unwrap()
            .iter_mut()
            .find(|r| r["id"] == batch.items[0].run_id)
            .unwrap();
        row.insert("plugin_usage".into(), serde_json::json!(meta.to_string()));
        assert!(storage.validate_backup(&bad_marker).is_err());
        storage.import_backup(&retry_manifest).unwrap();
        let db = &mut storage.connection;
        let recovered = get(db, &batch.id).unwrap();
        assert_eq!(recovered.items[0].attempt_usage.len(), 2);
        assert_eq!(
            recovered.items[0].attempt_usage[0]["usage"]["tokens"]["reportedTotalTokens"],
            15
        );
        let item = &batch.items[0];
        let checked = serde_json::json!({"version":review::VERSION,"instrumentId":item.instrument_id,"evidenceState":"insufficient","checkedAtMs":300});
        db.execute("UPDATE research_runs SET status='completed',report='fixture opinion',selection_review=?1 WHERE id=(SELECT run_id FROM selection_review_items WHERE batch_id=?2 AND instrument_id=?3)",params![checked.to_string(),batch.id,item.instrument_id]).unwrap();
        let summary = latest(db, &run.id, &run.fingerprint).unwrap();
        assert_eq!(summary[0].evidence_state.as_deref(), Some("insufficient"));
        assert_eq!(summary[0].checked_at_ms, Some(300));
        assert!(summary[0].has_report);
        assert_eq!(
            repository::get(db, &run.id).unwrap().result.candidates[0].evidence_state,
            "notReviewed"
        );
        let newer = create(
            db,
            Request {
                run_id: run.id.clone(),
                request_key: "batch-newer".into(),
                policy: policy.clone(),
                confirmed: true,
            },
        )
        .unwrap();
        let newest = latest(db, &run.id, &run.fingerprint).unwrap();
        assert!(newest
            .iter()
            .all(|s| s.status == "queued" && s.evidence_state.is_none()));
        assert!(newest.iter().all(|s| s.batch_id == newer.id));
        let impact = handoff::delete_impact(db, &run.id).unwrap();
        assert_eq!(impact.review_batches, 2);
        handoff::delete(db, &run.id, impact.research_tasks, 0).unwrap();
        assert!(latest(db, &run.id, &run.fingerprint).is_err());
        assert!(get(db, &batch.id).is_err());
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM research_tasks WHERE selection_run_id IS NULL",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            (batch.items.len() + newer.items.len()) as i64
        );
        drop(storage);
        let _ = std::fs::remove_file(path);
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub instrument_id: String,
    pub batch_id: String,
    pub task_id: String,
    pub run_id: String,
    pub status: String,
    pub model: String,
    pub evidence_state: Option<String>,
    pub checked_at_ms: Option<i64>,
    pub has_report: bool,
}
/// The newest batch attempt is supplemental follow-up, never a mutation of the frozen candidate.
pub(crate) fn latest(
    db: &Connection,
    parent: &str,
    fingerprint: &str,
) -> Result<Vec<Summary>, String> {
    let matches: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM selection_runs WHERE id=?1 AND fingerprint=?2)",
            params![parent, fingerprint],
            |r| r.get(0),
        )
        .map_err(err)?;
    if !matches {
        return Err("selection_reference_changed".into());
    }
    let mut statement=db.prepare("WITH latest AS (
        SELECT i.instrument_id,b.id AS batch_id,i.task_id,i.run_id,r.status,r.model,
        r.selection_review,r.report!='' AS has_report,
        row_number() OVER(PARTITION BY i.instrument_id ORDER BY b.created_at_ms DESC,b.rowid DESC) AS ordinal
        FROM selection_review_items i JOIN selection_review_batches b ON i.batch_id=b.id
        JOIN research_runs r ON r.id=i.run_id WHERE b.run_id=?1)
        SELECT instrument_id,batch_id,task_id,run_id,status,model,has_report,
        CASE WHEN status='completed' THEN json_extract(selection_review,'$.version') END,
        CASE WHEN status='completed' THEN json_extract(selection_review,'$.instrumentId') END,
        CASE WHEN status='completed' THEN json_extract(selection_review,'$.evidenceState') END,
        CASE WHEN status='completed' THEN json_extract(selection_review,'$.checkedAtMs') END
        FROM latest WHERE ordinal=1 ORDER BY instrument_id").map_err(err)?;
    let rows = statement
        .query_map([parent], |row| {
            Ok((
                Summary {
                    instrument_id: row.get(0)?,
                    batch_id: row.get(1)?,
                    task_id: row.get(2)?,
                    run_id: row.get(3)?,
                    status: row.get(4)?,
                    model: row.get(5)?,
                    has_report: row.get(6)?,
                    evidence_state: row.get(9)?,
                    checked_at_ms: row.get(10)?,
                },
                row.get::<_, Option<String>>(7)?,
                row.get::<_, Option<String>>(8)?,
            ))
        })
        .map_err(err)?;
    rows.map(|row| {
        let (summary, version, identity) = row.map_err(err)?;
        if summary.evidence_state.as_ref().is_some_and(|state| {
            !matches!(state.as_str(), "supported" | "insufficient" | "conflict")
        }) || (summary.evidence_state.is_some()
            && (version.as_deref() != Some(review::VERSION)
                || identity.as_deref() != Some(summary.instrument_id.as_str())
                || summary.checked_at_ms.is_none()))
        {
            return Err("selection_review_summary_invalid".into());
        }
        Ok(summary)
    })
    .collect()
}
#[tauri::command]
pub fn selection_review_latest(
    storage: State<'_, AppStorage>,
    run_id: String,
    fingerprint: String,
) -> Result<Vec<Summary>, String> {
    storage.with_db(|db| latest(&db.connection, &run_id, &fingerprint))
}
