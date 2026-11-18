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
    let multi_provider: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version='015_chatgpt_model_profiles')",
        [], |row| row.get(0),
    ).map_err(err)?;
    if !multi_provider {
        tx.execute_batch("ALTER TABLE model_profiles RENAME TO deepseek_model_profiles;
            DROP INDEX one_active_model_profile;
            CREATE TABLE model_profiles(
                id TEXT PRIMARY KEY,name TEXT NOT NULL,provider TEXT NOT NULL CHECK(provider IN ('deepseek','chatgpt')),
                model TEXT NOT NULL,key_account TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 0);
            INSERT INTO model_profiles SELECT * FROM deepseek_model_profiles ORDER BY rowid;
            DROP TABLE deepseek_model_profiles;
            CREATE UNIQUE INDEX one_active_model_profile ON model_profiles(active) WHERE active=1;
            INSERT INTO schema_migrations VALUES('015_chatgpt_model_profiles',strftime('%Y-%m-%dT%H:%M:%fZ','now'));").map_err(err)?;
    }
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS model_assignments (
        scope TEXT PRIMARY KEY CHECK(scope IN ('analysis','agent','selection')),
        profile_id TEXT NOT NULL REFERENCES model_profiles(id)
    );
    DELETE FROM model_assignments WHERE scope='schedule';",
    )
    .map_err(err)?;
    tx.commit().map_err(err)
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Scope {
    Analysis,
    Agent,
    Selection,
}

impl Scope {
    const ALL: [Self; 3] = [Self::Analysis, Self::Agent, Self::Selection];

    fn id(self) -> &'static str {
        match self {
            Self::Analysis => "analysis",
            Self::Agent => "agent",
            Self::Selection => "selection",
        }
    }
}

#[tauri::command]
pub fn list_effective_models(
    storage: State<'_, AppStorage>,
) -> Result<std::collections::BTreeMap<&'static str, Option<ModelIdentity>>, String> {
    storage.with_db(|db| {
        Scope::ALL
            .into_iter()
            .map(|scope| {
                let model = resolve(&db.connection, scope)?.map(|route| ModelIdentity {
                    provider: if route.base == crate::chatgpt::BASE {
                        "chatgpt"
                    } else {
                        "deepseek"
                    },
                    model: route.model,
                });
                Ok((scope.id(), model))
            })
            .collect()
    })
}

#[derive(Serialize)]
pub struct ModelIdentity {
    provider: &'static str,
    model: String,
}

#[tauri::command]
pub fn check_model_availability(
    storage: State<'_, AppStorage>,
) -> Result<std::collections::BTreeMap<&'static str, Option<&'static str>>, String> {
    storage.with_db(|db| module_availability(&db.connection, configured))
}

fn module_availability(
    db: &Connection,
    configured: impl Fn(&str) -> bool,
) -> Result<std::collections::BTreeMap<&'static str, Option<&'static str>>, String> {
    let routes = Scope::ALL
        .into_iter()
        .map(|scope| Ok((scope, resolve(db, scope)?)))
        .collect::<Result<Vec<_>, String>>()?;
    Ok(routes
        .into_iter()
        .map(|(scope, route)| {
            let error = match route {
                None => Some("noModel"),
                Some(route) if !configured(&route.account) => {
                    Some(if route.base == crate::chatgpt::BASE {
                        "chatgptDisconnected"
                    } else {
                        "missingKey"
                    })
                }
                Some(_) => None,
            };
            (scope.id(), error)
        })
        .collect())
}

pub(crate) struct Route {
    pub base: String,
    pub model: String,
    pub account: String,
}

pub(crate) fn resolve(db: &Connection, scope: Scope) -> Result<Option<Route>, String> {
    db.query_row(
        "SELECT p.provider,p.model,p.key_account FROM model_profiles p
        WHERE p.id=COALESCE(
            (SELECT profile_id FROM model_assignments WHERE scope=?1),
            (SELECT id FROM model_profiles WHERE active=1))",
        [scope.id()],
        |row| {
            let provider: String = row.get(0)?;
            Ok(Route {
                base: if provider == "chatgpt" {
                    crate::chatgpt::BASE
                } else {
                    BASE
                }
                .into(),
                model: row.get(1)?,
                account: row.get(2)?,
            })
        },
    )
    .optional()
    .map_err(err)
}

pub(crate) fn require_route(db: &Connection, scope: Scope) -> Result<Route, String> {
    resolve(db, scope)?.ok_or_else(|| "Select a model in Settings → Models".into())
}

