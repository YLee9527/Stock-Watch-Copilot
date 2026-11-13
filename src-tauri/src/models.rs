use crate::storage::AppStorage;
use keyring::{Entry, Error as KeyringError};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};

const BASE: &str = "https://api.deepseek.com";
const LEGACY_ACCOUNT: &str = "openai-compatible-api-key";
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub(crate) fn initialize(db: &Connection) -> Result<(), String> {
    let tx = db.unchecked_transaction().map_err(err)?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS model_profiles(
        id TEXT PRIMARY KEY,name TEXT NOT NULL,provider TEXT NOT NULL CHECK(provider='deepseek'),
        model TEXT NOT NULL,key_account TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 0);
        CREATE UNIQUE INDEX IF NOT EXISTS one_active_model_profile ON model_profiles(active) WHERE active=1;") .map_err(err)?;
    let migrated: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version='014_model_profiles')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    if !migrated {
        let has_settings: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_settings')", [], |r|r.get(0)).map_err(err)?;
        if has_settings {
            tx.execute("INSERT INTO model_profiles SELECT 'legacy-deepseek','DeepSeek','deepseek',openai_compatible_model,?1,1 FROM app_settings WHERE id='default' AND rtrim(openai_compatible_base_url,'/') IN (?2,'https://api.deepseek.com/v1') AND trim(openai_compatible_model)!=''", params![LEGACY_ACCOUNT,BASE]).map_err(err)?;
        }
        tx.execute("INSERT INTO schema_migrations VALUES('014_model_profiles',strftime('%Y-%m-%dT%H:%M:%fZ','now'))", []).map_err(err)?;
    }
    tx.commit().map_err(err)
}

