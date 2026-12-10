mod auth;
mod contract;
mod http;
pub(crate) mod kit;
mod producer;
mod projection;
mod sync;
#[cfg(test)]
mod tests;

use std::collections::VecDeque;
use std::fs::{File, OpenOptions};
use std::net::{SocketAddr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, Mutex, RwLock,
};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tokio::sync::watch;

use auth::{Config, IssuedToken, Preferences, TokenAction, TokenInfo};
use producer::{Frame, Heartbeat, Producer};
use projection::{data_version, Persisted};
use sync::Store;

const CONFIG_FILE: &str = "external-data-service.json";
const POLL: Duration = Duration::from_millis(250);
const LOG_COUNT: usize = 128;
const STATE_EVENT: &str = "external-data-service-changed";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    at: String,
    code: &'static str,
}

type Diagnostics = Arc<Mutex<VecDeque<Diagnostic>>>;

fn note(log: &Diagnostics, code: &'static str) {
    let mut log = log.lock().unwrap();
    if log.back().is_some_and(|last| last.code == code) {
        return;
    }
    if log.len() == LOG_COUNT {
        log.pop_front();
    }
    log.push_back(Diagnostic {
        at: projection::now(),
        code,
    });
}

struct Running {
    address: SocketAddr,
    stop: watch::Sender<bool>,
    store: Arc<Store>,
    producer: Arc<Mutex<Producer>>,
    restore: Arc<AtomicU64>,
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.stop.send(true);
    }
}

struct Supervisor {
    config_path: PathBuf,
    db_path: PathBuf,
    preferences: Arc<RwLock<Preferences>>,
    current: Option<Running>,
    diagnostics: Diagnostics,
    owner: Option<File>,
    startup_error: Option<&'static str>,
}

pub struct ExternalData(Mutex<Supervisor>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    config: Config,
    listening: bool,
    ready: bool,
    projection_current: bool,
    url: Option<String>,
    producer_online: bool,
    tokens: Vec<TokenInfo>,
    diagnostics: Vec<Diagnostic>,
    error: Option<&'static str>,
}

impl Supervisor {
    fn new(db: &Path) -> Self {
        let data_dir = db.parent().unwrap_or_else(|| Path::new("."));
        let config_path = data_dir.join(CONFIG_FILE);
        let diagnostics = Diagnostics::default();
        let owner = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(data_dir.join("external-data-service.lock"))
            .ok()
            .filter(|file| file.try_lock().is_ok());
        let mut startup_error = owner.is_none().then_some("service_instance_unavailable");
        let preferences = match Preferences::load(&config_path) {
            Ok(value) => value,
            Err(error) => {
                startup_error.get_or_insert(error);
                Preferences::default()
            }
        };
        let mut result = Self {
            config_path,
            db_path: db.to_owned(),
            preferences: Arc::new(RwLock::new(preferences)),
            current: None,
            diagnostics,
            owner,
            startup_error,
        };
        if result.startup_error.is_none() {
            let config = result.preferences.read().unwrap().config.clone();
            if config.enabled {
                result.startup_error = result.start(config, false).err();
            }
        }
        if let Some(error) = result.startup_error {
            note(&result.diagnostics, error);
        }
        result
    }

    fn start(&mut self, config: Config, persist: bool) -> Result<(), &'static str> {
        if self.owner.is_none() {
            return Err("service_instance_unavailable");
        }
        let address = config.socket()?;
        let existing = self
            .current
            .as_ref()
            .is_some_and(|running| running.address == address);
        let new = if config.enabled && !existing {
            let listener = TcpListener::bind(address).map_err(|_| "bind_failed")?;
            listener.set_nonblocking(true).map_err(|_| "bind_failed")?;
            let store = Arc::new(Store::new().map_err(|_| "random_unavailable")?);
            Some((listener, store))
        } else {
            None
        };

