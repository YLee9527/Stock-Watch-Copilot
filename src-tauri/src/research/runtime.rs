use super::{err, Work};
use std::sync::Mutex;
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
static CHILD: Mutex<Option<std::process::Child>> = Mutex::new(None);
pub(super) fn shutdown() {
    if let Ok(mut child) = CHILD.lock() {
        if let Some(child) = child.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
        *child = None;
    }
}

const EXPECTED_VERSION: &str = "0.2.2-rc.1";
fn launcher(root: &Path) -> PathBuf {
    root.join("Contents/Resources/runtime/cli/bin/dsh")
}

fn managed_runtime(home: &Path) -> Result<PathBuf, String> {
    let target = home.join(format!("runtime-{EXPECTED_VERSION}.app"));
    if !target.exists() {
        let source = Path::new("/Applications/DeepSeek Harness.app");
        if !source.exists() {
            return Err(format!(
                "Install DeepSeek Harness {EXPECTED_VERSION} to prepare the private runtime."
            ));
        }
        let version = Command::new(launcher(source))
            .arg("--version")
            .output()
            .map_err(err)?;
        if !version.status.success()
            || String::from_utf8_lossy(&version.stdout).trim() != EXPECTED_VERSION
        {
            return Err(format!("Supported DSH runtime: {EXPECTED_VERSION}"));
        }
        let staging = home.join("runtime-installing.app");
        if staging.exists() {
            fs::remove_dir_all(&staging).map_err(err)?
        }
        let status = Command::new("/usr/bin/ditto")
            .arg(source)
            .arg(&staging)
            .status()
            .map_err(err)?;
        if !status.success() {
            return Err("Could not prepare private DSH runtime".into());
        }
        fs::rename(staging, &target).map_err(err)?;
    }
    Ok(launcher(&target))
}
fn patch(model: &str, private: bool) -> String {
    let mut rows = String::new();
    for id in [
        "tool-bash",
        "tool-pwsh",
        "tool-fs",
        "tool-fs-search",
        "tool-working-directory",
        "tool-jobs",
        "tool-subagent",
        "tool-subagent-fork",
        "tool-subagent-control",
        "tool-workflow",
        "tool-plugin-manager",
        "tool-goal",
        "agent-instructions",
        "skill-filesystem",
        "tool-skill",
        "config-editor",
    ] {
        rows.push_str(&format!("- id: {id}\n  disabled: true\n"));
    }
    if private {
        rows.push_str("- id: tool-web\n  disabled: true\n");
    }
    rows.push_str(&format!(
        "- id: agent-default-model\n  config:\n    provider: deepseek-official\n    model: {}\n",
        serde_json::to_string(model).unwrap()
    ));
    rows
}
pub(super) fn execute(app: &AppHandle, work: Work) -> Result<String, String> {
    if !matches!(
        work.base.trim_end_matches('/'),
        "https://api.deepseek.com" | "https://api.deepseek.com/v1"
    ) {
        return Err("Configure the DeepSeek endpoint (https://api.deepseek.com), model and API key in Settings.".into());
    }
    let key = crate::analysis::load_openai_compatible_api_key()?;
    let root = app
        .path()
        .app_data_dir()
        .map_err(err)?
        .join("research-agent");
    let cwd = root.join("workspace");
    let home = root.join("home");
    fs::create_dir_all(&cwd).map_err(err)?;
    fs::create_dir_all(&home).map_err(err)?;
    let bin = managed_runtime(&root)?;
    let config = root.join("research.patch.yml");
    fs::write(&config, patch(&work.model, work.private)).map_err(err)?;
    let mut command = Command::new(bin);
    command
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", &home)
        .env("DSH_HOME", home.join("dsh"))
        .env("DEEPSEEK_API_KEY", key)
        .current_dir(cwd)
        .arg("--profile")
        .arg("headless")
        .arg("--patch")
        .arg(config)
        .args([
            "--permission-mode",
            "read-only",
            "--approval-policy",
            "never",
            "-",
        ]);
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(err)?;
    let output = child.stdout.take().unwrap();
    let reader = thread::spawn(move || {
        let mut buf = Vec::new();
        output
            .take(512 * 1024 + 1)
            .read_to_end(&mut buf)
            .map(|_| buf)
    });
    let input = child
        .stdin
        .take()
        .unwrap()
        .write_all(work.prompt.as_bytes());
    if let Err(e) = input {
        let _ = child.kill();
        let _ = child.wait();
        return Err(err(e));
    }
    *CHILD.lock().map_err(err)? = Some(child);
    let start = Instant::now();
    loop {
        let active = app.state::<crate::storage::AppStorage>().with_db(|db| {
            db.connection
                .query_row(
                    "SELECT status='running' FROM research_runs WHERE id=?",
                    [&work.id],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(err)
        });
        if !active.unwrap_or(false) {
            shutdown();
            return Err("Research cancelled".into());
        }
        let status = {
            let mut guard = CHILD.lock().map_err(err)?;
            match guard.as_mut() {
                Some(child) => child.try_wait().map_err(err)?,
                None => return Err("Research stopped".into()),
            }
        };
        if let Some(status) = status {
            *CHILD.lock().map_err(err)? = None;
            if !status.success() {
                return Err(format!(
                    "DSH exited with {status}. Check model settings and network."
                ));
            }
            break;
        }
        if start.elapsed() > Duration::from_secs(180) {
            shutdown();
            return Err("DSH research timeout".into());
        }
        thread::sleep(Duration::from_millis(150));
    }
    let bytes = reader
        .join()
        .map_err(|_| "DSH output reader failed")?
        .map_err(err)?;
    if bytes.len() > 512 * 1024 {
        return Err("DSH output exceeded limit".into());
    }
    let report = String::from_utf8(bytes).map_err(err)?;
    if report.trim().is_empty() {
        return Err("DSH returned no report".into());
    }
    Ok(report)
}