pub(crate) fn active_account(db: &Connection) -> Result<Option<String>, String> {
    db.query_row(
        "SELECT key_account FROM model_profiles WHERE active=1",
        [],
        |r| r.get(0),
    )
    .optional()
    .map_err(err)
}
pub(crate) fn apply_active(
    db: &Connection,
    settings: &mut crate::storage::AppSettingsPayload,
) -> Result<(), String> {
    if let Some(model) = db
        .query_row("SELECT model FROM model_profiles WHERE active=1", [], |r| {
            r.get::<_, String>(0)
        })
        .optional()
        .map_err(err)?
    {
        settings.openai_compatible_base_url = BASE.into();
        settings.openai_compatible_model = model;
    }
    Ok(())
}
fn entry(account: &str) -> Result<Entry, String> {
    Entry::new("Stock Watch Copilot Pro", account).map_err(err)
}
pub(crate) fn read_key(account: &str) -> Result<String, String> {
    entry(account)?
        .get_password()
        .and_then(|key| {
            if key.trim().is_empty() {
                Err(KeyringError::NoEntry)
            } else {
                Ok(key)
            }
        })
        .map_err(|_| "API Key unavailable; configure it in Settings → Models".into())
}
pub(crate) fn active_key(storage: &AppStorage) -> Result<String, String> {
    let account = storage
        .with_db(|db| active_account(&db.connection))?
        .ok_or("Select a model in Settings → Models")?;
    read_key(&account)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelProfile {
    id: String,
    name: String,
    provider: String,
    model: String,
    active: bool,
    key_configured: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveModelProfile {
    id: Option<String>,
    name: String,
    provider: String,
    model: String,
    api_key: Option<String>,
}
fn validate(request: &SaveModelProfile) -> Result<(), String> {
    if request.provider != "deepseek" {
        return Err("Only DeepSeek is supported".into());
    }
    if request.name.trim().is_empty() || request.name.chars().count() > 80 {
        return Err("Name must contain 1–80 characters".into());
    }
    if request.model.trim().is_empty()
        || request.model.len() > 120
        || request.model.chars().any(char::is_whitespace)
    {
        return Err("Enter a valid model ID".into());
    }
    Ok(())
}
fn sync_active(db: &Connection) -> Result<(), String> {
    db.execute_batch("INSERT OR IGNORE INTO app_settings(id,active_provider_id,fallback_provider_ids,
        refresh_interval_ms,auto_refresh_enabled,request_timeout_ms,near_price_threshold,updated_at)
        VALUES('default','sina','[\"tencent\"]',3000,0,5000,0.01,strftime('%Y-%m-%dT%H:%M:%fZ','now'));").map_err(err)?;
    let model: Option<String> = db
        .query_row("SELECT model FROM model_profiles WHERE active=1", [], |r| {
            r.get(0)
        })
        .optional()
        .map_err(err)?;
    db.execute("UPDATE app_settings SET openai_compatible_base_url=?1,openai_compatible_model=?2 WHERE id='default'", params![if model.is_some(){BASE}else{""},model.unwrap_or_default()]).map_err(err)?;
    Ok(())
}
fn notify(app: &tauri::AppHandle, storage: &AppStorage) -> Result<(), String> {
    let settings = storage.with_db(|db| db.load_app_settings())?;
    app.emit("app-settings-updated", settings).map_err(err)
}

fn save_metadata(
    db: &Connection,
    request: &SaveModelProfile,
    account: &str,
    token: &str,
) -> Result<(), String> {
    validate(request)?;
    let tx = db.unchecked_transaction().map_err(err)?;
    if let Some(id) = &request.id {
        if tx
            .execute(
                "UPDATE model_profiles SET name=?2,model=?3,key_account=?4 WHERE id=?1",
                params![id, request.name.trim(), request.model.trim(), account],
            )
            .map_err(err)?
            != 1
        {
            return Err("Model configuration no longer exists".into());
        }
    } else {
        tx.execute("INSERT INTO model_profiles VALUES(?1,?2,'deepseek',?3,?4,NOT EXISTS(SELECT 1 FROM model_profiles WHERE active=1))",params![token,request.name.trim(),request.model.trim(),account]).map_err(err)?;
    }
    sync_active(&tx)?;
    tx.commit().map_err(err)
}

fn activate(db: &Connection, id: &str) -> Result<(), String> {
    let tx = db.unchecked_transaction().map_err(err)?;
    tx.execute("UPDATE model_profiles SET active=0", [])
        .map_err(err)?;
    if tx
        .execute("UPDATE model_profiles SET active=1 WHERE id=?", [id])
        .map_err(err)?
        != 1
    {
        return Err("Model configuration no longer exists".into());
    }
    sync_active(&tx)?;
    tx.commit().map_err(err)
}

fn remove(db: &Connection, id: &str) -> Result<String, String> {
    let tx = db.unchecked_transaction().map_err(err)?;
    let account: String = tx
        .query_row(
            "SELECT key_account FROM model_profiles WHERE id=?",
            [id],
            |r| r.get(0),
        )
        .map_err(err)?;
    tx.execute("DELETE FROM model_profiles WHERE id=?", [id])
        .map_err(err)?;
    sync_active(&tx)?;
    tx.commit().map_err(err)?;
    Ok(account)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn database() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE schema_migrations(version TEXT PRIMARY KEY,applied_at TEXT NOT NULL);
            CREATE TABLE app_settings(id TEXT PRIMARY KEY,openai_compatible_base_url TEXT DEFAULT '',openai_compatible_model TEXT DEFAULT '',
              active_provider_id TEXT,fallback_provider_ids TEXT,refresh_interval_ms INTEGER,auto_refresh_enabled INTEGER,
              request_timeout_ms INTEGER,near_price_threshold REAL,updated_at TEXT);
            INSERT INTO app_settings(id,openai_compatible_base_url,openai_compatible_model) VALUES('default','','');").unwrap();
        initialize(&db).unwrap();
        db
    }
    fn draft(id: Option<&str>, model: &str) -> SaveModelProfile {
        SaveModelProfile {
            id: id.map(str::to_string),
            name: "My DeepSeek".into(),
            provider: "deepseek".into(),
            model: model.into(),
            api_key: None,
        }
    }
    #[test]
    fn multiple_profiles_edit_and_switch_without_mixing_key_accounts() {
        let db = database();
        save_metadata(&db, &draft(None, "model-a"), "account-a", "a").unwrap();
        save_metadata(&db, &draft(None, "model-b"), "account-b", "b").unwrap();
        assert_eq!(active_account(&db).unwrap().as_deref(), Some("account-a"));
        save_metadata(
            &db,
            &draft(Some("b"), "model-b-edited"),
            "account-b",
            "unused",
        )
        .unwrap();
        activate(&db, "b").unwrap();
        assert_eq!(active_account(&db).unwrap().as_deref(), Some("account-b"));
        let model: String = db
            .query_row(
                "SELECT openai_compatible_model FROM app_settings",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(model, "model-b-edited");
        assert!(activate(&db, "missing").is_err());
        assert_eq!(active_account(&db).unwrap().as_deref(), Some("account-b"));
        assert_eq!(remove(&db, "a").unwrap(), "account-a");
        assert_eq!(active_account(&db).unwrap().as_deref(), Some("account-b"));
        remove(&db, "b").unwrap();
        assert!(active_account(&db).unwrap().is_none());
        let model: String = db
            .query_row(
                "SELECT openai_compatible_model FROM app_settings",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(model.is_empty());
    }
    #[test]
    fn removing_current_profile_does_not_auto_switch_or_reimport() {
        let db = database();
        save_metadata(&db, &draft(None, "a"), "account-a", "a").unwrap();
        save_metadata(&db, &draft(None, "b"), "account-b", "b").unwrap();
        remove(&db, "a").unwrap();
        initialize(&db).unwrap();
        assert!(active_account(&db).unwrap().is_none());
        assert_eq!(
            db.query_row("SELECT count(*) FROM model_profiles", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
    #[test]
    fn first_profile_initializes_settings_on_a_fresh_install() {
        let db = database();
        db.execute("DELETE FROM app_settings", []).unwrap();
        save_metadata(&db, &draft(None, "first-model"), "account", "first").unwrap();
        let settings: (String, String) = db.query_row(
            "SELECT openai_compatible_base_url,openai_compatible_model FROM app_settings WHERE id='default'",
            [], |r|Ok((r.get(0)?,r.get(1)?)),
        ).unwrap();
        assert_eq!(settings, (BASE.into(), "first-model".into()));
    }
    #[test]
    fn failed_profile_edit_rolls_back_configuration_and_key_reference() {
        let db = database();
        save_metadata(&db, &draft(None, "a"), "old-account", "a").unwrap();
        db.execute_batch("CREATE TRIGGER reject_model_sync BEFORE UPDATE ON app_settings BEGIN SELECT RAISE(ABORT,'failure'); END;").unwrap();
        assert!(save_metadata(&db, &draft(Some("a"), "changed"), "new-account", "unused").is_err());
        assert_eq!(active_account(&db).unwrap().as_deref(), Some("old-account"));
        assert_eq!(
            db.query_row("SELECT model FROM model_profiles", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "a"
        );
    }
    #[test]
    fn adopts_existing_deepseek_configuration_once_without_reading_secrets() {
        let db = database();
        db.execute_batch("DELETE FROM schema_migrations WHERE version='014_model_profiles';
            UPDATE app_settings SET openai_compatible_base_url='https://api.deepseek.com/v1/',openai_compatible_model='existing-model';").unwrap();
        initialize(&db).unwrap();
        initialize(&db).unwrap();
        assert_eq!(
            active_account(&db).unwrap().as_deref(),
            Some(LEGACY_ACCOUNT)
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM model_profiles", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
        remove(&db, "legacy-deepseek").unwrap();
        initialize(&db).unwrap();
        assert!(active_account(&db).unwrap().is_none());
    }
    #[test]
    fn rejects_unsupported_provider_and_invalid_model_before_mutation() {
        let db = database();
        let mut request = draft(None, "model");
        request.provider = "other".into();
        assert!(save_metadata(&db, &request, "account", "a").is_err());
        for model in ["", "with space", "new\nline"] {
            assert!(save_metadata(&db, &draft(None, model), "account", "a").is_err());
        }
        assert!(active_account(&db).unwrap().is_none());
    }
}

#[tauri::command]
pub fn list_model_profiles(storage: State<'_, AppStorage>) -> Result<Vec<ModelProfile>, String> {
    let rows = storage.with_db(|db| {
        db.connection.prepare("SELECT id,name,provider,model,active,key_account FROM model_profiles ORDER BY rowid").map_err(err)?
            .query_map([], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get::<_,String>(5)?))).map_err(err)?
            .collect::<Result<Vec<(String,String,String,String,bool,String)>,_>>().map_err(err)
    })?;
    Ok(rows
        .into_iter()
        .map(
            |(id, name, provider, model, active, account)| ModelProfile {
                id,
                name,
                provider,
                model,
                active,
                key_configured: read_key(&account).is_ok_and(|key| !key.trim().is_empty()),
            },
        )
        .collect())
}

#[tauri::command]
pub fn save_model_profile(
    app: tauri::AppHandle,
    storage: State<'_, AppStorage>,
    request: SaveModelProfile,
) -> Result<(), String> {
    validate(&request)?;
    let old_account: Option<String> = if let Some(id) = &request.id {
        Some(storage.with_db(|db| {
            db.connection
                .query_row(
                    "SELECT key_account FROM model_profiles WHERE id=?",
                    [id],
                    |r| r.get(0),
                )
                .map_err(err)
        })?)
    } else {
        None
    };
    let key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if old_account.is_none() && key.is_none() {
        return Err("API Key is required".into());
    }
    let token: String = storage.with_db(|db| {
        db.connection
            .query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
            .map_err(err)
    })?;
    // Stage a separate keychain entry so a failed database write leaves the old key intact.
    let account = if let Some(key) = key {
        let account = format!("model-{token}");
        entry(&account)?.set_password(key).map_err(err)?;
        account
    } else {
        old_account.clone().unwrap()
    };
    let result = storage.with_db(|db| save_metadata(&db.connection, &request, &account, &token));
    if result.is_err() && key.is_some() {
        let _ = entry(&account).and_then(|e| e.delete_credential().map_err(err));
    }
    result?;
    if let Some(old) = old_account.filter(|old| old != &account) {
        let _ = entry(&old).and_then(|e| e.delete_credential().map_err(err));
    }
    notify(&app, &storage)
}

#[tauri::command]
pub fn activate_model_profile(
    app: tauri::AppHandle,
    storage: State<'_, AppStorage>,
    id: String,
) -> Result<(), String> {
    storage.with_db(|db| activate(&db.connection, &id))?;
    notify(&app, &storage)
}

#[tauri::command]
pub fn delete_model_profile(
    app: tauri::AppHandle,
    storage: State<'_, AppStorage>,
    id: String,
) -> Result<(), String> {
    let account = storage.with_db(|db| remove(&db.connection, &id))?;
    notify(&app, &storage)?;
    match entry(&account)?.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => {}
        Err(e) => {
            return Err(format!(
                "Configuration removed; keychain cleanup failed: {e}"
            ))
        }
    }
    Ok(())
}