        if persist {
            let mut prefs = self.preferences.read().unwrap().clone();
            prefs.config = config.clone();
            prefs.save(&self.config_path)?;
            *self.preferences.write().unwrap() = prefs;
        }
        if let Some((listener, store)) = new {
            let (stop, stop_receiver) = watch::channel(false);
            let producer = Arc::new(Mutex::new(Producer::default()));
            let restore = Arc::new(AtomicU64::new(0));
            let http = Arc::new(http::Http::new(
                store.clone(),
                self.preferences.clone(),
                self.db_path.clone(),
            ));
            tauri::async_runtime::spawn(http::serve(listener, http, stop_receiver.clone()));
            let source = Source {
                db_path: self.db_path.clone(),
                store: store.clone(),
                diagnostics: self.diagnostics.clone(),
                stop: stop_receiver,
                producer: producer.clone(),
                restore: restore.clone(),
            };
            tauri::async_runtime::spawn_blocking(move || source.run());
            self.current = Some(Running {
                address,
                stop,
                store,
                producer,
                restore,
            });
            note(&self.diagnostics, "started");
        } else if !config.enabled && self.current.take().is_some() {
            note(&self.diagnostics, "stopped");
        }
        self.startup_error = None;
        Ok(())
    }

    fn status(&self) -> Status {
        let prefs = self.preferences.read().unwrap();
        let health = self.current.as_ref().map(|running| running.store.health());
        Status {
            config: prefs.config.clone(),
            listening: self.current.is_some(),
            ready: health.as_ref().is_some_and(|health| health.ready),
            projection_current: health
                .as_ref()
                .is_some_and(|health| health.projection_current),
            url: self
                .current
                .as_ref()
                .map(|running| format!("http://{}", running.address)),
            producer_online: self
                .current
                .as_ref()
                .is_some_and(|running| running.producer.lock().unwrap().online()),
            tokens: prefs.tokens.iter().map(TokenInfo::from).collect(),
            diagnostics: self
                .diagnostics
                .lock()
                .unwrap()
                .iter()
                .rev()
                .cloned()
                .collect(),
            error: self.startup_error,
        }
    }

    fn edit(&mut self, action: TokenAction) -> Result<Option<IssuedToken>, &'static str> {
        if self.owner.is_none() {
            return Err("service_instance_unavailable");
        }
        let mut prefs = self.preferences.read().unwrap().clone();
        let secret = prefs.edit(action)?;
        prefs.save(&self.config_path)?;
        *self.preferences.write().unwrap() = prefs;
        if let Some(running) = &self.current {
            running.store.invalidate_access();
        }
        Ok(secret)
    }
}

struct Source {
    db_path: PathBuf,
    store: Arc<Store>,
    producer: Arc<Mutex<Producer>>,
    diagnostics: Diagnostics,
    stop: watch::Receiver<bool>,
    restore: Arc<AtomicU64>,
}

impl Source {
    fn run(self) {
        while !*self.stop.borrow() {
            match projection::open(&self.db_path) {
                Ok(db) => {
                    self.observe(&db);
                    break;
                }
                Err(_) => {
                    note(&self.diagnostics, "projection_open_failed");
                    std::thread::sleep(Duration::from_secs(1));
                }
            }
        }
    }

    fn observe(&self, db: &crate::storage::StorageDb) {
        let mut persisted: Option<Persisted> = None;
        let mut version = None;
        let mut source_version = None;
        let mut next_evaluation = None;
        let mut last_online = false;
        let mut last_restore = self.restore.load(Ordering::Acquire);
        let mut healthy = false;
        while !*self.stop.borrow() {
            let generation = self.store.generation();
            let restore = self.restore.load(Ordering::Acquire);
            if restore != last_restore {
                persisted = None;
                version = None;
                last_restore = restore;
            }
            let mut dirty = false;
            let projection_current = match data_version(db) {
                Ok(current) if version == Some(current) => true,
                Ok(current) => match Persisted::load(db, persisted.as_ref()) {
                    Ok(next) => {
                        dirty = true;
                        version = Some(current);
                        persisted = Some(next);
                        true
                    }
                    Err(_) => {
                        self.mark_degraded("projection_read_failed");
                        healthy = false;
                        false
                    }
                },
                Err(_) => {
                    self.mark_degraded("projection_read_failed");
                    healthy = false;
                    false
                }
            };
            if let Some(model) = &persisted {
                let mut producer = self.producer.lock().unwrap();
                let online = producer.online();
                let age_tick = next_evaluation
                    .is_some_and(|deadline| chrono::Utc::now().timestamp_millis() >= deadline);
                if age_tick {
                    producer.expire_technical();
                }
                if dirty
                    || source_version != Some(producer.version)
                    || age_tick
                    || online != last_online
                {
                    last_online = online;
                    source_version = Some(producer.version);
                    let projection = producer.compose(model);
                    next_evaluation =
                        producer.next_evaluation(&projection, model.settings.stale_after_ms);
                    drop(producer);
                    if self.restore.load(Ordering::Acquire) == last_restore
                        && !*self.stop.borrow()
                        && version.is_some()
                    {
                        match self
                            .store
                            .replace(projection, generation, projection_current)
                        {
                            Err(contract::ErrorCode::ResyncRequired) => {}
                            Err(_) => {
                                self.mark_degraded("projection_capacity");
                                healthy = false;
                            }
                            Ok(()) if !healthy && projection_current => {
                                note(&self.diagnostics, "projection_ready");
                                healthy = true;
                            }
                            Ok(()) => {}
                        }
                    }
                }
            }
            std::thread::sleep(POLL);
        }
    }

