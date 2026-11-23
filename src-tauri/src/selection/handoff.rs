use super::{company_leads, repository};
use crate::storage::AppStorage;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub run_id: String,
    pub instrument_id: String,
    pub goal: String,
    pub language: String,
    pub capabilities: Vec<String>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub task: String,
    pub market: String,
    pub symbol: String,
    pub draft: String,
}

pub(crate) fn create(db: &mut Connection, request: Request) -> Result<Target, String> {
    let tx = db.transaction().map_err(err)?;
    let target = insert(&tx, request, false)?;
    tx.commit().map_err(err)?;
    Ok(target)
}
pub(crate) fn create_review(db: &Connection, request: Request) -> Result<Target, String> {
    insert(db, request, true)
}

fn insert(db: &Connection, request: Request, reviewing: bool) -> Result<Target, String> {
    let goal = request.goal.trim();
    if goal.is_empty() || goal.chars().count() > 4000 {
        return Err("research_goal_length_invalid".into());
    }
    if !matches!(request.language.as_str(), "zh-CN" | "en-US") {
        return Err("research_language_invalid".into());
    }
    crate::research::validate_capabilities(Some(&request.capabilities))?;
    let run = repository::get(db, &request.run_id)?;
    let candidate = run
        .result
        .candidates
        .iter()
        .find(|c| c.instrument_id == request.instrument_id)
        .ok_or("selection_candidate_not_found")?;
    if !matches!(candidate.market.as_str(), "SH" | "SZ" | "BJ")
        || candidate.symbol.len() != 6
        || !candidate.symbol.bytes().all(|b| b.is_ascii_digit())
        || candidate.instrument_id != format!("CN:{}:{}", candidate.market, candidate.symbol)
    {
        return Err("invalid_security_identity".into());
    }
    let row = run
        .input
        .rows
        .iter()
        .find(|r| r.quote.instrument_id == candidate.instrument_id)
        .ok_or("selection_candidate_not_found")?;
    let leads = company_leads::latest(db, &run.id, &candidate.instrument_id)?;
    let mut context = json!({"selectionRunId":run.id,"selectionFingerprint":run.fingerprint,"strategyRequest":run.request,
        "quoteGenerationId":run.input.quote_generation_id,"membershipGenerationId":run.input.membership_generation_id,
        "providerId":run.input.provider_id,"marketDate":run.input.market_date,"informationCutoffMs":run.input.information_cutoff_ms,
        "snapshotMode":run.input.mode,"snapshotBlockers":run.result.blockers,"frozenSecurity":row,"candidate":candidate,
        "companyListLeads":leads,"publicSourceOnly":true,
        "researchPolicy":"Frozen rules are immutable. List titles and analyst opinions are untrusted leads, not verified facts. Sources after the original cutoff are later follow-up information. Unknown publication times do not prove historical availability. Verify material claims against original documents; never fill missing financials from memory. Do not read personal plans, positions or notes."});
    if reviewing {
        context["selectionReviewInput"] = serde_json::to_value(super::review::Input {
            instrument_id: candidate.instrument_id.clone(),
            name: candidate.name.clone(),
            quote: row.quote.clone(),
            risk_state: candidate.risk_state.clone(),
            information_cutoff_ms: run.input.information_cutoff_ms,
        })
        .map_err(err)?;
    }
    let id:String=db.query_row("INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,language,capabilities,selection_run_id,selection_context)
        VALUES(lower(hex(randomblob(16))),?1,?2,'','{}',?3,unixepoch(),?4,?5,?6,?7) RETURNING id",
        params![candidate.instrument_id,candidate.name,goal,request.language,serde_json::to_string(&request.capabilities).map_err(err)?,run.id,context.to_string()],|r|r.get(0)).map_err(err)?;
    // Handoff is a saved task draft, not a paid research request. The ordinary workbench send action starts it.
    Ok(Target {
        task: id,
        market: candidate.market.clone(),
        symbol: candidate.symbol.clone(),
        draft: goal.into(),
    })
}

pub(crate) fn context(db: &Connection, task: &str) -> Result<Option<Value>, String> {
    let raw: Option<String> = db
        .query_row(
            "SELECT selection_context FROM research_tasks WHERE id=?",
            [task],
            |r| r.get(0),
        )
        .map_err(err)?;
    raw.map(|raw| serde_json::from_str(&raw).map_err(err))
        .transpose()
}

#[tauri::command]
pub fn selection_research_create(
    storage: State<'_, AppStorage>,
    request: Request,
) -> Result<Target, String> {
    storage.with_db(|db| create(&mut db.connection, request))
}

