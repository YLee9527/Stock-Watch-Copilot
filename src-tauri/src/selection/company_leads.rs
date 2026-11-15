//! Company list responses are untrusted research leads, never verified financial facts.
use super::repository::{self, SavedRun};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    CompanyNews,
    CompanyAnnouncement,
    ResearchReport,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SourceState {
    Fresh,
    Cached,
    Empty,
    Error,
    Unsupported,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Item {
    pub kind: Kind,
    pub source_name: String,
    pub title: String,
    pub url: Option<String>,
    pub published_at: Option<String>,
    pub summary: String,
    pub relevance: Option<String>,
    pub report_type: Option<String>,
    pub organization: Option<String>,
    pub analyst: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Source {
    pub kind: Kind,
    pub state: SourceState,
    pub fetched_at: Option<String>,
    pub items: Vec<Item>,
    pub error_message: Option<String>,
    pub overview_url: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Snapshot {
    pub market: String,
    pub symbol: String,
    pub created_at: String,
    pub sources: BTreeMap<Kind, Source>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Timing {
    BeforeOrAtCutoff,
    AfterCutoff,
    Unknown,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lead {
    pub item: Item,
    pub state: SourceState,
    pub timing: Timing,
    pub reference_key: String,
    pub independent_origin_verified: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Bundle {
    pub id: String,
    pub run_id: String,
    pub instrument_id: String,
    pub review_at_ms: i64,
    pub original_cutoff_ms: i64,
    pub source_id: String,
    pub snapshot: Snapshot,
    pub leads: Vec<Lead>,
}

pub fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS selection_company_leads(
        id TEXT PRIMARY KEY,run_id TEXT NOT NULL REFERENCES selection_runs(id),
        instrument_id TEXT NOT NULL,review_at_ms INTEGER NOT NULL,
        content_hash TEXT NOT NULL,payload TEXT NOT NULL,
        UNIQUE(run_id,instrument_id,content_hash));
        CREATE INDEX IF NOT EXISTS selection_lead_history ON selection_company_leads(run_id,instrument_id,review_at_ms DESC,id);").map_err(err)
}

pub fn latest(db: &Connection, run_id: &str, instrument: &str) -> Result<Option<Bundle>, String> {
    let raw:Option<String>=db.query_row("SELECT payload FROM selection_company_leads WHERE run_id=?1 AND instrument_id=?2 ORDER BY review_at_ms DESC,id DESC LIMIT 1",
        params![run_id,instrument],|r|r.get(0)).optional().map_err(err)?;
    raw.map(|raw| serde_json::from_str(&raw).map_err(err))
        .transpose()
}

pub fn save(
    db: &mut Connection,
    run_id: &str,
    instrument: &str,
    snapshot: Snapshot,
) -> Result<Bundle, String> {
    let run = repository::get(db, run_id)?;
    let now: i64 = db
        .query_row("SELECT unixepoch()*1000", [], |r| r.get(0))
        .map_err(err)?;
    let content_hash = source_hash(&snapshot)?;
    let old:Option<String>=db.query_row("SELECT payload FROM selection_company_leads WHERE run_id=?1 AND instrument_id=?2 AND content_hash=?3",
        params![run_id,instrument,content_hash],|r|r.get(0)).optional().map_err(err)?;
    if let Some(raw) = old {
        return serde_json::from_str(&raw).map_err(err);
    }
    let leads = validate(db, &run, instrument, &snapshot, now)?;
    let id: String = db
        .query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
        .map_err(err)?;
    let bundle = Bundle {
        id,
        run_id: run_id.into(),
        instrument_id: instrument.into(),
        review_at_ms: now,
        original_cutoff_ms: run.input.information_cutoff_ms,
        source_id: "sina-company-lists-1".into(),
        snapshot,
        leads,
    };
    let raw = serde_json::to_string(&bundle).map_err(err)?;
    if raw.len() > 128 * 1024 {
        return Err("company_leads_too_large".into());
    }
    let tx = db.transaction().map_err(err)?;
    let (count,bytes):(i64,i64)=tx.query_row("SELECT count(*),coalesce(sum(length(CAST(payload AS BLOB))),0) FROM selection_company_leads",[],|r|Ok((r.get(0)?,r.get(1)?))).map_err(err)?;
    if count >= 1000 || bytes + raw.len() as i64 > 128 * 1024 * 1024 {
        return Err("company_leads_quota_reached".into());
    }
    tx.execute("INSERT INTO selection_company_leads(id,run_id,instrument_id,review_at_ms,content_hash,payload) VALUES(?1,?2,?3,?4,?5,?6)",
        params![bundle.id,run_id,instrument,now,content_hash,raw]).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(bundle)
}

fn source_hash(snapshot: &Snapshot) -> Result<String, String> {
    // Collection-state changes matter; a new view timestamp alone does not create another copy.
    Ok(format!(
        "{:x}",
        Sha256::digest(
            serde_json::to_vec(&(&snapshot.market, &snapshot.symbol, &snapshot.sources))
                .map_err(err)?
        )
    ))
}

fn permitted(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https"
            && u.username().is_empty()
            && u.password().is_none()
            && u.port().is_none()
            && matches!(
                u.host_str(),
                Some(
                    "finance.sina.com.cn"
                        | "vip.stock.finance.sina.com.cn"
                        | "stock.finance.sina.com.cn"
                        | "cj.sina.cn"
                )
            )
    })
}

fn timestamp(db: &Connection, raw: &str) -> Option<i64> {
    db.query_row("SELECT unixepoch(?1)*1000", [raw], |r| {
        r.get::<_, Option<i64>>(0)
    })
    .ok()
    .flatten()
}

fn timing(db: &Connection, published: Option<&str>, cutoff: i64) -> Timing {
    let Some(raw) = published else {
        return Timing::Unknown;
    };
    if raw.len() == 10 {
        let valid: bool = db
            .query_row("SELECT coalesce(date(?1,'+0 days')=?1,0)", [raw], |r| {
                r.get(0)
            })
            .unwrap_or(false);
        if !valid {
            return Timing::Unknown;
        }
        let cutoff_date: String = db
            .query_row(
                "SELECT date(?1/1000,'unixepoch','+8 hours')",
                [cutoff],
                |r| r.get(0),
            )
            .unwrap_or_default();
        return match raw.cmp(cutoff_date.as_str()) {
            std::cmp::Ordering::Less => Timing::BeforeOrAtCutoff,
            std::cmp::Ordering::Greater => Timing::AfterCutoff,
            _ => Timing::Unknown,
        };
    }
    // The existing Sina list parser emits China-local minute timestamps, or an ISO timestamp.
    let normalized = if raw.len() == 16 && raw.as_bytes().get(10) == Some(&b' ') {
        format!("{}T{}:00+08:00", &raw[..10], &raw[11..])
    } else if raw.contains('T')
        && (raw.ends_with('Z')
            || raw
                .get(19..)
                .is_some_and(|s| s.contains('+') || s.contains('-')))
    {
        raw.into()
    } else {
        return Timing::Unknown;
    };
    match timestamp(db, &normalized) {
        Some(t) if t <= cutoff => Timing::BeforeOrAtCutoff,
        Some(_) => Timing::AfterCutoff,
        None => Timing::Unknown,
    }
}

fn validate(
    db: &Connection,
    run: &SavedRun,
    instrument: &str,
    snapshot: &Snapshot,
    now: i64,
) -> Result<Vec<Lead>, String> {
    if instrument != format!("CN:{}:{}", snapshot.market, snapshot.symbol)
        || !run
            .result
            .candidates
            .iter()
            .any(|c| c.instrument_id == instrument)
    {
        return Err("company_leads_identity_mismatch".into());
    }
    if timestamp(db, &snapshot.created_at).is_none_or(|t| t > now + 5000 || t <= 0) {
        return Err("invalid_company_collection_time".into());
    }
    if snapshot.sources.len() != 3
        || ![
            Kind::CompanyNews,
            Kind::CompanyAnnouncement,
            Kind::ResearchReport,
        ]
        .iter()
        .all(|k| snapshot.sources.contains_key(k))
    {
        return Err("incomplete_company_source_states".into());
    }
    let mut leads = Vec::new();
    let mut references = BTreeSet::new();
    for (kind, source) in &snapshot.sources {
        if source.kind != *kind
            || source.items.len() > 10
            || source
                .error_message
                .as_ref()
                .is_some_and(|s| s.len() > 4000)
            || source
                .overview_url
                .as_deref()
                .is_some_and(|u| !permitted(u))
        {
            return Err("invalid_company_source".into());
        }
        if matches!(
            source.state,
            SourceState::Fresh | SourceState::Cached | SourceState::Empty
        ) && source
            .fetched_at
            .as_deref()
            .and_then(|s| timestamp(db, s))
            .is_none_or(|t| t > now + 5000 || t <= 0)
        {
            return Err("invalid_company_collection_time".into());
        }
        if matches!(
            source.state,
            SourceState::Error | SourceState::Unsupported | SourceState::Empty
        ) && !source.items.is_empty()
        {
            return Err("invalid_company_source_state".into());
        }
        for item in &source.items {
            if item.kind != *kind
                || item.title.trim().is_empty()
                || item.title.len() > 2000
                || item.summary.len() > 16000
                || item.source_name.len() > 300
                || [
                    &item.relevance,
                    &item.report_type,
                    &item.organization,
                    &item.analyst,
                    &item.published_at,
                ]
                .into_iter()
                .flatten()
                .any(|s| s.len() > 1000)
                || item
                    .url
                    .as_deref()
                    .is_some_and(|u| u.len() > 4000 || !permitted(u))
            {
                return Err("invalid_company_lead".into());
            }
            let key = if let Some(raw) = &item.url {
                let mut url = reqwest::Url::parse(raw).map_err(err)?;
                url.set_fragment(None);
                url.to_string()
            } else {
                format!("{:?}:{}:{:?}", item.kind, item.title, item.published_at)
            };
            let reference_key = format!("{:x}", Sha256::digest(key.as_bytes()));
            // Identical references are not independent evidence. Different URLs remain unverified origins.
            if !references.insert(reference_key.clone()) {
                continue;
            }
            leads.push(Lead {
                item: item.clone(),
                state: source.state,
                timing: timing(
                    db,
                    item.published_at.as_deref(),
                    run.input.information_cutoff_ms,
                ),
                reference_key,
                independent_origin_verified: false,
            });
        }
    }
    Ok(leads)
}

pub fn validate_backup(
    db: &Connection,
    rows: &[serde_json::Map<String, serde_json::Value>],
    runs: &[serde_json::Map<String, serde_json::Value>],
) -> Result<(), String> {
    let mut inputs = BTreeMap::new();
    for row in runs {
        let run: SavedRun = serde_json::from_str(
            row.get("payload")
                .and_then(|v| v.as_str())
                .ok_or("selection_backup_payload_missing")?,
        )
        .map_err(err)?;
        inputs.insert(run.id.clone(), run);
    }
    let mut ids = BTreeSet::new();
    let mut keys = BTreeSet::new();
    let mut bytes = 0;
    if rows.len() > 1000 {
        return Err("company_leads_quota_reached".into());
    }
    for row in rows {
        let raw = row
            .get("payload")
            .and_then(|v| v.as_str())
            .ok_or("company_backup_payload_missing")?;
        bytes += raw.len();
        if raw.len() > 128 * 1024 || bytes > 128 * 1024 * 1024 {
            return Err("company_leads_quota_reached".into());
        }
        let bundle: Bundle = serde_json::from_str(raw).map_err(err)?;
        let run = inputs
            .get(&bundle.run_id)
            .ok_or("company_backup_run_missing")?;
        let leads = validate(
            db,
            run,
            &bundle.instrument_id,
            &bundle.snapshot,
            bundle.review_at_ms,
        )?;
        if !ids.insert(bundle.id.clone())
            || bundle.id.len() != 32
            || !bundle.id.bytes().all(|b| b.is_ascii_hexdigit())
            || bundle.original_cutoff_ms != run.input.information_cutoff_ms
            || bundle.source_id != "sina-company-lists-1"
            || !keys.insert((
                bundle.run_id.clone(),
                bundle.instrument_id.clone(),
                source_hash(&bundle.snapshot)?,
            ))
            || row.get("id").and_then(|v| v.as_str()) != Some(bundle.id.as_str())
            || row.get("run_id").and_then(|v| v.as_str()) != Some(bundle.run_id.as_str())
            || row.get("instrument_id").and_then(|v| v.as_str())
                != Some(bundle.instrument_id.as_str())
            || row.get("review_at_ms").and_then(|v| v.as_i64()) != Some(bundle.review_at_ms)
            || row.get("content_hash").and_then(|v| v.as_str())
                != Some(source_hash(&bundle.snapshot)?.as_str())
            || serde_json::to_value(leads).map_err(err)?
                != serde_json::to_value(&bundle.leads).map_err(err)?
        {
            return Err("company_backup_integrity_error".into());
        }
    }
    Ok(())
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    pub(crate) fn sample_snapshot() -> Snapshot {
        let mut sources = BTreeMap::new();
        for kind in [
            Kind::CompanyNews,
            Kind::CompanyAnnouncement,
            Kind::ResearchReport,
        ] {
            sources.insert(
                kind,
                Source {
                    kind,
                    state: SourceState::Fresh,
                    fetched_at: Some("2026-11-14T01:00:00Z".into()),
                    items: vec![Item {
                        kind,
                        source_name: "新浪财经".into(),
                        title: format!("{kind:?}"),
                        url: Some(format!("https://finance.sina.com.cn/{kind:?}.shtml")),
                        published_at: Some("2026-11-14".into()),
                        summary: "".into(),
                        relevance: None,
                        report_type: None,
                        organization: None,
                        analyst: None,
                    }],
                    error_message: None,
                    overview_url: None,
                },
            );
        }
        Snapshot {
            market: "SH".into(),
            symbol: "600000".into(),
            created_at: "2026-11-14T01:00:00Z".into(),
            sources,
        }
    }
    #[test]
    fn china_local_dates_never_invent_an_intraday_publication_time() {
        let db = Connection::open_in_memory().unwrap();
        let cutoff = timestamp(&db, "2026-11-14T07:00:00Z").unwrap();
        assert_eq!(timing(&db, Some("2026-11-14"), cutoff), Timing::Unknown);
        assert_eq!(
            timing(&db, Some("2026-11-13"), cutoff),
            Timing::BeforeOrAtCutoff
        );
        assert_eq!(timing(&db, Some("2026-11-15"), cutoff), Timing::AfterCutoff);
        assert_eq!(
            timing(&db, Some("2026-11-14 15:01"), cutoff),
            Timing::AfterCutoff
        );
        assert_eq!(timing(&db, Some("2026-02-30"), cutoff), Timing::Unknown);
    }
    #[test]
    fn reusable_lists_remain_leads_and_cannot_change_rule_results() {
        let mut db = Connection::open_in_memory().unwrap();
        repository::initialize(&db).unwrap();
        initialize(&db).unwrap();
        let (input, request) = super::super::engine::tests::fixture();
        let run = repository::save(&mut db, "leads-test", input, request).unwrap();
        let bundle = save(&mut db, &run.id, "CN:SH:600000", sample_snapshot()).unwrap();
        assert_eq!(bundle.leads.len(), 3);
        assert!(bundle
            .leads
            .iter()
            .all(|l| l.timing == Timing::AfterCutoff && !l.independent_origin_verified));
        assert_eq!(
            bundle.id,
            save(&mut db, &run.id, "CN:SH:600000", sample_snapshot())
                .unwrap()
                .id
        );
        assert_eq!(
            repository::get(&db, &run.id).unwrap().result.candidates[0].evidence_state,
            "notReviewed"
        );
        assert!(save(&mut db, &run.id, "CN:SH:600001", sample_snapshot()).is_err());
        let mut unsafe_snapshot = sample_snapshot();
        unsafe_snapshot
            .sources
            .get_mut(&Kind::CompanyNews)
            .unwrap()
            .items[0]
            .url = Some("https://localhost/private".into());
        assert!(save(&mut db, &run.id, "CN:SH:600000", unsafe_snapshot).is_err());
    }
}
