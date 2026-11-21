use std::{
    fs::{self, File},
    io::Write,
    net::{Ipv4Addr, TcpListener},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering::Relaxed},
        Mutex as ProcessLock, OnceLock,
    },
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use tokio::sync::Mutex;
use uuid::Uuid;

pub const MODEL: &str = "Qwen3.5-2B Q4_K_M";
const WEIGHTS: Asset = Asset {
    url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/1c466474d208da1a7c4b8cb87ebcdac78f160e34/Qwen3.5-2B-Q4_K_M.gguf",
    bytes: 1_280_835_840,
    sha: "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
};
const ENGINE_VERSION: &str = "b12569";
const MODEL_FILE: &str = "Qwen3.5-2B-Q4_K_M.gguf";
const SERVER: &str = if cfg!(windows) {
    "llama-server.exe"
} else {
    "llama-server"
};
static OPERATION: Mutex<()> = Mutex::const_new(());
static DOWNLOADING: AtomicU8 = AtomicU8::new(0);
static CANCEL: AtomicBool = AtomicBool::new(false);
static ENGINE_PROCESS: ProcessLock<Option<Child>> = ProcessLock::new(None);
static RECEIVED: AtomicU64 = AtomicU64::new(0);

struct Asset {
    url: &'static str,
    bytes: u64,
    sha: &'static str,
}

fn engine() -> Option<Asset> {
    let (url, bytes, sha) = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => (
            "https://github.com/ggml-org/llama.cpp/releases/download/b12569/llama-b12569-bin-macos-arm64.tar.gz",
            16_451_904,
            "582437da15aeeedd66225f87be05ec32b91a9ba6dabfb49ac6e0ea0ca1c4f3d6",
        ),
        ("windows", "x86_64") => (
            "https://github.com/ggml-org/llama.cpp/releases/download/b12569/llama-b12569-bin-win-cpu-x64.zip",
            24_875_534,
            "13e21b29dab7f618dde92eb33324d26ba785bf42188bfc8866119269dab20613",
        ),
        ("windows", "aarch64") => (
            "https://github.com/ggml-org/llama.cpp/releases/download/b12569/llama-b12569-bin-win-cpu-arm64.zip",
            13_001_221,
            "a8a17e31e9d90a962d9a041b43a1b5fe24c92db06797b7be0f66ef1900519cd3",
        ),
        _ => return None,
    };
    Some(Asset { url, bytes, sha })
}

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(err)?
        .join("local-ai")
        .join(ENGINE_VERSION))
}

fn executable(dir: &Path) -> Option<PathBuf> {
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_file() && entry.file_name() == SERVER {
            return Some(entry.path());
        }
        if kind.is_dir() {
            if let Some(path) = executable(&entry.path()) {
                return Some(path);
            }
        }
    }
    None
}

fn lock_installation(root: &Path) -> Result<File, String> {
    fs::create_dir_all(root).map_err(err)?;
    let file = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(root.join("operation.lock"))
        .map_err(err)?;
    file.try_lock().map_err(|error| match error {
        fs::TryLockError::WouldBlock => "Local AI is busy in another app instance".into(),
        fs::TryLockError::Error(error) => err(error),
    })?;
    Ok(file)
}

fn model_installed(root: &Path) -> bool {
    fs::metadata(root.join("pack").join(MODEL_FILE))
        .is_ok_and(|file| file.is_file() && file.len() == WEIGHTS.bytes)
}

fn installed(root: &Path) -> bool {
    model_installed(root) && executable(&root.join("pack").join("engine")).is_some()
}

pub fn enabled(app: &AppHandle) -> bool {
    engine().is_some()
        && root(app).is_ok_and(|path| installed(&path) && !path.join("disabled").exists())
}

fn command(path: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.stdin(Stdio::null());
    command
}

