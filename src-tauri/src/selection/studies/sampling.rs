use super::{digest, Protocol};
use crate::selection::repository::SavedRun;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const VERSION: &str = "selection-stratified-1";
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stratum {
    pub key: String,
    pub industry: Option<String>,
    pub industry_version: Option<String>,
    pub risk_state: crate::selection::types::RiskState,
    pub list_band: String,
    pub population: usize,
    pub selected: usize,
    pub within_stratum_expansion: Option<f64>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Member {
    pub instrument_id: String,
    pub stratum: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Sample {
    pub version: String,
    pub seed: String,
    pub population: usize,
    pub selected: Vec<Member>,
    pub strata: Vec<Stratum>,
    pub all_strata_covered: bool,
}

pub fn draw(run: &SavedRun, protocol: &Protocol) -> Result<Sample, String> {
    let mut industries = BTreeMap::<String, Vec<_>>::new();
    let rows: BTreeMap<_, _> = run
        .input
        .rows
        .iter()
        .map(|r| (r.quote.instrument_id.as_str(), r))
        .collect();
    for candidate in &run.result.candidates {
        let row = rows
            .get(candidate.instrument_id.as_str())
            .ok_or("study_input_identity_missing")?;
        let key = serde_json::to_string(&(row.industry.clone(), row.industry_version.clone()))
            .map_err(super::err)?;
        industries.entry(key).or_default().push(candidate);
    }
    let mut groups = BTreeMap::<String, Vec<String>>::new();
    let mut metadata = BTreeMap::new();
    for (industry, candidates) in industries {
        let (industry_id, industry_version): (Option<String>, Option<String>) =
            serde_json::from_str(&industry).map_err(super::err)?;
        for (position, candidate) in candidates.iter().enumerate() {
            // Bands refer to the frozen within-industry list order, not comparable global quality.
            let band = (position * 3 / candidates.len()).min(2);
            let key = serde_json::to_string(&(industry.as_str(), &candidate.risk_state, band))
                .map_err(super::err)?;
            metadata.insert(
                key.clone(),
                (
                    industry_id.clone(),
                    industry_version.clone(),
                    candidate.risk_state.clone(),
                    ["front", "middle", "back"][band].to_string(),
                ),
            );
            groups
                .entry(key)
                .or_default()
                .push(candidate.instrument_id.clone());
        }
    }
    let mut order = groups
        .keys()
        .map(|key| {
            Ok((
                digest(&(VERSION, &protocol.seed, "stratum", key))?,
                key.clone(),
            ))
        })
        .collect::<Result<Vec<_>, String>>()?;
    order.sort();
    for (key, values) in &mut groups {
        let mut shuffled = values
            .iter()
            .map(|id| {
                Ok((
                    digest(&(VERSION, &protocol.seed, "member", key, id))?,
                    id.clone(),
                ))
            })
            .collect::<Result<Vec<_>, String>>()?;
        shuffled.sort();
        *values = shuffled.into_iter().map(|(_, id)| id).collect();
    }
    let mut selected = Vec::new();
    let mut counts = BTreeMap::<String, usize>::new();
    while selected.len() < protocol.sample_limit {
        let mut progress = false;
        for (_, key) in &order {
            if selected.len() >= protocol.sample_limit {
                break;
            }
            let used = *counts.get(key).unwrap_or(&0);
            if let Some(id) = groups[key].get(used) {
                selected.push(Member {
                    instrument_id: id.clone(),
                    stratum: key.clone(),
                });
                counts.insert(key.clone(), used + 1);
                progress = true;
            }
        }
        if !progress {
            break;
        }
    }
    let strata: Vec<_> = groups
        .into_iter()
        .map(|(key, values)| {
            let selected = *counts.get(&key).unwrap_or(&0);
            let (industry, industry_version, risk_state, list_band) =
                metadata.remove(&key).unwrap();
            Stratum {
                key,
                industry,
                industry_version,
                risk_state,
                list_band,
                population: values.len(),
                selected,
                within_stratum_expansion: (selected > 0)
                    .then(|| values.len() as f64 / selected as f64),
            }
        })
        .collect();
    Ok(Sample {
        version: VERSION.into(),
        seed: protocol.seed.clone(),
        population: run.result.candidates.len(),
        selected,
        all_strata_covered: !strata.is_empty() && strata.iter().all(|s| s.selected > 0),
        strata,
    })
}
