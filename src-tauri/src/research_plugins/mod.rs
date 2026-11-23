//! App-owned opt-in registrations of modules shipped by the pinned official runtime.
use crate::research_runtime::{self, SUPPORTED_VERSION};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::Path,
    process::Command,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::AppHandle;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub const IDS: [&str; 4] = ["web", "mcp", "skills", "agents"];
fn packages(id: &str) -> Result<&'static [&'static str], String> {
    match id {
        "web" => Ok(&[
            "dsh-web",
            "dsh-web-deepseek-api",
            "dsh-web-fetch-http",
            "dsh-tool-web",
        ]),
        "mcp" => Ok(&["dsh-mcp-client", "dsh-mcp-resources"]),
        "skills" => Ok(&["dsh-skill", "dsh-skill-filesystem", "dsh-tool-skill"]),
        "agents" => Ok(&[
            "dsh-subagent",
            "dsh-subagent-spawn-in-process",
            "dsh-subagent-fork-in-process",
            "dsh-tool-subagent",
            "dsh-tool-subagent-control",
            "dsh-workflow",
            "dsh-workflow-ptc",
            "dsh-tool-workflow",
            "dsh-ptc-runtime-node",
        ]),
        _ => Err("Unknown official plugin".into()),
    }
}
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Registry {
    schema: u32,
    installed: BTreeMap<String, Registration>,
    mcp: Option<McpConfig>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Registration {
    version: String,
    enabled: bool,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct McpConfig {
    url: String,
    tools: Vec<String>,
    key_account: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveMcp {
    url: String,
    tools: Vec<String>,
    token: Option<String>,
    clear_token: bool,
}
impl Registry {
    pub(crate) fn active(&self, id: &str) -> bool {
        self.installed
            .get(id)
            .is_some_and(|r| r.enabled && r.version == SUPPORTED_VERSION)
    }
}
fn load(root: &Path) -> Result<Registry, String> {
    let path = root.join("plugins.json");
    if !path.exists() {
        return Ok(Registry {
            schema: 1,
            ..Default::default()
        });
    }
    let data = fs::read(path).map_err(err)?;
    if data.len() > 65536 {
        return Err("Plugin configuration exceeds limit".into());
    }
    let registry: Registry = serde_json::from_slice(&data)
        .map_err(|_| "Invalid plugin configuration; restore plugins.json from a valid copy")?;
    if registry.schema != 1 || registry.installed.keys().any(|id| packages(id).is_err()) {
        return Err("Unsupported plugin configuration".into());
    }
    if let Some(config) = &registry.mcp {
        validate_mcp(&config.url, &config.tools)?;
    }
    Ok(registry)
}
fn atomic(root: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    fs::create_dir_all(root).map_err(err)?;
    let temp = root.join(format!("{name}.tmp"));
    let mut file = fs::File::create(&temp).map_err(err)?;
    file.write_all(bytes).map_err(err)?;
    file.sync_all().map_err(err)?;
    drop(file);
    fs::rename(temp, root.join(name)).map_err(err)
}
fn save(root: &Path, value: &Registry) -> Result<(), String> {
    atomic(
        root,
        "plugins.json",
        &serde_json::to_vec(value).map_err(err)?,
    )
}
fn bundle(root: &Path) -> std::path::PathBuf {
    root.join(format!("runtime-{SUPPORTED_VERSION}.app"))
}
fn probe(root: &Path, ids: &[&str], mcp: Option<&McpConfig>) -> Result<Value, String> {
    research_runtime::ready_launcher(root)?;
    let mut names = Vec::new();
    for id in ids {
        names.extend_from_slice(packages(id)?);
    }
    atomic(root, "plugin-probe.cjs", include_bytes!("probe.cjs"))?;
    let resources = bundle(root).join("Contents/Resources");
    let mut command = Command::new(bundle(root).join("Contents/MacOS/DeepSeek Harness"));
    command.env_clear().env("PATH", "/usr/bin:/bin").env("ELECTRON_RUN_AS_NODE", "1")
        .env("HOME", root.join("home"))
        .env("STOCK_PLUGIN_REQUEST", json!({"packages":names,"version":SUPPORTED_VERSION,"mcp":mcp.map(|c| json!({"url":c.url}))}).to_string())
        .arg(root.join("plugin-probe.cjs")).arg(resources.join("app.asar/dsh/node_modules/@deepseek-ai"));
    if let Some(account) = mcp.and_then(|c| c.key_account.as_deref()) {
        command.env("STOCK_MCP_TOKEN", read_token(account)?);
    }
    let bytes = research_runtime::run(&mut command, Duration::from_secs(45)).map_err(|_| "Official module validation or MCP connection failed; check the runtime, endpoint and credentials".to_string())?;
    let result: Value = serde_json::from_slice(&bytes).map_err(err)?;
    if result.get("error").is_some() {
        return Err("Official module validation failed".into());
    }
    Ok(result)
}
fn entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("Stock Watch Copilot Pro", account).map_err(err)
}
fn read_token(account: &str) -> Result<String, String> {
    entry(account)?
        .get_password()
        .map_err(|_| "MCP credential unavailable; save the token again".into())
}
fn delete_token(account: &str) -> Result<(), String> {
    match entry(account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("Could not remove old MCP credential from Keychain".into()),
    }
}
fn validate_mcp(url: &str, tools: &[String]) -> Result<(), String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| "Invalid MCP URL")?;
    let host = parsed.host_str().unwrap_or("");
    if url.len() > 2048
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || parsed.query().is_some()
        || host.is_empty()
        || !(parsed.scheme() == "https"
            || (parsed.scheme() == "http" && matches!(host, "localhost" | "127.0.0.1" | "[::1]")))
    {
        return Err("Use an HTTPS MCP endpoint, or HTTP on localhost; credentials, query strings and fragments are not allowed".into());
    }
    if tools.is_empty()
        || tools.len() > 64
        || tools.iter().any(|t| {
            t.is_empty()
                || t.len() > 100
                || !t
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
        })
    {
        return Err(
            "Specify 1–64 explicit MCP tool names (letters, numbers, underscores or hyphens)"
                .into(),
        );
    }
    Ok(())
}
#[tauri::command]
pub fn research_plugins_status(app: AppHandle) -> Result<Value, String> {
    let root = research_runtime::root(&app)?;
    let state = load(&root)?;
    let runtime = research_runtime::get_research_runtime_status(app)?;
    Ok(json!({"runtime":runtime,"plugins":IDS.iter().map(|id| {
        let r=state.installed.get(*id);
        json!({"id":id,"installedVersion":r.map(|r|&r.version),"enabled":state.active(id),"compatible":r.is_none_or(|r|r.version==SUPPORTED_VERSION),"packages":packages(id).unwrap()})
    }).collect::<Vec<_>>(),"mcp":state.mcp.as_ref().map(|c| json!({"url":c.url,"tools":c.tools,"tokenConfigured":c.key_account.is_some()}))}))
}
#[tauri::command]
pub async fn research_plugin_action(
    app: AppHandle,
    id: String,
    action: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        packages(&id)?;
        let root = research_runtime::root(&app)?;
        let _guard = research_runtime::execution_guard(&root)?;
        let mut state = load(&root)?;
        let mut removed_token = None;
        match action.as_str() {
            "install" => {
                probe(&root, &[&id], None)?;
                if id == "skills" {
                    prepare_skill(&root)?;
                }
                state.installed.insert(
                    id.clone(),
                    Registration {
                        version: SUPPORTED_VERSION.into(),
                        enabled: true,
                    },
                );
            }
            "enable" | "disable" => {
                if action == "enable" {
                    probe(&root, &[&id], None)?;
                }
                let r = state
                    .installed
                    .get_mut(&id)
                    .ok_or("Plugin is not installed")?;
                if r.version != SUPPORTED_VERSION {
                    return Err("Reinstall the plugin for the current DSH version".into());
                }
                r.enabled = action == "enable";
            }
            "uninstall" => {
                state.installed.remove(&id);
                if id == "mcp" {
                    removed_token = state.mcp.take().and_then(|c| c.key_account);
                }
            }
            _ => return Err("Unknown plugin action".into()),
        }
        save(&root, &state)?;
        if let Some(account) = removed_token {
            delete_token(&account)?;
        }
        Ok(())
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub async fn research_mcp_save(app: AppHandle, request: SaveMcp) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_mcp(&request.url, &request.tools)?;
        let root = research_runtime::root(&app)?;
        let _guard = research_runtime::execution_guard(&root)?;
        let mut state = load(&root)?;
        if !state.active("mcp") {
            return Err("Install and enable MCP Client first".into());
        }
        let old = state.mcp.as_ref().and_then(|c| c.key_account.clone());
        let token = request.token.filter(|s| !s.is_empty());
        if old.is_some()
            && token.is_none()
            && !request.clear_token
            && state.mcp.as_ref().is_some_and(|c| c.url != request.url)
        {
            return Err("Re-enter or remove the saved token when changing the MCP endpoint".into());
        }
        if token
            .as_ref()
            .is_some_and(|s| s.len() > 4096 || s.contains(['\n', '\r']))
        {
            return Err("Invalid MCP token".into());
        }
        let account = if token.is_some() {
            Some(format!(
                "research-mcp-{}",
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map_err(err)?
                    .as_nanos()
            ))
        } else if request.clear_token {
            None
        } else {
            old.clone()
        };
        if let (Some(account), Some(token)) = (&account, &token) {
            entry(account)?
                .set_password(token)
                .map_err(|_| "Could not save MCP token to Keychain")?;
        }
        let changed = account != old;
        let config = McpConfig {
            url: request.url,
            tools: request.tools,
            key_account: account.clone(),
        };
        let result = (|| {
            let report = probe(&root, &["mcp"], Some(&config))?;
            let found = report["tools"]
                .as_array()
                .ok_or("MCP returned no tool catalog")?;
            if config.tools.iter().any(|t| !found.contains(&json!(t))) {
                return Err("An allowed tool was not found on this MCP server".into());
            }
            state.mcp = Some(config);
            save(&root, &state)
        })();
        if result.is_err() && changed {
            if let Some(account) = &account {
                let _ = delete_token(account);
            }
        }
        result?;
        if changed {
            if let Some(old) = old {
                delete_token(&old)?;
            }
        }
        Ok(())
    })
    .await
    .map_err(err)?
}
fn prepare_skill(root: &Path) -> Result<(), String> {
    atomic(
        &root.join("plugins/skills/stock-research"),
        "SKILL.md",
        include_bytes!("stock-research.md"),
    )
}