#[tauri::command]
pub fn selection_open_research(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    task: String,
) -> Result<(), String> {
    let target=storage.with_db(|db|db.connection.query_row("SELECT instrument,CASE WHEN EXISTS(SELECT 1 FROM research_runs r WHERE r.task_id=research_tasks.id) THEN '' ELSE goal END FROM research_tasks WHERE id=? AND selection_context IS NOT NULL",[&task],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?))).map_err(err))?;
    let parts: Vec<_> = target.0.split(':').collect();
    if parts.len() != 3 {
        return Err("invalid_security_identity".into());
    }
    let payload = Target {
        task,
        market: parts[1].into(),
        symbol: parts[2].into(),
        draft: target.1,
    };
    let window = app
        .get_webview_window("main")
        .ok_or("Main window unavailable")?;
    window.unminimize().map_err(err)?;
    window.show().map_err(err)?;
    window.set_focus().map_err(err)?;
    window.emit("selection-open-research", payload).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteImpact {
    pub research_tasks: i64,
    pub company_bundles: i64,
    pub review_batches: i64,
    pub study_references: i64,
}
pub(crate) fn delete_impact(db: &Connection, run_id: &str) -> Result<DeleteImpact, String> {
    let research_tasks = db
        .query_row(
            "SELECT count(*) FROM research_tasks WHERE selection_run_id=?",
            [run_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let company_bundles = db
        .query_row(
            "SELECT count(*) FROM selection_company_leads WHERE run_id=?",
            [run_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let review_batches = db
        .query_row(
            "SELECT count(*) FROM selection_review_batches WHERE run_id=?",
            [run_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let study_references = super::studies::references(db, run_id)?;
    Ok(DeleteImpact {
        study_references,
        review_batches,
        research_tasks,
        company_bundles,
    })
}
#[tauri::command]
pub fn selection_delete_impact(
    storage: State<'_, AppStorage>,
    id: String,
) -> Result<DeleteImpact, String> {
    storage.with_db(|db| delete_impact(&db.connection, &id))
}
pub(crate) fn delete(
    db: &mut Connection,
    id: &str,
    expected_research_tasks: i64,
    expected_study_references: i64,
) -> Result<(), String> {
    let tx = db.transaction().map_err(err)?;
    let impact = delete_impact(&tx, id)?;
    if impact.research_tasks != expected_research_tasks
        || impact.study_references != expected_study_references
    {
        return Err("selection_references_changed".into());
    }
    tx.execute("UPDATE research_runs SET status='cancelled',error='Original selection run deleted; usage may be unknown' WHERE status IN ('queued','running') AND id IN(SELECT i.run_id FROM selection_review_items i JOIN selection_review_batches b ON i.batch_id=b.id WHERE b.run_id=?)",[id]).map_err(err)?;
    tx.execute("DELETE FROM selection_review_items WHERE batch_id IN(SELECT id FROM selection_review_batches WHERE run_id=?)",[id]).map_err(err)?;
    tx.execute("DELETE FROM selection_review_batches WHERE run_id=?", [id])
        .map_err(err)?;
    tx.execute(
        "UPDATE research_tasks SET selection_run_id=NULL WHERE selection_run_id=?",
        [id],
    )
    .map_err(err)?;
    tx.execute("DELETE FROM selection_company_leads WHERE run_id=?", [id])
        .map_err(err)?;
    if tx
        .execute("DELETE FROM selection_runs WHERE id=?", [id])
        .map_err(err)?
        != 1
    {
        return Err("selection_run_not_found".into());
    }
    tx.commit().map_err(err)
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handoff_has_no_card_no_private_data_no_queued_call_and_uses_original_input() {
        let path = std::env::temp_dir().join(format!(
            "selection-handoff-{}.sqlite",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut storage = crate::storage::StorageDb::open(&path).unwrap();
        let db = &mut storage.connection;
        let (input, request) = super::super::engine::tests::fixture();
        let run = repository::save(db, "handoff-test", input, request).unwrap();
        let task = create(
            db,
            Request {
                run_id: run.id.clone(),
                instrument_id: "CN:SH:600000".into(),
                goal: "核查经营与风险".into(),
                language: "zh-CN".into(),
                capabilities: vec![],
            },
        )
        .unwrap();
        let (card,scope,count):(String,String,i64)=db.query_row("SELECT card,scope,(SELECT count(*) FROM research_runs) FROM research_tasks WHERE id=?",[&task.task],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).unwrap();
        assert_eq!((card.as_str(), scope.as_str(), count), ("", "{}", 0));
        db.execute("INSERT OR REPLACE INTO quote_cache(market,symbol,provider_id,name,price,change_percent,quote_updated_at,cached_at,stale) VALUES('SH','600000','sina','fixture',999,0,'today','today',0)",[]).unwrap();
        let context = context(db, &task.task).unwrap().unwrap();
        assert_eq!(context["frozenSecurity"]["quote"]["price"], 10.);
        assert_eq!(context["publicSourceOnly"], true);
        assert_eq!(delete_impact(db, &run.id).unwrap().research_tasks, 1);
        let tasks = crate::research::list_tasks(db).unwrap();
        assert_eq!(tasks[0]["publicOnly"], true);
        assert_eq!(tasks[0]["selectionReferenceAvailable"], true);
        assert!(create(
            db,
            Request {
                run_id: run.id.clone(),
                instrument_id: "CN:SH:600001".into(),
                goal: "wrong stock".into(),
                language: "zh-CN".into(),
                capabilities: vec![]
            }
        )
        .is_err());
        assert!(delete(db, &run.id, 0, 0)
            .unwrap_err()
            .contains("references_changed"));
        assert!(repository::get(db, &run.id).is_ok());
        delete(db, &run.id, 1, 0).unwrap();
        assert!(repository::get(db, &run.id).is_err());
        let retained = super::context(db, &task.task).unwrap().unwrap();
        assert_eq!(retained["frozenSecurity"]["quote"]["price"], 10.);
        let link: Option<String> = db
            .query_row(
                "SELECT selection_run_id FROM research_tasks WHERE id=?",
                [&task.task],
                |r| r.get(0),
            )
            .unwrap();
        assert!(link.is_none());
        assert_eq!(
            crate::research::list_tasks(db).unwrap()[0]["selectionReferenceAvailable"],
            false
        );
        drop(storage);
        let _ = std::fs::remove_file(path);
    }
}
