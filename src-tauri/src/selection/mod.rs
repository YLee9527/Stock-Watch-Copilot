pub mod company_leads;
pub mod engine;
pub mod preferences;
mod providers;
pub mod repository;
pub mod types;
pub mod watchboard;

use crate::storage::AppStorage;
use serde::{Deserialize, Serialize};
use tauri::State;
use types::*;

pub use repository::initialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Readiness {
    provider_id: String,
    generation_id: String,
    captured_at_ms: i64,
    formal_ready: bool,
    blockers: Vec<String>,
    coverage: Coverage,
}

#[tauri::command]
pub fn selection_readiness(
    storage: State<'_, AppStorage>,
    provider_id: String,
    generation_id: String,
) -> Result<Readiness, String> {
    storage.with_db(|db| {
        let input = providers::freeze(db, &provider_id, &generation_id)?;
        let request = SelectionRequest {
            strategy_id: "quote".into(),
            strategy_version: engine::EXPERIMENTAL_VERSION.into(),
            boards: vec![Board::Main],
            conditions: vec![],
            sort_by: Field::Price,
            descending: true,
            confirmed: true,
            preview: true,
        };
        let result = engine::screen(&input, &request)?;
        Ok(Readiness {
            provider_id,
            generation_id,
            captured_at_ms: input.captured_at_ms,
            formal_ready: result.formal_ready,
            blockers: result.blockers,
            coverage: result.coverage,
        })
    })
}

#[tauri::command]
pub fn selection_defaults(
    storage: State<'_, AppStorage>,
) -> Result<Option<preferences::Defaults>, String> {
    storage.with_db(|db| preferences::load(&db.connection))
}

#[tauri::command]
pub fn selection_company_leads_latest(
    storage: State<'_, AppStorage>,
    run_id: String,
    instrument_id: String,
) -> Result<Option<company_leads::Bundle>, String> {
    storage.with_db(|db| company_leads::latest(&db.connection, &run_id, &instrument_id))
}

#[tauri::command]
pub fn selection_company_leads_save(
    storage: State<'_, AppStorage>,
    run_id: String,
    instrument_id: String,
    snapshot: company_leads::Snapshot,
) -> Result<company_leads::Bundle, String> {
    storage.with_db(|db| company_leads::save(&mut db.connection, &run_id, &instrument_id, snapshot))
}

#[tauri::command]
pub fn selection_save_defaults(
    storage: State<'_, AppStorage>,
    defaults: preferences::Defaults,
) -> Result<(), String> {
    storage.with_db(|db| preferences::save(&db.connection, defaults))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalogue {
    sources: Vec<providers::DataSourceStatus>,
    strategies: Vec<StrategyStatus>,
    history_limit: i64,
}

#[tauri::command]
pub fn selection_catalogue() -> Catalogue {
    Catalogue {
        sources: providers::registry()
            .into_iter()
            .map(|p| p.status())
            .collect(),
        strategies: engine::strategies(),
        history_limit: repository::MAX_RUNS,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunRequest {
    provider_id: String,
    generation_id: String,
    request_key: String,
    selection: SelectionRequest,
}

#[tauri::command]
pub fn selection_run(
    storage: State<'_, AppStorage>,
    request: RunRequest,
) -> Result<repository::SavedRun, String> {
    storage.with_db(|db| {
        engine::validate_request(&request.selection)?;
        if let Some(run) = repository::existing(&db.connection, &request.request_key)? {
            if run.input.provider_id != request.provider_id
                || run.input.quote_generation_id != request.generation_id
                || serde_json::to_value(&run.request).map_err(|e| e.to_string())?
                    != serde_json::to_value(&request.selection).map_err(|e| e.to_string())?
            {
                return Err("request_key_conflict".into());
            }
            return Ok(run);
        }
        let input = providers::freeze(db, &request.provider_id, &request.generation_id)?;
        repository::save(
            &mut db.connection,
            &request.request_key,
            input,
            request.selection,
        )
    })
}

#[tauri::command]
pub fn selection_history(
    storage: State<'_, AppStorage>,
) -> Result<Vec<repository::HistoryRow>, String> {
    storage.with_db(|db| repository::history(&db.connection))
}

#[tauri::command]
pub fn selection_load(
    storage: State<'_, AppStorage>,
    id: String,
) -> Result<repository::SavedRun, String> {
    storage.with_db(|db| repository::get(&db.connection, &id))
}

#[tauri::command]
pub fn selection_rename(
    storage: State<'_, AppStorage>,
    id: String,
    name: String,
) -> Result<(), String> {
    storage.with_db(|db| repository::rename(&db.connection, &id, &name))
}

#[tauri::command]
pub fn selection_delete(
    storage: State<'_, AppStorage>,
    id: String,
    confirmed: bool,
) -> Result<(), String> {
    if !confirmed {
        return Err("confirm_history_deletion".into());
    }
    storage.with_db(|db| {
        // Research references are introduced with the handoff node; never cascade into watchboard data.
        let tx = db.connection.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM selection_company_leads WHERE run_id=?", [&id])
            .map_err(|e| e.to_string())?;
        let n = tx
            .execute("DELETE FROM selection_runs WHERE id=?", [id])
            .map_err(|e| e.to_string())?;
        if n != 1 {
            return Err("selection_run_not_found".into());
        }
        tx.commit().map_err(|e| e.to_string())
    })
}