    fn mark_degraded(&self, code: &'static str) {
        self.store.degraded();
        note(&self.diagnostics, code);
    }
}

pub fn init(app: &AppHandle, db: &Path) {
    app.manage(ExternalData(Mutex::new(Supervisor::new(db))));
}

pub fn shutdown(app: &AppHandle) {
    if let Some(state) = app.try_state::<ExternalData>() {
        state.0.lock().unwrap().current.take();
    }
}

pub fn data_restored(app: &AppHandle) {
    if let Some(state) = app.try_state::<ExternalData>() {
        if let Some(running) = &state.0.lock().unwrap().current {
            let mut producer = running.producer.lock().unwrap();
            *producer = Producer::default();
            running.restore.fetch_add(1, Ordering::AcqRel);
            running.store.reset();
        }
    }
}

fn main_window(window: &WebviewWindow) -> Result<(), &'static str> {
    (window.label() == "main")
        .then_some(())
        .ok_or("settings_window_required")
}

#[tauri::command]
pub fn external_data_status(
    window: WebviewWindow,
    state: State<'_, ExternalData>,
) -> Result<Status, &'static str> {
    main_window(&window)?;
    Ok(state.0.lock().unwrap().status())
}

#[tauri::command]
pub fn external_data_configure(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, ExternalData>,
    config: Config,
) -> Result<Status, &'static str> {
    main_window(&window)?;
    let mut supervisor = state.0.lock().unwrap();
    if let Err(error) = supervisor.start(config, true) {
        note(&supervisor.diagnostics, error);
        return Err(error);
    }
    let status = supervisor.status();
    let _ = app.emit(STATE_EVENT, status.listening);
    Ok(status)
}

#[tauri::command]
pub fn external_data_edit_token(
    window: WebviewWindow,
    state: State<'_, ExternalData>,
    action: TokenAction,
) -> Result<Option<IssuedToken>, &'static str> {
    main_window(&window)?;
    state.0.lock().unwrap().edit(action)
}

#[tauri::command]
pub async fn external_data_probe(
    window: WebviewWindow,
    state: State<'_, ExternalData>,
) -> Result<bool, &'static str> {
    main_window(&window)?;
    let address = state
        .0
        .lock()
        .unwrap()
        .current
        .as_ref()
        .map(|running| running.address);
    let Some(address) = address else {
        return Ok(false);
    };
    tauri::async_runtime::spawn_blocking(move || {
        std::net::TcpStream::connect_timeout(&address, Duration::from_millis(500)).is_ok()
    })
    .await
    .map_err(|_| "connection_probe_failed")
}

#[tauri::command]
pub fn external_data_heartbeat(
    window: WebviewWindow,
    state: State<'_, ExternalData>,
    heartbeat: Heartbeat,
) -> Result<Option<SocketAddr>, &'static str> {
    main_window(&window)?;
    let supervisor = state.0.lock().unwrap();
    Ok(supervisor.current.as_ref().and_then(|running| {
        running
            .producer
            .lock()
            .unwrap()
            .heartbeat(heartbeat)
            .then_some(running.address)
    }))
}

#[tauri::command]
pub fn external_data_frame(
    window: WebviewWindow,
    state: State<'_, ExternalData>,
    frame: Frame,
) -> Result<(), &'static str> {
    main_window(&window)?;
    let supervisor = state.0.lock().unwrap();
    let Some(running) = &supervisor.current else {
        return Ok(());
    };
    let result = running.producer.lock().unwrap().frame(frame);
    if let Err(code) = result {
        note(&supervisor.diagnostics, code);
    }
    result
}
