use super::{engine, providers, types::SelectionRequest};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Defaults {
    pub provider_id: String,
    pub request: SelectionRequest,
}

pub fn load(db: &Connection) -> Result<Option<Defaults>, String> {
    db.query_row(
        "SELECT provider_id,request FROM selection_configs WHERE id='default'",
        [],
        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
    )
    .optional()
    .map_err(err)?
    .map(|(provider_id, raw)| {
        let mut request: SelectionRequest = serde_json::from_str(&raw).map_err(err)?;
        request.confirmed = false;
        Ok(Defaults {
            provider_id,
            request,
        })
    })
    .transpose()
}

pub fn save(db: &Connection, mut defaults: Defaults) -> Result<(), String> {
    defaults.request.confirmed = true;
    engine::validate_request(&defaults.request)?;
    if !providers::registry()
        .iter()
        .any(|p| p.status().id == defaults.provider_id)
    {
        return Err("selection_provider_not_registered".into());
    }
    defaults.request.confirmed = false;
    db.execute("INSERT INTO selection_configs(id,provider_id,request) VALUES('default',?1,?2) ON CONFLICT(id) DO UPDATE SET provider_id=excluded.provider_id,request=excluded.request",
        params![defaults.provider_id,serde_json::to_string(&defaults.request).map_err(err)?]).map_err(err)?;
    Ok(())
}

pub fn validate_backup(rows: &[serde_json::Map<String, serde_json::Value>]) -> Result<(), String> {
    if rows.len() > 1 {
        return Err("duplicate_selection_defaults".into());
    }
    for row in rows {
        if row.get("id").and_then(|v| v.as_str()) != Some("default") {
            return Err("invalid_selection_defaults_id".into());
        }
        let mut request: SelectionRequest = serde_json::from_str(
            row.get("request")
                .and_then(|v| v.as_str())
                .ok_or("missing_selection_defaults")?,
        )
        .map_err(err)?;
        if request.confirmed {
            return Err("saved_draft_cannot_be_confirmed".into());
        }
        request.confirmed = true;
        engine::validate_request(&request)?;
        let provider = row
            .get("provider_id")
            .and_then(|v| v.as_str())
            .ok_or("missing_selection_provider")?;
        if !providers::registry()
            .iter()
            .any(|p| p.status().id == provider)
        {
            return Err("selection_provider_not_registered".into());
        }
    }
    Ok(())
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restoring_defaults_never_restores_confirmation() {
        let db = Connection::open_in_memory().unwrap();
        super::super::repository::initialize(&db).unwrap();
        let (_, request) = super::super::engine::tests::fixture();
        save(
            &db,
            Defaults {
                provider_id: "sina".into(),
                request,
            },
        )
        .unwrap();
        let defaults = load(&db).unwrap().unwrap();
        assert_eq!(defaults.provider_id, "sina");
        assert!(!defaults.request.confirmed);
        assert_eq!(defaults.request.conditions[0].min, Some(5.));
    }
}