fn active_route(db: &Connection) -> Result<Option<(String, String)>, String> {
    db.query_row(
        "SELECT provider,model FROM model_profiles WHERE active=1",
        [],
        |row| {
            let provider: String = row.get(0)?;
            let base = if provider == "chatgpt" {
                crate::chatgpt::BASE
            } else {
                BASE
            };
            Ok((base.to_owned(), row.get(1)?))
        },
    )
    .optional()
    .map_err(err)
}

#[cfg(test)]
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
    if let Some(route) = resolve(db, Scope::Analysis)? {
        settings.openai_compatible_base_url = route.base;
        settings.openai_compatible_model = route.model;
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
pub(crate) fn configured(account: &str) -> bool {
    if account == crate::chatgpt::ACCOUNT {
        crate::chatgpt::connected()
    } else {
        read_key(account).is_ok()
    }
}

pub(crate) async fn credential(
    base: &str,
    account: Result<String, String>,
) -> Result<String, String> {
    let account = account?;
    match (base.trim_end_matches('/'), account.as_str()) {
        (crate::chatgpt::BASE, crate::chatgpt::ACCOUNT) => crate::chatgpt::access_token().await,
        ("https://api.deepseek.com" | "https://api.deepseek.com/v1", account)
            if account != crate::chatgpt::ACCOUNT =>
        {
            read_key(account)
        }
        _ => Err("Model provider and credential do not match; check Settings → Models".into()),
    }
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
    if !matches!(request.provider.as_str(), "deepseek" | "chatgpt") {
        return Err("Unsupported model provider".into());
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
    let (base, model) = active_route(db)?.unwrap_or_default();
    db.execute("UPDATE app_settings SET openai_compatible_base_url=?1,openai_compatible_model=?2 WHERE id='default'", params![base,model]).map_err(err)?;
    Ok(())
}
fn notify(app: &tauri::AppHandle, storage: &AppStorage) -> Result<(), String> {
    let settings = storage.with_db(|db| db.load_app_settings())?;
    app.emit("app-settings-updated", settings).map_err(err)?;
    app.emit("ai-provider-credentials-changed", ()).map_err(err)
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
                "UPDATE model_profiles SET name=?2,model=?3,key_account=?4 WHERE id=?1 AND provider=?5",
                params![id, request.name.trim(), request.model.trim(), account, request.provider],
            )
            .map_err(err)?
            != 1
        {
            return Err("Model configuration no longer exists".into());
        }
    } else {
        tx.execute("INSERT INTO model_profiles VALUES(?1,?2,?3,?4,?5,?3='deepseek' AND NOT EXISTS(SELECT 1 FROM model_profiles WHERE active=1))",params![token,request.name.trim(),request.provider,request.model.trim(),account]).map_err(err)?;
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
    let assigned: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM model_assignments WHERE profile_id=?)",
            [id],
            |row| row.get(0),
        )
        .map_err(err)?;
    if assigned {
        return Err("Change the module model assignments before deleting this profile".into());
    }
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

#[tauri::command]
pub fn list_model_assignments(
    storage: State<'_, AppStorage>,
) -> Result<std::collections::BTreeMap<String, String>, String> {
    storage.with_db(|db| {
        let mut stmt = db
            .connection
            .prepare("SELECT scope,profile_id FROM model_assignments")
            .map_err(err)?;
        let rows = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    })
}

