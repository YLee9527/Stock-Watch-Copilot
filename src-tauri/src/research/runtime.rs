use super::{err, Work};
use std::sync::Mutex;
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
static CHILD: Mutex<Option<std::process::Child>> = Mutex::new(None);
pub(super) const RESEARCH_TIMEOUT_SECS: u64 = 600;
pub(super) fn shutdown() {
    if let Ok(mut child) = CHILD.lock() {
        if let Some(child) = child.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
        *child = None;
    }
}

fn patch(model: &str, private: bool, chatgpt: bool) -> String {
    let mut rows = String::new();
    for id in [
        "tool-bash",
        "tool-pwsh",
        "tool-fs",
        "tool-fs-search",
        "tool-working-directory",
        "tool-jobs",
        "tool-plugin-manager",
        "tool-goal",
        "agent-instructions",
        "config-editor",
    ] {
        rows.push_str(&format!("- id: {id}\n  disabled: true\n"));
    }
    if private {
        rows.push_str("- id: tool-web\n  disabled: true\n");
    }
    let model = serde_json::to_string(model).unwrap();
    let provider = if chatgpt {
        rows.push_str(&format!(
            "- id: llm-pi-ai\n  config:\n    providers:\n      openai:\n        api: openai-responses\n        baseURL: {}\n        apiKeyEnv: STOCK_CHATGPT_ACCESS_TOKEN\n        models:\n          - id: {model}\n            input: [text, image]\n            reasoningEfforts: {{medium: medium}}\n            compat:\n              supportsMaxOutputTokens: false\n              supportsLongCacheRetention: false\n",
            crate::chatgpt::BASE
        ));
        "openai"
    } else {
        "deepseek-official"
    };
    rows.push_str(&format!(
        "- id: agent-default-model\n  config:\n    provider: {provider}\n    model: {model}\n"
    ));
    rows
}
#[cfg(test)]
#[test]
fn global_model_route_switches_dsh_without_relaxing_restrictions() {
    let deepseek = patch("deepseek-test", true, false);
    assert!(deepseek.contains("provider: deepseek-official\n    model: \"deepseek-test\""));
    assert!(!deepseek.contains("id: llm-pi-ai"));
    let chatgpt = patch("chatgpt-test", true, true);
    assert!(chatgpt.contains("provider: openai\n    model: \"chatgpt-test\""));
    assert!(chatgpt.contains("apiKeyEnv: STOCK_CHATGPT_ACCESS_TOKEN"));
    assert!(chatgpt.contains("id: tool-web\n  disabled: true"));
    assert!(chatgpt.contains("id: tool-bash\n  disabled: true"));
}

