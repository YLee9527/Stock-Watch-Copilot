use super::types::*;
use crate::storage::StorageDb;
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSourceStatus {
    pub id: String,
    pub name: String,
    pub experimental: bool,
    pub license_verified: bool,
    pub capabilities: Vec<String>,
}

/// Whole-universe capabilities are distinct from the watchboard's per-security quote provider.
pub trait SelectionDataProvider {
    fn status(&self) -> DataSourceStatus;
    fn freeze(&self, db: &StorageDb, generation: &str) -> Result<FrozenUniverse, String>;
}

struct SinaSnapshotProvider;
impl SelectionDataProvider for SinaSnapshotProvider {
    fn status(&self) -> DataSourceStatus {
        DataSourceStatus {
            id: "sina".into(),
            name: "新浪完整市场快照（实验）".into(),
            experimental: true,
            license_verified: false,
            capabilities: vec!["quoteConditionsPreview".into()],
        }
    }
    fn freeze(&self, db: &StorageDb, generation: &str) -> Result<FrozenUniverse, String> {
        let page = db.selection_source_snapshot(generation)?;
        let (provider, captured): (String,i64) = db.connection.query_row(
            "SELECT provider_id,unixepoch()*1000 FROM market_snapshot_generations WHERE generation_id=?", [generation],
            |r| Ok((r.get(0)?,r.get(1)?))).map_err(|e| e.to_string())?;
        if provider != "sina" {
            return Err("snapshot_provider_mismatch".into());
        }
        // The source does not provide verified quote dates, listing/risk facts, or licensing.
        // Never infer authoritative identity metadata from a code prefix or a company name.
        Ok(FrozenUniverse {
            version: 1,
            provider_id: provider,
            node_id: page.node_id,
            quote_generation_id: page.quote_generation_id,
            membership_generation_id: page.membership_generation_id,
            market_date: None,
            information_cutoff_ms: captured,
            captured_at_ms: captured,
            mode: SnapshotMode::Unverified,
            complete: true,
            completed_session: false,
            calendar_verified: false,
            license_verified: false,
            rows: page
                .rows
                .into_iter()
                .map(|quote| Instrument {
                    quote,
                    board: None,
                    listed_trading_days: None,
                    industry: None,
                    industry_version: None,
                    quote_date: None,
                    risks: vec![],
                })
                .collect(),
        })
    }
}

pub fn registry() -> Vec<Box<dyn SelectionDataProvider>> {
    vec![Box::new(SinaSnapshotProvider)]
}

pub fn freeze(db: &StorageDb, provider: &str, generation: &str) -> Result<FrozenUniverse, String> {
    registry()
        .into_iter()
        .find(|p| p.status().id == provider)
        .ok_or_else(|| "selection_provider_not_registered".to_string())?
        .freeze(db, generation)
}