#[tauri::command]
pub fn set_model_assignment(
    app: tauri::AppHandle,
    storage: State<'_, AppStorage>,
    scope: Scope,
    profile_id: Option<String>,
    confirm_chatgpt: bool,
) -> Result<(), String> {
    storage.with_db(|db| {
        let tx = db.connection.transaction().map_err(err)?;
        if let Some(id) = profile_id.as_deref() {
            let exists: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM model_profiles WHERE id=?)", [id], |row| row.get(0)).map_err(err)?;
            if !exists { return Err("Model configuration no longer exists".into()); }
            tx.execute("INSERT INTO model_assignments(scope,profile_id) VALUES(?1,?2) ON CONFLICT(scope) DO UPDATE SET profile_id=excluded.profile_id", [scope.id(), id]).map_err(err)?;
        } else {
            tx.execute("DELETE FROM model_assignments WHERE scope=?", [scope.id()]).map_err(err)?;
        }
        if resolve(&tx, scope)?.is_some_and(|route| route.base == crate::chatgpt::BASE)
            && (!confirm_chatgpt || !crate::chatgpt::connected()) {
            return Err("Connect ChatGPT and confirm that the module may send authorized data to OpenAI".into());
        }
        tx.commit().map_err(err)
    })?;
    notify(&app, &storage)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_the_effective_model_for_each_module() {
        let db = database();
        assert!(module_availability(&db, |_| false)
            .unwrap()
            .values()
            .all(|value| *value == Some("noModel")));
        save_metadata(&db, &draft(None, "global"), "valid-key", "global").unwrap();
        save_metadata(&db, &draft(None, "override"), "missing-key", "override").unwrap();
        db.execute(
            "INSERT INTO model_assignments VALUES('agent','override')",
            [],
        )
        .unwrap();
        let status = module_availability(&db, |key| key == "valid-key").unwrap();
        assert_eq!(status["analysis"], None);
        assert_eq!(status["agent"], Some("missingKey"));
        assert_eq!(status["selection"], None);
    }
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
    fn module_routes_inherit_without_falling_back_from_an_explicit_profile() {
        let db = database();
        for id in ["global", "agent", "selection", "analysis"] {
            save_metadata(&db, &draft(None, id), &format!("{id}-key"), id).unwrap();
        }
        let route = |scope| require_route(&db, scope).unwrap();
        assert_eq!(route(Scope::Agent).model, "global");
        db.execute_batch("INSERT INTO model_assignments VALUES('agent','agent'),('analysis','analysis'),('selection','selection')").unwrap();
        assert_eq!(route(Scope::Agent).model, "agent");
        assert_eq!(route(Scope::Agent).account, "agent-key");
        assert_eq!(route(Scope::Selection).model, "selection");
        assert_eq!(route(Scope::Analysis).model, "analysis");
        assert!(remove(&db, "agent").is_err());
        remove(&db, "global").unwrap();
        assert_eq!(route(Scope::Analysis).model, "analysis");
    }
    #[test]
    fn upgrade_removes_only_the_legacy_schedule_override() {
        let db = database();
        save_metadata(&db, &draft(None, "agent"), "agent-key", "agent").unwrap();
        save_metadata(&db, &draft(None, "timer"), "timer-key", "timer").unwrap();
        db.execute_batch("DROP TABLE model_assignments;
            CREATE TABLE model_assignments(scope TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES model_profiles(id));
            INSERT INTO model_assignments VALUES('agent','agent'),('schedule','timer');").unwrap();
        initialize(&db).unwrap();
        assert_eq!(require_route(&db, Scope::Agent).unwrap().model, "agent");
        assert!(remove(&db, "timer").is_ok());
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
    fn chatgpt_model_changes_the_global_route_only_when_activated() {
        let db = database();
        save_metadata(
            &db,
            &draft(None, "deepseek-test"),
            "deepseek-key",
            "deepseek",
        )
        .unwrap();
        let mut request = draft(None, "chatgpt-test");
        request.provider = "chatgpt".into();
        save_metadata(&db, &request, crate::chatgpt::ACCOUNT, "chatgpt").unwrap();
        assert_eq!(
            active_route(&db).unwrap().unwrap(),
            (BASE.into(), "deepseek-test".into())
        );
        activate(&db, "chatgpt").unwrap();
        assert_eq!(
            active_account(&db).unwrap().as_deref(),
            Some(crate::chatgpt::ACCOUNT)
        );
        assert_eq!(
            active_route(&db).unwrap().unwrap(),
            (crate::chatgpt::BASE.into(), "chatgpt-test".into())
        );
        initialize(&db).unwrap();
        activate(&db, "deepseek").unwrap();
        assert_eq!(
            active_account(&db).unwrap().as_deref(),
            Some("deepseek-key")
        );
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
                key_configured: configured(&account),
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
    if request.provider == "chatgpt" {
        if !crate::chatgpt::connected() {
            return Err("Connect ChatGPT in Settings → Models before saving a model".into());
        }
        let token = uuid::Uuid::new_v4().to_string();
        storage.with_db(|db| {
            save_metadata(&db.connection, &request, crate::chatgpt::ACCOUNT, &token)
        })?;
        return notify(&app, &storage);
    }
    let old_account: Option<String> = if let Some(id) = &request.id {
        Some(storage.with_db(|db| {
            db.connection
                .query_row(
                    "SELECT key_account FROM model_profiles WHERE id=? AND provider='deepseek'",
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
    confirm_chatgpt: Option<bool>,
) -> Result<(), String> {
    storage.with_db(|db| {
        let provider: String = db
            .connection
            .query_row(
                "SELECT provider FROM model_profiles WHERE id=?",
                [&id],
                |row| row.get(0),
            )
            .map_err(err)?;
        if provider == "chatgpt" && confirm_chatgpt != Some(true) {
            return Err(
                "Confirm that new AI requests will send authorized research data to OpenAI".into(),
            );
        }
        if provider == "chatgpt" && !crate::chatgpt::connected() {
            return Err("Connect ChatGPT in Settings → Models before activating it".into());
        }
        activate(&db.connection, &id)
    })?;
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
    if account == crate::chatgpt::ACCOUNT {
        return Ok(());
    }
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
