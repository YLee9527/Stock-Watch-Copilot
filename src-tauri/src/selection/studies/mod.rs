pub mod sampling;
use super::{
    repository,
    types::{Board, ConditionOrigin, SelectionRequest},
};
use crate::storage::AppStorage;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
pub const VERSION: &str = "selection-forward-rules-1";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Costs {
    pub commission_bps: f64,
    pub minimum_commission_cny: f64,
    pub sell_stamp_tax_bps: f64,
    pub transfer_bps: f64,
    pub slippage_bps: Vec<f64>,
    pub participation_limit: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Plan {
    pub name: String,
    pub horizons_trading_days: Vec<u16>,
    pub benchmark_name: String,
    pub benchmark_version: String,
    pub costs: Costs,
    pub sample_limit: usize,
    pub seed: String,
    pub allow_unverified: bool,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Create {
    pub baseline_run_id: String,
    pub request_key: String,
    pub plan: Plan,
    pub confirmed: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Protocol {
    pub version: String,
    pub name: String,
    pub created_at_ms: i64,
    pub baseline_run_id: String,
    pub baseline_fingerprint: String,
    pub baseline_quote_generation: String,
    pub baseline_membership_generation: String,
    pub parameters: SelectionRequest,
    pub engine_version: String,
    pub provider_id: String,
    pub node_id: String,
    pub horizons_trading_days: Vec<u16>,
    pub benchmark_name: String,
    pub benchmark_version: String,
    pub costs: Costs,
    pub sample_limit: usize,
    pub seed: String,
    pub allow_unverified: bool,
    pub ai_evaluation: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Study {
    pub id: String,
    pub fingerprint: String,
    pub protocol: Protocol,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InputPayload {
    pub version: String,
    pub study_fingerprint: String,
    pub sealed_at_ms: i64,
    pub source: repository::SavedRun,
    pub sampling: sampling::Sample,
    pub formal_input: bool,
    pub ai_evaluation_eligible: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SealedInput {
    pub id: String,
    pub study_id: String,
    pub fingerprint: String,
    pub payload: InputPayload,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputView {
    pub id: String,
    pub study_id: String,
    pub fingerprint: String,
    pub source_run_id: String,
    pub sealed_at_ms: i64,
    pub market_date: Option<String>,
    pub formal_input: bool,
    pub sampling: sampling::Sample,
    pub original_reference_available: bool,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyView {
    pub study: Study,
    pub input_count: usize,
    pub original_reference_available: bool,
}

pub fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS selection_studies(id TEXT PRIMARY KEY,request_key TEXT NOT NULL UNIQUE,created_at_ms INTEGER NOT NULL,payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS selection_study_inputs(id TEXT PRIMARY KEY,study_id TEXT NOT NULL REFERENCES selection_studies(id),source_run_id TEXT NOT NULL,quote_generation TEXT NOT NULL,membership_generation TEXT NOT NULL,sealed_at_ms INTEGER NOT NULL,payload TEXT NOT NULL,UNIQUE(study_id,source_run_id),UNIQUE(study_id,quote_generation,membership_generation));").map_err(err)
}
fn bounded(s: &str, max: usize) -> bool {
    !s.trim().is_empty() && s.chars().count() <= max
}
fn validate_plan(p: &Plan) -> Result<(), String> {
    let c = &p.costs;
    let mut horizons = p.horizons_trading_days.clone();
    horizons.sort();
    horizons.dedup();
    if !bounded(&p.name, 80)
        || !bounded(&p.benchmark_name, 120)
        || !bounded(&p.benchmark_version, 120)
        || p.seed.len() != 32
        || !p.seed.bytes().all(|b| b.is_ascii_hexdigit())
        || !(1..=200).contains(&p.sample_limit)
        || horizons.is_empty()
        || horizons.len() > 6
        || horizons.len() != p.horizons_trading_days.len()
        || horizons.iter().any(|n| !(1..=750).contains(n))
        || [
            c.commission_bps,
            c.minimum_commission_cny,
            c.sell_stamp_tax_bps,
            c.transfer_bps,
            c.participation_limit,
        ]
        .iter()
        .any(|v| !v.is_finite())
        || !(0.0..=1000.0).contains(&c.commission_bps)
        || !(0.0..=10000.0).contains(&c.minimum_commission_cny)
        || !(0.0..=100.0).contains(&c.sell_stamp_tax_bps)
        || !(0.0..=100.0).contains(&c.transfer_bps)
        || c.participation_limit <= 0.
        || c.participation_limit > 1.
        || c.slippage_bps.is_empty()
        || c.slippage_bps.len() > 6
        || c.slippage_bps
            .iter()
            .enumerate()
            .any(|(i, value)| c.slippage_bps[..i].contains(value))
        || c.slippage_bps
            .iter()
            .any(|v| !v.is_finite() || !(0.0..=1000.0).contains(v))
    {
        return Err("study_protocol_invalid".into());
    }
    Ok(())
}
fn parameters(request: &SelectionRequest) -> SelectionRequest {
    let mut result = request.clone();
    result.confirmed = false;
    result.draft = None;
    for condition in &mut result.conditions {
        condition.origin = ConditionOrigin::User;
    }
    result.conditions.sort_by_key(|c| c.field);
    result.boards.sort_by_key(|b| match b {
        Board::Main => 0,
        Board::Growth => 1,
        Board::Star => 2,
        Board::Beijing => 3,
    });
    result
}
pub(crate) fn digest(value: &impl Serialize) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(value).map_err(err)?)
    ))
}
fn validate_study(study: &Study) -> Result<(), String> {
    let p = &study.protocol;
    validate_plan(&Plan {
        name: p.name.clone(),
        horizons_trading_days: p.horizons_trading_days.clone(),
        benchmark_name: p.benchmark_name.clone(),
        benchmark_version: p.benchmark_version.clone(),
        costs: p.costs.clone(),
        sample_limit: p.sample_limit,
        seed: p.seed.clone(),
        allow_unverified: p.allow_unverified,
    })?;
    if p.version != VERSION
        || p.ai_evaluation
        || p.created_at_ms <= 0
        || p.parameters.confirmed
        || p.parameters.draft.is_some()
        || digest(&parameters(&p.parameters))? != digest(&p.parameters)?
        || study.fingerprint != digest(p)?
        || !bounded(&study.id, 200)
        || !bounded(&p.baseline_run_id, 200)
        || p.baseline_fingerprint.len() != 64
        || p.engine_version != super::engine::ENGINE_VERSION
        || !bounded(&p.provider_id, 100)
        || !bounded(&p.node_id, 200)
    {
        return Err("study_integrity_failed".into());
    }
    super::engine::validate_request(&SelectionRequest {
        confirmed: true,
        ..p.parameters.clone()
    })
}
pub(crate) fn get(db: &Connection, id: &str) -> Result<Study, String> {
    let raw: String = db
        .query_row(
            "SELECT payload FROM selection_studies WHERE id=?",
            [id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let study: Study = serde_json::from_str(&raw).map_err(err)?;
    validate_study(&study)?;
    if study.id != id {
        return Err("study_identity_mismatch".into());
    }
    Ok(study)
}
pub(crate) fn create_at(
    db: &mut Connection,
    mut request: Create,
    now: i64,
) -> Result<Study, String> {
    if !request.confirmed {
        return Err("confirm_study_registration".into());
    }
    validate_plan(&request.plan)?;
    request.plan.seed.make_ascii_lowercase();
    if request.request_key.is_empty()
        || request.request_key.len() > 100
        || !request
            .request_key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("invalid_request_key".into());
    }
    let existing: Option<String> = db
        .query_row(
            "SELECT id FROM selection_studies WHERE request_key=?",
            [&request.request_key],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if let Some(id) = existing {
        let study = get(db, &id)?;
        let p = &study.protocol;
        let proposed = Plan {
            name: p.name.clone(),
            horizons_trading_days: p.horizons_trading_days.clone(),
            benchmark_name: p.benchmark_name.clone(),
            benchmark_version: p.benchmark_version.clone(),
            costs: p.costs.clone(),
            sample_limit: p.sample_limit,
            seed: p.seed.clone(),
            allow_unverified: p.allow_unverified,
        };
        if request.baseline_run_id != p.baseline_run_id
            || serde_json::to_value(&proposed).map_err(err)?
                != serde_json::to_value(&request.plan).map_err(err)?
        {
            return Err("request_key_conflict".into());
        }
        return Ok(study);
    }
    let baseline = repository::get(db, &request.baseline_run_id)?;
    if now <= 0
        || baseline.created_at_ms > now
        || baseline.input.captured_at_ms > now
        || baseline.input.information_cutoff_ms > now
    {
        return Err("study_clock_order_unknown".into());
    }
    let p = request.plan;
    let protocol = Protocol {
        version: VERSION.into(),
        name: p.name,
        created_at_ms: now,
        baseline_run_id: baseline.id,
        baseline_fingerprint: baseline.fingerprint,
        baseline_quote_generation: baseline.input.quote_generation_id,
        baseline_membership_generation: baseline.input.membership_generation_id,
        parameters: parameters(&baseline.request),
        engine_version: baseline.result.engine_version,
        provider_id: baseline.input.provider_id,
        node_id: baseline.input.node_id,
        horizons_trading_days: p.horizons_trading_days,
        benchmark_name: p.benchmark_name,
        benchmark_version: p.benchmark_version,
        costs: p.costs,
        sample_limit: p.sample_limit,
        seed: p.seed.to_lowercase(),
        allow_unverified: p.allow_unverified,
        ai_evaluation: false,
    };
    let id: String = db
        .query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
        .map_err(err)?;
    let study = Study {
        id,
        fingerprint: digest(&protocol)?,
        protocol,
    };
    validate_study(&study)?;
    let count: i64 = db
        .query_row("SELECT count(*) FROM selection_studies", [], |r| r.get(0))
        .map_err(err)?;
    if count >= 250 {
        return Err("study_history_full".into());
    }
    db.execute(
        "INSERT INTO selection_studies(id,request_key,created_at_ms,payload) VALUES(?1,?2,?3,?4)",
        params![
            study.id,
            request.request_key,
            now,
            serde_json::to_string(&study).map_err(err)?
        ],
    )
    .map_err(err)?;
    Ok(study)
}
fn verify_input(study: &Study, input: &SealedInput) -> Result<(), String> {
    let p = &study.protocol;
    let body = &input.payload;
    let run = &body.source;
    repository::verify(run)?;
    if body.version != VERSION
        || input.study_id != study.id
        || body.study_fingerprint != study.fingerprint
        || input.fingerprint != digest(body)?
        || body.ai_evaluation_eligible
        || body.sealed_at_ms <= p.created_at_ms
        || run.created_at_ms <= p.created_at_ms
        || run.input.captured_at_ms <= p.created_at_ms
        || run.input.information_cutoff_ms <= p.created_at_ms
        || run.created_at_ms > body.sealed_at_ms
        || run.input.captured_at_ms > body.sealed_at_ms
        || run.input.information_cutoff_ms > body.sealed_at_ms
        || run.input.quote_generation_id == p.baseline_quote_generation
        || run.input.provider_id != p.provider_id
        || run.input.node_id != p.node_id
        || run.result.engine_version != p.engine_version
        || digest(&parameters(&run.request))? != digest(&p.parameters)?
        || body.formal_input != run.result.formal_ready
        || (!p.allow_unverified && !body.formal_input)
        || body.sampling != sampling::draw(run, p)?
    {
        return Err("study_input_not_eligible".into());
    }
    Ok(())
}
pub(crate) fn seal_at(
    db: &mut Connection,
    study_id: &str,
    run_id: &str,
    confirmed: bool,
    now: i64,
) -> Result<SealedInput, String> {
    if !confirmed {
        return Err("confirm_study_input_seal".into());
    }
    let study = get(db, study_id)?;
    let run = repository::get(db, run_id)?;
    let raw: Option<String> = db
        .query_row(
            "SELECT payload FROM selection_study_inputs WHERE study_id=?1 AND source_run_id=?2",
            params![study_id, run_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if let Some(raw) = raw {
        let stored: SealedInput = serde_json::from_str(&raw).map_err(err)?;
        verify_input(&study, &stored)?;
        if stored.payload.source.fingerprint != run.fingerprint {
            return Err("study_source_changed".into());
        }
        return Ok(stored);
    }
    let sampling = sampling::draw(&run, &study.protocol)?;
    let payload = InputPayload {
        version: VERSION.into(),
        study_fingerprint: study.fingerprint.clone(),
        sealed_at_ms: now,
        formal_input: run.result.formal_ready,
        source: run,
        sampling,
        ai_evaluation_eligible: false,
    };
    let id: String = db
        .query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
        .map_err(err)?;
    let input = SealedInput {
        id,
        study_id: study_id.into(),
        fingerprint: digest(&payload)?,
        payload,
    };
    verify_input(&study, &input)?;
    let duplicate:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM selection_study_inputs WHERE study_id=?1 AND quote_generation=?2 AND membership_generation=?3)",params![study_id,input.payload.source.input.quote_generation_id,input.payload.source.input.membership_generation_id],|r|r.get(0)).map_err(err)?;
    if duplicate {
        return Err("study_generation_already_sealed".into());
    }
    let raw = serde_json::to_string(&input).map_err(err)?;
    if raw.len() > 16 * 1024 * 1024 {
        return Err("study_input_too_large".into());
    }
    let (count,bytes):(i64,i64)=db.query_row("SELECT count(*),coalesce(sum(length(CAST(payload AS BLOB))),0) FROM selection_study_inputs",[],|r|Ok((r.get(0)?,r.get(1)?))).map_err(err)?;
    if count >= 1000 || bytes + raw.len() as i64 > 256 * 1024 * 1024 {
        return Err("study_input_history_full".into());
    }
    db.execute("INSERT INTO selection_study_inputs(id,study_id,source_run_id,quote_generation,membership_generation,sealed_at_ms,payload) VALUES(?1,?2,?3,?4,?5,?6,?7)",params![input.id,study_id,run_id,input.payload.source.input.quote_generation_id,input.payload.source.input.membership_generation_id,now,raw]).map_err(err)?;
    Ok(input)
}
fn now() -> Result<i64, String> {
    Ok(std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(err)?
        .as_millis() as i64)
}
#[tauri::command]
pub fn selection_study_create(
    storage: State<'_, AppStorage>,
    request: Create,
) -> Result<Study, String> {
    storage.with_db(|db| create_at(&mut db.connection, request, now()?))
}
#[tauri::command]
pub fn selection_study_seal(
    storage: State<'_, AppStorage>,
    study_id: String,
    run_id: String,
    confirmed: bool,
) -> Result<InputView, String> {
    storage.with_db(|db| {
        let input = seal_at(&mut db.connection, &study_id, &run_id, confirmed, now()?)?;
        input_view(&db.connection, input)
    })
}
fn input_view(db: &Connection, input: SealedInput) -> Result<InputView, String> {
    let original_reference_available = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM selection_runs WHERE id=?1 AND fingerprint=?2)",
            params![input.payload.source.id, input.payload.source.fingerprint],
            |r| r.get(0),
        )
        .map_err(err)?;
    Ok(InputView {
        id: input.id,
        study_id: input.study_id,
        fingerprint: input.fingerprint,
        source_run_id: input.payload.source.id,
        sealed_at_ms: input.payload.sealed_at_ms,
        market_date: input.payload.source.input.market_date,
        formal_input: input.payload.formal_input,
        sampling: input.payload.sampling,
        original_reference_available,
    })
}
#[tauri::command]
pub fn selection_study_list(storage: State<'_, AppStorage>) -> Result<Vec<StudyView>, String> {
    storage.with_db(|db|{
    let mut q=db.connection.prepare("SELECT id FROM selection_studies ORDER BY created_at_ms DESC,rowid DESC LIMIT 250").map_err(err)?;
    let ids=q.query_map([],|r|r.get::<_,String>(0)).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;
    ids.into_iter().map(|id|{let study=get(&db.connection,&id)?;let input_count=db.connection.query_row("SELECT count(*) FROM selection_study_inputs WHERE study_id=?",[&id],|r|r.get(0)).map_err(err)?;let original_reference_available=db.connection.query_row("SELECT EXISTS(SELECT 1 FROM selection_runs WHERE id=?1 AND fingerprint=?2)",params![study.protocol.baseline_run_id,study.protocol.baseline_fingerprint],|r|r.get(0)).map_err(err)?;Ok(StudyView{study,input_count,original_reference_available})}).collect()
})
}
#[tauri::command]
pub fn selection_study_inputs(
    storage: State<'_, AppStorage>,
    study_id: String,
) -> Result<Vec<InputView>, String> {
    storage.with_db(|db|{
    let study=get(&db.connection,&study_id)?;let mut q=db.connection.prepare("SELECT payload FROM selection_study_inputs WHERE study_id=? ORDER BY sealed_at_ms DESC,id DESC LIMIT 20").map_err(err)?;
    let raw=q.query_map([study_id],|r|r.get::<_,String>(0)).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;
    raw.into_iter().map(|s|{let input=serde_json::from_str(&s).map_err(err)?;verify_input(&study,&input)?;input_view(&db.connection,input)}).collect()
})
}
#[tauri::command]
pub fn selection_study_delete(
    storage: State<'_, AppStorage>,
    id: String,
    expected_inputs: usize,
    confirmed: bool,
) -> Result<(), String> {
    storage.with_db(|db| remove(&mut db.connection, &id, expected_inputs, confirmed))
}
pub(crate) fn remove(
    db: &mut Connection,
    id: &str,
    expected_inputs: usize,
    confirmed: bool,
) -> Result<(), String> {
    if !confirmed {
        return Err("confirm_study_deletion".into());
    }
    let tx = db.transaction().map_err(err)?;
    get(&tx, &id)?;
    let count: usize = tx
        .query_row(
            "SELECT count(*) FROM selection_study_inputs WHERE study_id=?",
            [&id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if count != expected_inputs {
        return Err("study_inputs_changed".into());
    }
    tx.execute("DELETE FROM selection_study_inputs WHERE study_id=?", [&id])
        .map_err(err)?;
    tx.execute("DELETE FROM selection_studies WHERE id=?", [&id])
        .map_err(err)?;
    tx.commit().map_err(err)
}
pub(crate) fn references(db: &Connection, run: &str) -> Result<i64, String> {
    db.query_row("SELECT (SELECT count(*) FROM selection_studies WHERE json_extract(payload,'$.protocol.baselineRunId')=?1)+(SELECT count(*) FROM selection_study_inputs WHERE source_run_id=?1)",[run],|r|r.get(0)).map_err(err)
}
pub(crate) fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub(crate) fn validate_backup(
    tables: &std::collections::BTreeMap<String, Vec<serde_json::Map<String, serde_json::Value>>>,
) -> Result<(), String> {
    use serde_json::Value;
    use std::collections::{BTreeMap, BTreeSet};
    let rows = |key: &str| tables.get(key).map(Vec::as_slice).unwrap_or(&[]);
    let study_rows = rows("selection_studies");
    let inputs = rows("selection_study_inputs");
    if study_rows.len() > 250 || inputs.len() > 1000 {
        return Err("study_backup_quota".into());
    }
    let mut studies = BTreeMap::new();
    let mut keys = BTreeSet::new();
    for row in study_rows {
        let raw = row
            .get("payload")
            .and_then(Value::as_str)
            .filter(|s| s.len() <= 64 * 1024)
            .ok_or("study_backup_payload")?;
        let study: Study = serde_json::from_str(raw).map_err(err)?;
        validate_study(&study)?;
        let key = row
            .get("request_key")
            .and_then(Value::as_str)
            .filter(|s| {
                !s.is_empty()
                    && s.len() <= 100
                    && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
            .ok_or("study_backup_request_key")?;
        if row.get("id").and_then(Value::as_str) != Some(study.id.as_str())
            || row.get("created_at_ms").and_then(Value::as_i64)
                != Some(study.protocol.created_at_ms)
            || !keys.insert(key)
            || studies.insert(study.id.clone(), study).is_some()
        {
            return Err("study_backup_identity".into());
        }
    }
    let mut ids = BTreeSet::new();
    let mut sources = BTreeSet::new();
    let mut generations = BTreeSet::new();
    let mut bytes = 0usize;
    for row in inputs {
        let raw = row
            .get("payload")
            .and_then(Value::as_str)
            .filter(|s| s.len() <= 16 * 1024 * 1024)
            .ok_or("study_backup_input_payload")?;
        bytes += raw.len();
        if bytes > 256 * 1024 * 1024 {
            return Err("study_input_history_full".into());
        }
        let input: SealedInput = serde_json::from_str(raw).map_err(err)?;
        let study = studies
            .get(&input.study_id)
            .ok_or("study_backup_missing_protocol")?;
        verify_input(study, &input)?;
        let source = &input.payload.source;
        if row.get("id").and_then(Value::as_str) != Some(input.id.as_str())
            || row.get("study_id").and_then(Value::as_str) != Some(input.study_id.as_str())
            || row.get("source_run_id").and_then(Value::as_str) != Some(source.id.as_str())
            || row.get("quote_generation").and_then(Value::as_str)
                != Some(source.input.quote_generation_id.as_str())
            || row.get("membership_generation").and_then(Value::as_str)
                != Some(source.input.membership_generation_id.as_str())
            || row.get("sealed_at_ms").and_then(Value::as_i64) != Some(input.payload.sealed_at_ms)
            || !ids.insert(input.id)
            || !sources.insert((input.study_id.clone(), source.id.clone()))
            || !generations.insert((
                input.study_id,
                source.input.quote_generation_id.clone(),
                source.input.membership_generation_id.clone(),
            ))
        {
            return Err("study_backup_input_identity".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
