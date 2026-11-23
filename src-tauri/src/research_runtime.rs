use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

pub(crate) const SUPPORTED_VERSION: &str = "0.2.2-rc.3";
const ORIGIN: &str = "https://download.deepseek.com";
const FEED: &str = "https://download.deepseek.com/dsh-desk/feeds/mac-arm64/nightly-mac.yml";
const MAX_DOWNLOAD: u64 = 1536 * 1024 * 1024;
static IN_USE: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);
static PROGRESS: Mutex<Progress> = Mutex::new(Progress {
    phase: "idle",
    downloaded: 0,
    total: None,
    latest: None,
    error: None,
    installing: false,
});
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn supported() -> bool {
    cfg!(all(target_os = "macos", target_arch = "aarch64"))
}
pub(crate) struct RuntimeGuard(Option<File>);
impl Drop for RuntimeGuard {
    fn drop(&mut self) {
        if let Some(file) = &self.0 {
            let _ = file.unlock();
        }
        IN_USE.store(false, Ordering::Release);
    }
}
pub(crate) fn execution_guard(root: &Path) -> Result<RuntimeGuard, String> {
    try_execution_guard(root)?.ok_or_else(|| "研究组件正在使用或更新，请稍后重试".into())
}
pub(crate) fn try_execution_guard(root: &Path) -> Result<Option<RuntimeGuard>, String> {
    if IN_USE
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Ok(None);
    }
    let mut guard = RuntimeGuard(None);
    fs::create_dir_all(root).map_err(err)?;
    let file = File::options()
        .create(true)
        .read(true)
        .write(true)
        .truncate(false)
        .open(root.join("runtime-operation.lock"))
        .map_err(err)?;
    match file.try_lock() {
        Ok(()) => {}
        Err(fs::TryLockError::WouldBlock) => return Ok(None),
        Err(fs::TryLockError::Error(error)) => return Err(err(error)),
    }
    guard.0 = Some(file);
    Ok(Some(guard))
}
struct Progress {
    phase: &'static str,
    downloaded: u64,
    total: Option<u64>,
    latest: Option<String>,
    error: Option<String>,
    installing: bool,
}
fn progress(update: impl FnOnce(&mut Progress)) {
    if let Ok(mut state) = PROGRESS.lock() {
        update(&mut state);
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    supported: bool,
    supported_version: &'static str,
    installed_version: Option<String>,
    ready: bool,
    busy: bool,
    installing: bool,
    phase: String,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    latest_version: Option<String>,
    error: Option<String>,
}
#[derive(Serialize, Deserialize)]
struct Receipt {
    version: String,
    sha512: String,
}
pub(crate) fn root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(err)?
        .join("research-agent"))
}
fn target(root: &Path, version: &str) -> PathBuf {
    root.join(format!("runtime-{version}.app"))
}
fn launcher(bundle: &Path) -> PathBuf {
    bundle.join("Contents/Resources/runtime/cli/bin/dsh")
}
fn receipt(root: &Path) -> Option<Receipt> {
    let data = fs::read(root.join("runtime-current.json")).ok()?;
    if data.len() > 4096 {
        return None;
    }
    let receipt: Receipt = serde_json::from_slice(&data).ok()?;
    if !safe_version(&receipt.version) {
        return None;
    }
    Some(receipt)
}
fn safe_version(value: &str) -> bool {
    !value.is_empty()
        && value.len() < 80
        && value.as_bytes()[0].is_ascii_digit()
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
}
fn status(root: &Path) -> Result<RuntimeStatus, String> {
    let installed = receipt(root).filter(|r| launcher(&target(root, &r.version)).is_file());
    let ready = installed
        .as_ref()
        .is_some_and(|r| r.version == SUPPORTED_VERSION);
    let p = PROGRESS.lock().map_err(err)?;
    Ok(RuntimeStatus {
        supported: supported(),
        supported_version: SUPPORTED_VERSION,
        installed_version: installed.map(|r| r.version),
        ready,
        busy: IN_USE.load(Ordering::Acquire),
        installing: p.installing,
        phase: p.phase.into(),
        downloaded_bytes: p.downloaded,
        total_bytes: p.total,
        latest_version: p.latest.clone(),
        error: p.error.clone(),
    })
}
pub(crate) fn require_queue_environment(app: &AppHandle) -> Result<(), String> {
    let current = status(&root(app)?)?;
    if !current.supported {
        return Err("研究组件目前仅支持 Apple Silicon Mac".into());
    }
    if !current.ready && !current.installing {
        return Err("请先在设置 → 研究组件中安装或更新受支持版本".into());
    }
    Ok(())
}
#[tauri::command]
pub fn get_research_runtime_status(app: AppHandle) -> Result<RuntimeStatus, String> {
    status(&root(&app)?)
}