fn memory_bytes() -> Option<u64> {
    static MEMORY: OnceLock<Option<u64>> = OnceLock::new();
    *MEMORY.get_or_init(|| {
        let output = if cfg!(target_os = "macos") {
            command("/usr/sbin/sysctl")
                .args(["-n", "hw.memsize"])
                .output()
        } else if cfg!(windows) {
            command("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory",
                ])
                .output()
        } else {
            return None;
        }
        .ok()?;
        if !output.status.success() {
            return None;
        }
        std::str::from_utf8(&output.stdout)
            .ok()?
            .trim()
            .parse()
            .ok()
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    supported: bool,
    installed: bool,
    enabled: bool,
    engine_installed: bool,
    engine_version: &'static str,
    downloading: Option<DownloadTarget>,
    cancelling: bool,
    received: u64,
    engine_bytes: u64,
    model_bytes: u64,
    memory_bytes: Option<u64>,
    recommended: bool,
    architecture: &'static str,
    model: &'static str,
}

#[tauri::command]
pub async fn local_ai_status(app: AppHandle) -> Result<Status, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let supported = engine().is_some();
        let path = root(&app)?;
        let installed = supported && model_installed(&path);
        let engine_installed = supported && executable(&path.join("pack").join("engine")).is_some();
        let downloading = match DOWNLOADING.load(Relaxed) {
            1 => Some(DownloadTarget::Engine),
            2 => Some(DownloadTarget::Model),
            _ => None,
        };
        let memory_bytes = if supported { memory_bytes() } else { None };
        Ok(Status {
            supported,
            installed,
            enabled: installed && engine_installed && !path.join("disabled").exists(),
            engine_installed,
            engine_version: ENGINE_VERSION,
            downloading,
            cancelling: downloading.is_some() && CANCEL.load(Relaxed),
            received: RECEIVED.load(Relaxed),
            engine_bytes: engine().map_or(0, |asset| asset.bytes),
            model_bytes: WEIGHTS.bytes,
            memory_bytes,
            recommended: supported && memory_bytes.is_some_and(|n| n >= 8 * 1024_u64.pow(3)),
            architecture: std::env::consts::ARCH,
            model: MODEL,
        })
    })
    .await
    .map_err(err)?
}

async fn fetch(client: &reqwest::Client, asset: &Asset, path: &Path) -> Result<(), String> {
    let mut response = client
        .get(asset.url)
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?;
    let mut file = File::create(path).map_err(err)?;
    let mut digest = Sha256::new();
    let mut bytes = 0;
    while let Some(chunk) = response.chunk().await.map_err(err)? {
        check_cancel()?;
        bytes += chunk.len() as u64;
        if bytes > asset.bytes {
            return Err("Download exceeds the expected size".into());
        }
        file.write_all(&chunk).map_err(err)?;
        digest.update(&chunk);
        RECEIVED.fetch_add(chunk.len() as u64, Relaxed);
    }
    if bytes != asset.bytes || format!("{:x}", digest.finalize()) != asset.sha {
        return Err("Download failed SHA-256 verification".into());
    }
    file.sync_all().map_err(err)
}

fn check_cancel() -> Result<(), String> {
    if CANCEL.load(Relaxed) {
        Err("Download cancelled".into())
    } else {
        Ok(())
    }
}

struct Download;
impl Drop for Download {
    fn drop(&mut self) {
        DOWNLOADING.store(0, Relaxed);
    }
}