/// Called with the runtime lock held. Never load third-party tools for private-data runs or scheduling drafts.
#[cfg(test)]
pub(crate) fn compose(
    root: &Path,
    private: bool,
    draft: bool,
) -> Result<(String, Option<String>), String> {
    compose_selected(root, private, draft, None, true)
}
pub(crate) fn compose_selected(
    root: &Path,
    private: bool,
    draft: bool,
    selection: Option<&[String]>,
    web_supported: bool,
) -> Result<(String, Option<String>), String> {
    let state = load(root)?;
    let active =
        |id| !draft && state.active(id) && selection.is_none_or(|ids| ids.iter().any(|v| v == id));
    let mut patch = String::new();
    let mut allowed = Vec::<String>::new();
    let mut toggle = |id: &str, on: bool| {
        patch.push_str(&format!("- id: {id}\n  disabled: {}\n", !on));
    };
    let web = active("web") && !private && web_supported;
    toggle("tool-web", web);
    if web {
        allowed.extend(["web_search".into(), "web_fetch".into()]);
    }
    let skills = active("skills");
    toggle("skill-filesystem", skills);
    toggle("tool-skill", skills);
    let agents = active("agents");
    for id in [
        "tool-subagent",
        "tool-subagent-fork",
        "tool-subagent-control",
        "tool-workflow",
    ] {
        toggle(id, agents);
    }
    if skills {
        prepare_skill(root)?;
        patch.push_str(&format!("- id: skill-filesystem\n  disabled: false\n  config:\n    includeDefaultRoots: false\n    watch: false\n    customSkillDirs: [{}]\n",json!(root.join("plugins/skills").to_string_lossy())));
        allowed.push("skill".into());
    }
    if agents {
        patch.push_str("- id: subagent\n  config:\n    maxDepth: 1\n    maxActiveSubagents: 2\n- id: workflow-ptc\n  config:\n    provider: spawn\n    maxConcurrentAgents: 2\n    maxTotalAgents: 6\n    maxItemsPerCall: 32\n");
        allowed
            .extend(["subagent", "subagent_fork", "send_message", "workflow"].map(str::to_string));
    }
    let mut token = None;
    let mut mcp_tools = Vec::<String>::new();
    if active("mcp") && !private {
        if let Some(config) = &state.mcp {
            token = config.key_account.as_deref().map(read_token).transpose()?;
            let headers = if token.is_some() {
                "        headers:\n          Authorization: !!js '`Bearer ${process.env.STOCK_MCP_TOKEN}`'\n"
            } else {
                ""
            };
            patch.push_str(&format!("- insert:\n    - id: research-mcp\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        serverName: stock\n        transport: streamable-http\n        url: {}\n        startupTimeoutMs: 15000\n        toolCallTimeoutMs: 30000\n        closeTimeoutMs: 2000\n        failOnStartupError: true\n",json!(config.url)));
            // An insert's configuration is indented two levels beneath its row.
            patch.push_str(headers);
            mcp_tools = config
                .tools
                .iter()
                .map(|t| format!("mcp__stock__{t}"))
                .collect();
            allowed.extend(mcp_tools.clone());
        }
    }
    atomic(
        root,
        "research-tool-policy.mjs",
        include_bytes!("policy.mjs"),
    )?;
    patch.push_str(&format!("- insert: [{}]\n- id: headless-runner\n  inject: [headlessStartup, stockResearchPolicy]\n",json!({"id":"research-tool-policy","name":root.join("research-tool-policy.mjs").to_string_lossy(),"config":{"allowed":allowed,"mcpTools":mcp_tools}})));
    Ok((patch, token))
}