struct Manifest {
    version: String,
    url: String,
    hash: Vec<u8>,
    size: Option<u64>,
}
fn scalar(value: &str) -> &str {
    value.trim().trim_matches(['\'', '"'])
}
// The official publisher uses js-yaml, which may fold long URLs and digests.
// These fields must contain a single token, so accept a single indented line
// rather than trying to implement general YAML folding semantics.
fn feed_scalar<'a>(
    value: &'a str,
    indentation: usize,
    lines: &mut std::iter::Peekable<std::str::Lines<'a>>,
) -> Result<&'a str, String> {
    let value = scalar(value);
    if matches!(value, ">-" | ">" | "|-" | "|") {
        let next = lines.peek().ok_or("官方组件清单中的换行字段为空")?;
        if next.len() - next.trim_start().len() <= indentation || next.trim().is_empty() {
            return Err("官方组件清单中的换行字段无效".into());
        }
        return Ok(lines.next().unwrap().trim());
    }
    Ok(value)
}
fn parse_feed(text: &str) -> Result<Manifest, String> {
    let mut version = String::new();
    let mut files: Vec<(String, String, Option<u64>)> = Vec::new();
    let (mut path, mut hash) = (String::new(), String::new());
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        let row = line.trim();
        let indentation = line.len() - line.trim_start().len();
        // YAML also permits sequence entries at the same indentation as `files`.
        if let Some(v) = row.strip_prefix("- url:") {
            files.push((
                feed_scalar(v, indentation, &mut lines)?.into(),
                String::new(),
                None,
            ));
            continue;
        }
        if !line.starts_with(char::is_whitespace) {
            if let Some(v) = row.strip_prefix("version:") {
                version = scalar(v).into();
            }
            if let Some(v) = row.strip_prefix("path:") {
                path = feed_scalar(v, indentation, &mut lines)?.into();
            }
            if let Some(v) = row.strip_prefix("sha512:") {
                hash = feed_scalar(v, indentation, &mut lines)?.into();
            }
        } else if let Some(file) = files.last_mut() {
            if let Some(v) = row.strip_prefix("sha512:") {
                file.1 = feed_scalar(v, indentation, &mut lines)?.into();
            }
            if let Some(v) = row.strip_prefix("size:") {
                file.2 = scalar(v).parse().ok();
            }
        }
    }
    if !safe_version(&version) {
        return Err("官方组件清单中的版本无效".into());
    }
    let expected =
        format!("{ORIGIN}/dsh-desk/bin/mac-arm64/deepseek-harness-{version}-mac-arm64.zip");
    if !path.is_empty() {
        files.push((path, hash, None));
    }
    for (url, hash, size) in files {
        let url = if url.starts_with("https://") {
            url
        } else {
            format!("{ORIGIN}/dsh-desk/bin/mac-arm64/{url}")
        };
        if url != expected {
            continue;
        }
        let hash = STANDARD.decode(hash).map_err(|_| "官方组件校验值无效")?;
        if hash.len() != 64 || size.is_some_and(|n| n == 0 || n > MAX_DOWNLOAD) {
            return Err("官方组件大小或校验值无效".into());
        }
        return Ok(Manifest {
            version,
            url,
            hash,
            size,
        });
    }
    Err("官方清单中没有匹配的 macOS Apple Silicon ZIP 包".into())
}
fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(1200))
        .user_agent("Stock-Watch-Copilot-runtime")
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 3
                && attempt.url().scheme() == "https"
                && attempt.url().host_str() == Some("download.deepseek.com")
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(err)
}
async fn fetch_manifest(client: &reqwest::Client) -> Result<Manifest, String> {
    let mut response = client
        .get(FEED)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?;
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(err)? {
        if data.len() + chunk.len() > 256 * 1024 {
            return Err("官方组件清单过大".into());
        }
        data.extend_from_slice(&chunk);
    }
    parse_feed(std::str::from_utf8(&data).map_err(err)?)
}
fn cancelled() -> Result<(), String> {
    if CANCEL.load(Ordering::Acquire) {
        Err("下载已取消".into())
    } else {
        Ok(())
    }
}