struct Staging(PathBuf);
impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[derive(Clone, Copy, serde::Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DownloadTarget {
    Engine = 1,
    Model = 2,
}

#[tauri::command]
pub async fn local_ai_download(app: AppHandle, target: DownloadTarget) -> Result<(), String> {
    let asset = engine().ok_or("Local AI is unavailable on this architecture")?;
    let _lock = OPERATION.try_lock().map_err(|_| "Local AI is busy")?;
    let root = root(&app)?;
    let _disk_lock = lock_installation(&root)?;
    let pack = root.join("pack");
    let engine_dir = pack.join("engine");
    let engine_ready = executable(&engine_dir).is_some();
    match target {
        DownloadTarget::Engine if engine_ready => return Ok(()),
        DownloadTarget::Model if !engine_ready => return Err("Download llama.cpp first".into()),
        DownloadTarget::Model if model_installed(&root) => return Ok(()),
        _ => {}
    }
    let staging = Staging(root.join("download"));
    if staging.0.exists() {
        fs::remove_dir_all(&staging.0).map_err(err)?;
    }
    fs::create_dir(&staging.0).map_err(err)?;
    fs::create_dir_all(&pack).map_err(err)?;
    CANCEL.store(false, Relaxed);
    RECEIVED.store(0, Relaxed);
    DOWNLOADING.store(target as u8, Relaxed);
    let _download = Download;
    let client = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(45))
        .build()
        .map_err(err)?;
    if matches!(target, DownloadTarget::Model) {
        let model = staging.0.join(MODEL_FILE);
        fetch(&client, &WEIGHTS, &model).await?;
        check_cancel()?;
        let destination = pack.join(MODEL_FILE);
        if destination.exists() {
            fs::remove_file(&destination).map_err(err)?;
        }
        let marker = root.join("disabled");
        if marker.exists() {
            fs::remove_file(marker).map_err(err)?;
        }
        fs::rename(model, destination).map_err(err)?;
        crate::model_activity::local_configuration_changed(&app);
        return Ok(());
    }
    let archive = staging.0.join("engine.archive");
    let unpacked = staging.0.join("engine");
    fs::create_dir(&unpacked).map_err(err)?;
    fetch(&client, &asset, &archive).await?;
    check_cancel()?;
    let bin = unpacked.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let tar = if cfg!(windows) {
            PathBuf::from(
                std::env::var_os("SystemRoot").ok_or("Windows system folder unavailable")?,
            )
            .join("System32")
            .join("tar.exe")
        } else {
            PathBuf::from("/usr/bin/tar")
        };
        let status = command(tar)
            .arg("-xf")
            .arg(archive)
            .arg("-C")
            .arg(&bin)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(err)?;
        if !status.success() || executable(&bin).is_none() {
            return Err("The verified inference engine could not be unpacked".into());
        }
        Ok(())
    })
    .await
    .map_err(err)??;
    check_cancel()?;
    if engine_dir.exists() {
        fs::remove_dir_all(&engine_dir).map_err(err)?;
    }
    fs::rename(unpacked, engine_dir).map_err(err)?;
    crate::model_activity::local_configuration_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn local_ai_cancel() {
    if DOWNLOADING.load(Relaxed) != 0 {
        CANCEL.store(true, Relaxed);
    }
}