pub(crate) fn usage_snapshot(
    root: &Path,
    private: bool,
    selection: Option<&[String]>,
    web_supported: bool,
) -> Result<Value, String> {
    let state = load(root)?;
    Ok(
        json!({"runtimeVersion":SUPPORTED_VERSION,"plugins":IDS.iter().map(|id| {
 let requested=selection.is_none_or(|s| s.iter().any(|v|v==id));
 let available=state.active(id) && (*id!="mcp" || state.mcp.is_some()) && (*id!="web" || web_supported);
 let blocked=private && matches!(*id,"web"|"mcp");
 json!({"id":id,"version":state.installed.get(*id).map(|r|&r.version),"requested":requested,"available":available,"allowed":requested && available && !blocked,"privateBlocked":blocked})
 }).collect::<Vec<_>>() }),
    )
}

pub(crate) fn web_requested(
    root: &Path,
    private: bool,
    draft: bool,
    selection: Option<&[String]>,
) -> Result<bool, String> {
    Ok(!private
        && !draft
        && selection.is_none_or(|ids| ids.iter().any(|id| id == "web"))
        && load(root)?.active("web"))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn root() -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!(
            "stock-plugins-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&p).unwrap();
        p
    }
    #[test]
    fn run_selection_limits_installed_modules_and_records_the_difference() {
        let p = root();
        let mut state = load(&p).unwrap();
        for id in IDS {
            state.installed.insert(
                id.into(),
                Registration {
                    version: SUPPORTED_VERSION.into(),
                    enabled: true,
                },
            );
        }
        save(&p, &state).unwrap();
        let chosen = vec!["skills".to_string()];
        let (patch, _) = compose_selected(&p, false, false, Some(&chosen), true).unwrap();
        assert!(patch.contains("id: tool-web\n  disabled: true"));
        assert!(!patch.contains("maxActiveSubagents"));
        let meta = usage_snapshot(&p, false, Some(&chosen), true).unwrap();
        assert_eq!(meta["plugins"][0]["requested"], false);
        assert_eq!(meta["plugins"][2]["allowed"], true);
        assert!(web_requested(&p, false, false, None).unwrap());
        assert!(!web_requested(&p, true, false, None).unwrap());
        assert!(!web_requested(&p, false, true, None).unwrap());
        assert!(!web_requested(&p, false, false, Some(&chosen)).unwrap());
        fs::remove_dir_all(p).unwrap();
    }
    #[test]
    fn defaults_are_uninstalled_and_external_tools_are_not_enabled() {
        let p = root();
        assert!(load(&p).unwrap().installed.is_empty());
        assert!(!web_requested(&p, false, false, None).unwrap());
        let (patch, token) = compose(&p, false, false).unwrap();
        assert!(token.is_none());
        assert!(patch.contains("id: tool-web\n  disabled: true"));
        assert!(!patch.contains("name: '@deepseek-ai/dsh-mcp-client'"));
        assert!(patch.contains("\"allowed\":[]"));
        fs::remove_dir_all(p).unwrap();
    }
    #[test]
    fn private_runs_and_drafts_cannot_call_external_tools() {
        let p = root();
        let mut state = load(&p).unwrap();
        for id in IDS {
            state.installed.insert(
                id.into(),
                Registration {
                    version: SUPPORTED_VERSION.into(),
                    enabled: true,
                },
            );
        }
        state.mcp = Some(McpConfig {
            url: "https://example.com/mcp".into(),
            tools: vec!["search".into()],
            key_account: None,
        });
        save(&p, &state).unwrap();
        let (public, _) = compose(&p, false, false).unwrap();
        assert!(public.contains("mcp__stock__search"));
        assert!(public.contains("web_search"));
        assert!(public.contains("includeDefaultRoots: false"));
        let (private, _) = compose(&p, true, false).unwrap();
        assert!(!private.contains("mcp__stock__"));
        assert!(!private.contains("web_search"));
        assert!(private.contains("maxActiveSubagents: 2"));
        let (draft, _) = compose(&p, true, true).unwrap();
        assert!(draft.contains("\"allowed\":[]"));
        assert!(!draft.contains("maxActiveSubagents"));
        fs::remove_dir_all(p).unwrap();
    }
    #[test]
    fn mismatched_registrations_stay_inactive_and_corruption_is_not_silenced() {
        let p = root();
        let mut state = load(&p).unwrap();
        state.installed.insert(
            "web".into(),
            Registration {
                version: "0.2.1".into(),
                enabled: true,
            },
        );
        save(&p, &state).unwrap();
        assert!(!load(&p).unwrap().active("web"));
        atomic(&p, "plugins.json", b"bad").unwrap();
        assert!(load(&p).is_err());
        fs::remove_dir_all(p).unwrap();
    }
    #[test]
    fn endpoint_and_tool_validation_prevents_configuration_injection() {
        for url in ["https://api.example.com/mcp", "http://127.0.0.1:4000/mcp"] {
            assert!(validate_mcp(url, &["get_quote".into()]).is_ok());
        }
        for url in [
            "file:///tmp/a",
            "http://example.com/mcp",
            "https://user:secret@example.com",
            "https://example.com?key=secret",
        ] {
            assert!(validate_mcp(url, &["search".into()]).is_err());
        }
        assert!(validate_mcp("https://example.com", &[]).is_err());
        assert!(validate_mcp("https://example.com", &["x\n- insert:".into()]).is_err());
        assert!(packages("../../bad").is_err());
    }
    #[test]
    #[ignore = "requires STOCK_DSH_TEST_RUNTIME_ROOT pointing to the official installed runtime root"]
    fn installed_dsh_loads_generated_registration_and_enforces_policy() {
        let installed = std::path::PathBuf::from(
            std::env::var("STOCK_DSH_TEST_RUNTIME_ROOT").expect("set runtime root"),
        );
        let p = root();
        let mut state = load(&p).unwrap();
        for id in ["web", "skills", "agents"] {
            state.installed.insert(
                id.into(),
                Registration {
                    version: SUPPORTED_VERSION.into(),
                    enabled: true,
                },
            );
        }
        save(&p, &state).unwrap();
        let (patch, _) = compose(&p, false, false).unwrap();
        atomic(&p,"smoke.mjs",br#"
export const name='stock-smoke';
export const inject=['tools','skills','subagents','workflowEngine','stockResearchPolicy'];
export async function apply(ctx) {
  setTimeout(async () => {
    try {
      const names=ctx.tools.definitions().map(t=>t.name);
      for(const n of ['web_search','web_fetch','skill','subagent','subagent_fork','workflow']) if(!names.includes(n)) throw Error('Missing tool '+n);
      if(!ctx.tools.checkGuards({name:'bash'})) throw Error('Shell was not blocked');
      if(!ctx.tools.checkGuards({name:'mcp__stock__delete'})) throw Error('Unapproved MCP tool was not blocked');
      if(ctx.tools.checkGuards({name:'web_fetch'})) throw Error('Enabled web tool was blocked');
      console.log('STOCK_PLUGIN_SMOKE_OK');process.exit(0);
    } catch(e) { console.error(e);process.exit(1); }
  },1500);
}
"#).unwrap();
        let patch = format!(
            "{patch}- id: headless-runner\n  disabled: true\n- insert: [{}]\n",
            json!({"name":p.join("smoke.mjs").to_string_lossy()})
        );
        atomic(&p, "smoke.yml", patch.as_bytes()).unwrap();
        let mut command = Command::new(installed.join(format!(
            "runtime-{SUPPORTED_VERSION}.app/Contents/Resources/runtime/cli/bin/dsh"
        )));
        command
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .env("HOME", &p)
            .env("DSH_HOME", p.join("dsh"))
            .current_dir(&p)
            .args(["--profile", "headless", "--patch"])
            .arg(p.join("smoke.yml"))
            .arg("isolated plugin validation");
        let result = research_runtime::run(&mut command, Duration::from_secs(30));
        assert!(
            result
                .as_ref()
                .is_ok_and(|data| String::from_utf8_lossy(data).contains("STOCK_PLUGIN_SMOKE_OK")),
            "{result:?}; fixture {}",
            p.display()
        );
        fs::remove_dir_all(p).unwrap();
    }
}