#[tauri::command]
pub async fn check_research_runtime_update(app: AppHandle) -> Result<RuntimeStatus, String> {
    if !supported() {
        return Err("研究组件目前仅支持 Apple Silicon Mac".into());
    }
    let root = root(&app)?;
    let guard = execution_guard(&root)?;
    progress(|p| {
        p.phase = "checking";
        p.error = None;
    });
    let result = async { fetch_manifest(&client()?).await }.await;
    match result {
        Ok(manifest) => progress(|p| {
            p.latest = Some(manifest.version);
            p.phase = "idle";
        }),
        Err(e) => progress(|p| {
            p.phase = "error";
            p.error = Some(e);
        }),
    }
    drop(guard);
    status(&root)
}
#[tauri::command]
pub fn cancel_research_runtime_download() {
    if PROGRESS.lock().is_ok_and(|p| p.installing) {
        CANCEL.store(true, Ordering::Release);
    }
}
#[tauri::command]
pub fn install_research_runtime(app: AppHandle) -> Result<(), String> {
    if !supported() {
        return Err("研究组件目前仅支持 Apple Silicon Mac".into());
    }
    let root = root(&app)?;
    let guard = execution_guard(&root)?;
    CANCEL.store(false, Ordering::Release);
    progress(|p| {
        p.phase = "checking";
        p.error = None;
        p.installing = true;
        p.downloaded = 0;
        p.total = None;
    });
    tauri::async_runtime::spawn(async move {
        let _guard = guard;
        let result = download_and_install(&root).await;
        let _ = fs::remove_dir_all(root.join("runtime-staging"));
        progress(|p| {
            p.installing = false;
            match result {
                Ok(()) => p.phase = "ready",
                Err(e) => {
                    p.phase = "error";
                    p.error = Some(e);
                }
            }
        });
    });
    Ok(())
}
async fn download_and_install(root: &Path) -> Result<(), String> {
    let client = client()?;
    let manifest = fetch_manifest(&client).await?;
    progress(|p| p.latest = Some(manifest.version.clone()));
    if manifest.version != SUPPORTED_VERSION {
        return Err(format!(
            "官方当前版本为 {}，本应用仅支持 {}；请先升级应用以获取兼容组件",
            manifest.version, SUPPORTED_VERSION
        ));
    }
    cancelled()?;
    fs::create_dir_all(root).map_err(err)?;
    let staging = root.join("runtime-staging");
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(err)?;
    }
    fs::create_dir(&staging).map_err(err)?;
    let archive = staging.join("runtime.zip");
    let mut response = client
        .get(&manifest.url)
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?;
    let total = manifest.size.or(response.content_length());
    if total.is_some_and(|n| n > MAX_DOWNLOAD) {
        return Err("组件下载超过大小限制".into());
    }
    progress(|p| {
        p.phase = "downloading";
        p.total = total;
    });
    let mut file = File::create(&archive).map_err(err)?;
    let mut digest = Sha512::new();
    let mut received = 0u64;
    loop {
        cancelled()?;
        let chunk = tokio::time::timeout(Duration::from_secs(30), response.chunk())
            .await
            .map_err(|_| "组件下载超时，请重试")?
            .map_err(err)?;
        let Some(chunk) = chunk else { break };
        received += chunk.len() as u64;
        if received > MAX_DOWNLOAD {
            return Err("组件下载超过大小限制".into());
        }
        file.write_all(&chunk).map_err(err)?;
        digest.update(&chunk);
        progress(|p| p.downloaded = received);
    }
    file.sync_all().map_err(err)?;
    drop(file);
    if received == 0
        || total.is_some_and(|n| n != received)
        || digest.finalize().as_slice() != manifest.hash
    {
        return Err("组件下载不完整或 SHA-512 校验失败，请重试".into());
    }
    progress(|p| p.phase = "verifying");
    let root = root.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        install_archive(&root, &staging, &archive, &manifest)
    })
    .await
    .map_err(err)?
}
pub(crate) fn run(command: &mut Command, timeout: Duration) -> Result<Vec<u8>, String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(err)?;
    let output = child.stdout.take().ok_or("无法读取组件校验结果")?;
    let reader = thread::spawn(move || {
        let mut data = Vec::new();
        output
            .take(4 * 1024 * 1024 + 1)
            .read_to_end(&mut data)
            .map(|_| data)
    });
    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(err)? {
            break status;
        }
        if CANCEL.load(Ordering::Acquire) || start.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader.join();
            return Err("组件操作已取消或超时".into());
        }
        thread::sleep(Duration::from_millis(100));
    };
    let data = reader
        .join()
        .map_err(|_| "组件校验读取失败")?
        .map_err(err)?;
    if !status.success() || data.len() > 4 * 1024 * 1024 {
        return Err("组件解压、签名或版本校验失败".into());
    }
    Ok(data)
}
fn validate_entries(list: &str) -> Result<(), String> {
    if list.is_empty() {
        return Err("组件 ZIP 包为空".into());
    }
    for entry in list.lines() {
        let path = Path::new(entry);
        if path
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
            || !matches!(path.components().next(),Some(Component::Normal(name)) if name=="DeepSeek Harness.app" || name=="__MACOSX")
        {
            return Err("组件 ZIP 包含不安全路径".into());
        }
    }
    Ok(())
}
fn verify_links(root: &Path, current: &Path) -> Result<(), String> {
    for item in fs::read_dir(current).map_err(err)? {
        let path = item.map_err(err)?.path();
        let metadata = fs::symlink_metadata(&path).map_err(err)?;
        if metadata.file_type().is_symlink() {
            if !fs::canonicalize(&path).map_err(err)?.starts_with(root) {
                return Err("组件包含外部文件链接".into());
            }
        } else if metadata.is_dir() {
            verify_links(root, &path)?;
        }
    }
    Ok(())
}
fn validate_bundle(bundle: &Path) -> Result<(), String> {
    if !launcher(bundle).is_file() {
        return Err("组件包缺少 DSH 启动入口".into());
    }
    run(
        Command::new("/usr/bin/codesign")
            .args(["--verify", "--deep", "--strict"])
            .arg(bundle),
        Duration::from_secs(90),
    )?;
    let version = run(
        Command::new(launcher(bundle))
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .arg("--version"),
        Duration::from_secs(20),
    )?;
    if String::from_utf8_lossy(&version).trim() != SUPPORTED_VERSION {
        return Err("组件版本与当前应用不兼容".into());
    }
    Ok(())
}
fn install_archive(
    root: &Path,
    staging: &Path,
    archive: &Path,
    manifest: &Manifest,
) -> Result<(), String> {
    let entries = run(
        Command::new("/usr/bin/zipinfo").arg("-1").arg(archive),
        Duration::from_secs(30),
    )?;
    validate_entries(std::str::from_utf8(&entries).map_err(err)?)?;
    cancelled()?;
    progress(|p| p.phase = "installing");
    let unpacked = staging.join("unpacked");
    run(
        Command::new("/usr/bin/ditto")
            .args(["-x", "-k"])
            .arg(archive)
            .arg(&unpacked),
        Duration::from_secs(300),
    )?;
    let bundle = unpacked.join("DeepSeek Harness.app");
    verify_links(&fs::canonicalize(&bundle).map_err(err)?, &bundle)?;
    validate_bundle(&bundle)?;
    run(
        Command::new("/usr/sbin/spctl")
            .args(["--assess", "--type", "execute"])
            .arg(&bundle),
        Duration::from_secs(90),
    )?;
    cancelled()?;
    promote(root, &bundle, &manifest.hash)
}
fn promote(root: &Path, bundle: &Path, hash: &[u8]) -> Result<(), String> {
    restore_previous(root)?;
    let target = target(root, SUPPORTED_VERSION);
    let previous = root.join(format!("runtime-{SUPPORTED_VERSION}.previous.app"));
    if previous.exists() {
        fs::remove_dir_all(&previous).map_err(err)?;
    }
    let had_target = target.exists();
    if had_target {
        fs::rename(&target, &previous).map_err(err)?;
    }
    if let Err(e) = fs::rename(bundle, &target) {
        if had_target {
            let _ = fs::rename(&previous, &target);
        }
        return Err(err(e));
    }
    let result = (|| {
        let data = serde_json::to_vec(&Receipt {
            version: SUPPORTED_VERSION.into(),
            sha512: STANDARD.encode(hash),
        })
        .map_err(err)?;
        let temp = root.join("runtime-current.tmp");
        let mut file = File::create(&temp).map_err(err)?;
        file.write_all(&data).map_err(err)?;
        file.sync_all().map_err(err)?;
        drop(file);
        fs::rename(temp, root.join("runtime-current.json")).map_err(err)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&target);
        if had_target {
            let _ = fs::rename(&previous, &target);
        }
    }
    result
}
pub(crate) fn ready_launcher(root: &Path) -> Result<PathBuf, String> {
    CANCEL.store(false, Ordering::Release);
    restore_previous(root)?;
    if !supported() {
        return Err("研究组件目前仅支持 Apple Silicon Mac".into());
    }
    let bundle = target(root, SUPPORTED_VERSION);
    if receipt(root).is_none_or(|r| r.version != SUPPORTED_VERSION) {
        return Err("请前往「设置 → 研究组件」下载或更新运行时".into());
    }
    validate_bundle(&bundle)?;
    Ok(launcher(&bundle))
}