pub(super) fn execute(app: &AppHandle, work: Work) -> Result<String, String> {
    let chatgpt = work.base == crate::chatgpt::BASE;
    let key = tauri::async_runtime::block_on(crate::models::credential(&work.base, work.account))?;
    let root = app
        .path()
        .app_data_dir()
        .map_err(err)?
        .join("research-agent");
    let cwd = root.join("workspace");
    let home = root.join("home");
    fs::create_dir_all(&cwd).map_err(err)?;
    fs::create_dir_all(&home).map_err(err)?;
    let bin = crate::research_runtime::ready_launcher(&root)?;
    let config = root.join("research.patch.yml");
    let selection: Option<Vec<String>> = if work.id.is_empty() {
        None
    } else {
        app.state::<crate::storage::AppStorage>().with_db(|db| {
            let raw:Option<String>=db.connection.query_row("SELECT t.capabilities FROM research_tasks t JOIN research_runs r ON r.task_id=t.id WHERE r.id=?",[&work.id],|r|r.get(0)).map_err(err)?;
            raw.map(|s|serde_json::from_str::<Option<Vec<String>>>(&s).map_err(err)).transpose().map(Option::flatten)
        })?
    };
    super::usage::validate_selection(selection.as_deref())?;
    let (plugins, mcp_token) = crate::research_plugins::compose_selected(
        &root,
        work.private,
        work.id.is_empty(),
        selection.as_deref(),
        !chatgpt,
    )?;
    if !work.id.is_empty() {
        let meta = crate::research_plugins::usage_snapshot(
            &root,
            work.private,
            selection.as_deref(),
            !chatgpt,
        )?;
        app.state::<crate::storage::AppStorage>()
            .with_db(|db| super::usage::set_snapshot(&db.connection, &work.id, meta))?;
    }
    fs::write(
        &config,
        format!("{}{plugins}", patch(&work.model, work.private, chatgpt)),
    )
    .map_err(err)?;
    let mut command = Command::new(bin);
    command
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", &home)
        .env("DSH_HOME", home.join("dsh"))
        .env(
            if chatgpt {
                "STOCK_CHATGPT_ACCESS_TOKEN"
            } else {
                "DEEPSEEK_API_KEY"
            },
            key,
        )
        .current_dir(cwd)
        .arg("--profile")
        .arg("headless")
        .arg("--patch")
        .arg(config)
        .args([
            "--json",
            "--permission-mode",
            "read-only",
            "--approval-policy",
            "never",
            "-",
        ]);
    if let Some(token) = mcp_token {
        command.env("STOCK_MCP_TOKEN", token);
    }
    let prompt = if chatgpt && !work.id.is_empty() {
        format!("The built-in DeepSeek web search and fetch tools are unavailable with this model. Use only the information and authorized tools actually available. Explicitly disclose source and freshness limitations. Do not claim evidence was verified if you cannot verify it.\n\n{}", work.prompt)
    } else {
        work.prompt.clone()
    };
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(err)?;
    let output = child.stdout.take().unwrap();
    let handle = app.clone();
    let run = work.id.clone();
    let reader = thread::spawn(move || -> Result<String, String> {
        let mut stream = BufReader::new(output.take(4 * 1024 * 1024 + 1));
        let mut total = 0;
        let mut final_answer = None;
        loop {
            let mut line = Vec::new();
            let n = stream.read_until(b'\n', &mut line).map_err(err)?;
            if n == 0 {
                break;
            }
            total += n;
            if total > 4 * 1024 * 1024 || n > 1024 * 1024 {
                return Err("DSH event stream exceeded limit".into());
            }
            let event: serde_json::Value =
                serde_json::from_slice(&line).map_err(|_| "Invalid DSH event stream")?;
            if !run.is_empty()
                && matches!(
                    event["type"].as_str(),
                    Some("tool_call" | "tool_result" | "session" | "status" | "final")
                )
            {
                handle
                    .state::<crate::storage::AppStorage>()
                    .with_db(|db| super::usage::event(&db.connection, &run, &event))?;
            }
            if event["type"] == "final" {
                if chatgpt {
                    match event["reason"]["error"]["code"].as_str() {
                        Some("QUOTA" | "RATE_LIMIT") => return Err(
                            "ChatGPT usage or rate limit reached; check ChatGPT Settings → Usage"
                                .into(),
                        ),
                        Some("MISSING_CREDENTIAL" | "INVALID_CREDENTIAL") => {
                            return Err(
                                "ChatGPT authorization unavailable; reconnect in Settings → Models"
                                    .into(),
                            )
                        }
                        _ => {}
                    }
                }
                final_answer = Some(super::usage::final_text(&event)?);
            }
            // Discard thinking, text deltas, arguments and raw results immediately.
        }
        final_answer.ok_or("DSH returned no completed final event".into())
    });
    let input = child.stdin.take().unwrap().write_all(prompt.as_bytes());
    if let Err(e) = input {
        let _ = child.kill();
        let _ = child.wait();
        return Err(err(e));
    }
    *CHILD.lock().map_err(err)? = Some(child);
    let start = Instant::now();
    let timeout_seconds = if work.id.is_empty() {
        120
    } else {
        RESEARCH_TIMEOUT_SECS
    };
    loop {
        let active = if work.id.is_empty() {
            if let Some(id) = &work.draft_id {
                app.state::<crate::storage::AppStorage>().with_db(|db| {
                    db.connection
                        .query_row(
                            "SELECT status='running' FROM selection_condition_drafts WHERE id=?",
                            [id],
                            |r| r.get::<_, bool>(0),
                        )
                        .map_err(err)
                })
            } else {
                Ok(true)
            }
        } else {
            app.state::<crate::storage::AppStorage>().with_db(|db| {
                db.connection
                    .query_row(
                        "SELECT status='running' FROM research_runs WHERE id=?",
                        [&work.id],
                        |r| r.get::<_, bool>(0),
                    )
                    .map_err(err)
            })
        };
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
                if chatgpt {
                    return match reader.join() {
                        Ok(Err(error)) => Err(error),
                        _ => Err(format!(
                            "DSH exited with {status}; check ChatGPT model compatibility and usage"
                        )),
                    };
                }
                return Err(format!(
                    "DSH exited with {status}. Check model settings and network."
                ));
            }
            break;
        }
        if start.elapsed() >= Duration::from_secs(timeout_seconds) {
            shutdown();
            return Err(format!(
                "DSH request timeout after {timeout_seconds} seconds"
            ));
        }
        thread::sleep(Duration::from_millis(150));
    }
    let report = reader.join().map_err(|_| "DSH output reader failed")??;
    if report.len() > 512 * 1024 {
        return Err("DSH output exceeded limit".into());
    }
    Ok(report)
}