#[tauri::command]
pub fn local_ai_configure(app: AppHandle, enable: bool) -> Result<(), String> {
    let _lock = OPERATION.try_lock().map_err(|_| "Local AI is busy")?;
    let root = root(&app)?;
    let _disk_lock = lock_installation(&root)?;
    if !installed(&root) {
        return Err("Download the local model first".into());
    }
    let marker = root.join("disabled");
    if enable {
        if marker.exists() {
            fs::remove_file(marker).map_err(err)?;
        }
    } else {
        fs::write(marker, []).map_err(err)?;
    }
    crate::model_activity::local_configuration_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn local_ai_delete(app: AppHandle) -> Result<(), String> {
    let _lock = OPERATION.try_lock().map_err(|_| "Local AI is busy")?;
    let root = root(&app)?;
    let _disk_lock = lock_installation(&root)?;
    let model = root.join("pack").join(MODEL_FILE);
    if model.exists() {
        fs::remove_file(model).map_err(err)?;
    }
    crate::model_activity::local_configuration_changed(&app);
    Ok(())
}

struct EngineProcess;

impl EngineProcess {
    fn start(command: &mut Command) -> Result<Self, String> {
        let mut state = ENGINE_PROCESS.lock().map_err(err)?;
        *state = Some(command.spawn().map_err(err)?);
        Ok(Self)
    }

    fn exited(&self) -> Result<bool, String> {
        match ENGINE_PROCESS.lock().map_err(err)?.as_mut() {
            Some(child) => Ok(child.try_wait().map_err(err)?.is_some()),
            None => Ok(true),
        }
    }
}

impl Drop for EngineProcess {
    fn drop(&mut self) {
        shutdown();
    }
}

pub fn shutdown() {
    if let Ok(mut state) = ENGINE_PROCESS.lock() {
        if let Some(mut child) = state.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

pub async fn draft(app: &AppHandle, prompt: String) -> Result<String, String> {
    run_draft(&root(app)?, prompt, Some(app)).await
}

#[cfg(test)]
pub(crate) async fn draft_with_installation(root: &Path, prompt: String) -> Result<String, String> {
    run_draft(root, prompt, None).await
}

async fn run_draft(root: &Path, prompt: String, app: Option<&AppHandle>) -> Result<String, String> {
    let _lock = OPERATION.try_lock().map_err(|_| "Local AI is busy")?;
    let _disk_lock = lock_installation(root)?;
    if engine().is_none() || !installed(root) || root.join("disabled").exists() {
        return Err("Local AI is unavailable".into());
    }
    let pack = root.join("pack");
    let server = executable(&pack.join("engine")).ok_or("Local inference engine missing")?;
    let model = pack.join(MODEL_FILE);
    let port = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(err)?
        .local_addr()
        .map_err(err)?
        .port();
    let key = Uuid::new_v4().to_string();
    let alias = Uuid::new_v4().to_string();
    let _activity = app.map(crate::model_activity::Request::local);
    let process = EngineProcess::start(
        command(&server)
            .current_dir(server.parent().ok_or("Invalid inference engine path")?)
            .args([
                "--host",
                "127.0.0.1",
                "--port",
                &port.to_string(),
                "--api-key",
                &key,
                "--alias",
                &alias,
                "--ctx-size",
                "6144",
                "--parallel",
                "1",
                "--no-webui",
                "--no-warmup",
            ])
            .args([
                "--gpu-layers",
                if cfg!(target_os = "macos") {
                    "all"
                } else {
                    "0"
                },
            ])
            .arg("--model")
            .arg(model)
            .stdout(Stdio::null())
            .stderr(Stdio::null()),
    )?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(2))
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(err)?;
    let base = format!("http://127.0.0.1:{port}");
    let start = Instant::now();
    loop {
        if process.exited()? {
            return Err("Local inference engine exited during startup".into());
        }
        if start.elapsed() >= Duration::from_secs(25) {
            return Err("Local inference startup timed out".into());
        }
        if client
            .get(format!("{base}/health"))
            .timeout(Duration::from_secs(1))
            .bearer_auth(&key)
            .send()
            .await
            .is_ok_and(|response| response.status().is_success())
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let listing = client
        .get(format!("{base}/v1/models"))
        .bearer_auth(&key)
        .timeout(Duration::from_secs(2))
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?
        .text()
        .await
        .map_err(err)?;
    let listing: Value = serde_json::from_str(&listing).map_err(err)?;
    if listing["data"][0]["id"].as_str() != Some(alias.as_str()) {
        return Err("Could not verify the local inference process".into());
    }
    let mut response = client
        .post(format!("{base}/v1/chat/completions"))
        .bearer_auth(&key)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(
            json!({
                "model": alias,
                "messages": [{"role":"user","content":prompt}],
                "stream": false,
                "temperature": 0,
                "max_tokens": 2048,
                "chat_template_kwargs": {"enable_thinking": false},
                "response_format": {"type":"json_object"}
            })
            .to_string(),
        )
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?;
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(err)? {
        if body.len() + chunk.len() > 128 * 1024 {
            return Err("Local draft response is too large".into());
        }
        body.extend_from_slice(&chunk);
    }
    let value: Value = serde_json::from_slice(&body).map_err(err)?;
    value["choices"][0]["message"]["content"]
        .as_str()
        .filter(|text| !text.trim().is_empty())
        .map(str::to_owned)
        .ok_or_else(|| "Local model returned no draft".into())
}