fn restore_previous(root: &Path) -> Result<(), String> {
    let target = target(root, SUPPORTED_VERSION);
    let previous = root.join(format!("runtime-{SUPPORTED_VERSION}.previous.app"));
    if !target.exists() && previous.exists() {
        fs::rename(previous, target).map_err(err)?;
    }
    Ok(())
}

pub(crate) fn recover_startup(app: &AppHandle) {
    let result = (|| {
        let root = root(app)?;
        let _guard = execution_guard(&root)?;
        restore_previous(&root)
    })();
    if let Err(error) = result {
        progress(|p| {
            p.phase = "error";
            p.error = Some(error);
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn official_feed_selects_zip_and_requires_exact_origin_and_digest() {
        let hash = STANDARD.encode([7u8; 64]);
        let text=format!("version: 0.2.2-rc.3\nfiles:\n  - url: https://download.deepseek.com/dsh-desk/bin/mac-arm64/deepseek-harness-0.2.2-rc.3-mac-arm64.zip\n    sha512: {hash}\n    size: 1234\n  - url: ignored.dmg\n    sha512: {hash}\n");
        let manifest = parse_feed(&text).unwrap();
        assert_eq!(manifest.hash, vec![7u8; 64]);
        assert_eq!(manifest.size, Some(1234));
        assert!(parse_feed(&text.replace(
            "https://download.deepseek.com/",
            "https://untrusted.invalid/"
        ))
        .is_err());
        assert!(parse_feed(&text.replace(&hash, "invalid")).is_err());
        assert!(parse_feed(&text.replace("size: 1234", "size: 0")).is_err());
    }
    #[test]
    fn official_feed_accepts_folded_urls_and_digests() {
        let hash = STANDARD.encode([7u8; 64]);
        let url = format!(
            "{ORIGIN}/dsh-desk/bin/mac-arm64/deepseek-harness-{SUPPORTED_VERSION}-mac-arm64.zip"
        );
        for marker in [">-", ">", "|-", "|"] {
            let text = format!("version: {SUPPORTED_VERSION}\nfiles:\n  - url: {marker}\n      {url}\n    sha512: {marker}\n      {hash}\n    size: 1234\npath: {marker}\n  {url}\nsha512: {marker}\n  {hash}\n");
            let manifest = parse_feed(&text).unwrap();
            assert_eq!(manifest.url, url);
            assert_eq!(manifest.hash, vec![7u8; 64]);
            assert_eq!(manifest.size, Some(1234));
            assert!(parse_feed(&text.replace(ORIGIN, "https://untrusted.invalid")).is_err());
            assert!(parse_feed(&text.replace(&hash, "invalid")).is_err());
            assert!(parse_feed(&text.replace("mac-arm64.zip", "mac-x64.zip")).is_err());
            assert!(parse_feed(&text.replace("size: 1234", "size: 0")).is_err());
        }
        assert!(
            parse_feed("version: 0.2.2-rc.3\nfiles:\n  - url: >-\n    sha512: invalid").is_err()
        );
        assert!(parse_feed("version: 0.2.2-rc.3\npath: >-").is_err());
    }
    #[test]
    fn official_feed_accepts_unindented_file_sequence() {
        let text = format!("version: {SUPPORTED_VERSION}\nfiles:\n- url: deepseek-harness-{SUPPORTED_VERSION}-mac-arm64.zip\n  sha512: {}\n  size: 1234\n", STANDARD.encode([7u8; 64]));
        assert_eq!(parse_feed(&text).unwrap().size, Some(1234));
    }
    #[test]
    fn legacy_feed_and_archive_paths_are_validated() {
        let text = format!(
            "version: '0.2.2-rc.3'\npath: deepseek-harness-0.2.2-rc.3-mac-arm64.zip\nsha512: {}",
            STANDARD.encode([0u8; 64])
        );
        assert!(parse_feed(&text).is_ok());
        assert!(validate_entries("DeepSeek Harness.app/Contents/a\n__MACOSX/._a\n").is_ok());
        for path in [
            "",
            "../outside",
            "/absolute",
            "DeepSeek Harness.app/../../outside",
            "other/file",
        ] {
            assert!(validate_entries(path).is_err(), "{path}");
        }
        assert!(!safe_version("../bad"));
    }

    fn temp_root() -> PathBuf {
        static NEXT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let root = std::env::temp_dir().join(format!(
            "stock-watch-runtime-test-{}-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, Ordering::Relaxed),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }
    #[test]
    fn previous_runtime_requires_update_and_rc3_becomes_ready() {
        let root = temp_root();
        for (version, expected_ready) in [
            ("0.2.2-rc.1", false),
            ("0.2.2-rc.2", false),
            (SUPPORTED_VERSION, true),
        ] {
            let bin = launcher(&target(&root, version));
            fs::create_dir_all(bin.parent().unwrap()).unwrap();
            fs::write(bin, "test launcher").unwrap();
            fs::write(
                root.join("runtime-current.json"),
                serde_json::to_vec(&Receipt {
                    version: version.into(),
                    sha512: STANDARD.encode([1u8; 64]),
                })
                .unwrap(),
            )
            .unwrap();
            let status = status(&root).unwrap();
            assert_eq!(status.installed_version.as_deref(), Some(version));
            assert_eq!(status.ready, expected_ready);
        }
        assert!(launcher(&target(&root, "0.2.2-rc.1")).is_file());
        assert!(launcher(&target(&root, "0.2.2-rc.2")).is_file());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn failed_activation_restores_the_previous_installation() {
        let root = temp_root();
        let old = target(&root, SUPPORTED_VERSION);
        fs::create_dir(&old).unwrap();
        fs::write(old.join("old"), "keep").unwrap();
        let bundle = root.join("new.app");
        fs::create_dir(&bundle).unwrap();
        // Force the final receipt rename to fail after the new bundle has been promoted.
        fs::create_dir(root.join("runtime-current.json")).unwrap();
        assert!(promote(&root, &bundle, &[1u8; 64]).is_err());
        assert_eq!(fs::read_to_string(old.join("old")).unwrap(), "keep");
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn successful_activation_is_receipted_and_interrupted_repair_recovers() {
        let root = temp_root();
        let bundle = root.join("new.app");
        fs::create_dir(&bundle).unwrap();
        fs::write(bundle.join("new"), "ready").unwrap();
        promote(&root, &bundle, &[1u8; 64]).unwrap();
        assert_eq!(receipt(&root).unwrap().version, SUPPORTED_VERSION);
        let target = target(&root, SUPPORTED_VERSION);
        let previous = root.join(format!("runtime-{SUPPORTED_VERSION}.previous.app"));
        fs::rename(&target, &previous).unwrap();
        restore_previous(&root).unwrap();
        assert_eq!(fs::read_to_string(target.join("new")).unwrap(), "ready");
        fs::remove_dir_all(root).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_escaping_the_bundle() {
        let root = temp_root();
        let bundle = root.join("bundle");
        fs::create_dir(&bundle).unwrap();
        fs::write(root.join("external"), "external").unwrap();
        std::os::unix::fs::symlink("../external", bundle.join("link")).unwrap();
        assert!(verify_links(&fs::canonicalize(&bundle).unwrap(), &bundle).is_err());
        fs::remove_file(bundle.join("link")).unwrap();
        fs::write(bundle.join("internal"), "internal").unwrap();
        std::os::unix::fs::symlink("internal", bundle.join("link")).unwrap();
        verify_links(&fs::canonicalize(&bundle).unwrap(), &bundle).unwrap();
        fs::remove_dir_all(root).unwrap();
    }
}
