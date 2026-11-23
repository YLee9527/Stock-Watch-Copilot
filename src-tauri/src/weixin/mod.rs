//! App-owned personal WeChat channel. Never loads a second agent or executes message text as code.
mod api;
mod commands;
pub(crate) mod notifications;
mod summary;
#[cfg(test)]
mod tests;
use crate::storage::AppStorage;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
#[derive(Clone, Serialize, Deserialize)]
struct Credential {
    token: String,
    base: String,
    owner: String,
    bot: String,
    context: String,
}
#[derive(Default)]
struct Session {
    credential: Option<Credential>,
    qr: Option<(String, String, i64)>,
    epoch: u64,
}
pub struct WeixinState {
    session: Mutex<Session>,
    account: String,
}
fn entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("Stock Watch Copilot Pro", account)
        .map_err(|_| "WeChat Keychain unavailable".into())
}
fn save_credential(account: &str, c: &Credential) -> Result<(), String> {
    entry(account)?
        .set_password(&serde_json::to_string(c).map_err(err)?)
        .map_err(|_| "Could not save WeChat credentials in Keychain".into())
}
fn read_credential(account: &str) -> Result<Option<Credential>, String> {
    match entry(account)?.get_password() {
        Ok(raw) => serde_json::from_str(&raw)
            .map(Some)
            .map_err(|_| "Invalid WeChat credential; disconnect and reconnect".into()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("WeChat Keychain locked or unavailable".into()),
    }
}
pub(crate) fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch(include_str!("schema.sql")).map_err(err)?;
    notifications::initialize(db)?;
    db.execute("UPDATE research_tasks SET delivery_json=json_object('success',json(CASE WHEN (SELECT results FROM weixin_config)=1 THEN 'true' ELSE 'false' END),'failure',json(CASE WHEN (SELECT results FROM weixin_config)=1 THEN 'true' ELSE 'false' END),'content','summary') WHERE schedule_json IS NOT NULL AND delivery_json IS NULL",[]).map_err(err)?;
    db.execute("UPDATE research_runs SET delivery_json=(SELECT delivery_json FROM research_tasks t WHERE t.id=research_runs.task_id) WHERE status IN ('queued','running') AND delivery_json IS NULL",[]).map_err(err)?;
    db.execute("UPDATE weixin_outbox SET status='unknown',error='Delivery interrupted; not retried to avoid duplicates' WHERE status='sending'",[]).map_err(err)?;
    Ok(())
}
pub(crate) fn after_restore(db: &Connection) -> Result<(), String> {
    db.execute_batch("UPDATE weixin_notification_settings SET settings='{}',revision=revision+1,states='[]',state_revision=state_revision+1; DELETE FROM weixin_drafts; DELETE FROM weixin_runs; UPDATE weixin_outbox SET status='cancelled' WHERE status='pending'; UPDATE weixin_config SET enabled=0,commands=0,results=0,error='Backup restored; re-enable the channel before using it';INSERT OR IGNORE INTO weixin_outbox(id,body,status,created) SELECT 'result-'||id,'','suppressed',unixepoch() FROM research_runs WHERE status IN ('completed','failed');").map_err(err)
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    connected: bool,
    enabled: bool,
    results: bool,
    commands: bool,
    conversation_ready: bool,
    error: String,
    failed_messages: i64,
}
#[tauri::command]
pub fn weixin_status(
    storage: State<'_, AppStorage>,
    state: State<'_, WeixinState>,
) -> Result<Status, String> {
    let guard = state.session.lock().map_err(err)?;
    storage.with_db(|db|db.connection.query_row("SELECT enabled,results,commands,error,(SELECT count(*) FROM weixin_outbox WHERE status IN ('failed','unknown')) FROM weixin_config WHERE id=1",[],|r|Ok(Status{connected:guard.credential.is_some(),enabled:r.get(0)?,results:r.get(1)?,commands:r.get(2)?,conversation_ready:guard.credential.as_ref().is_some_and(|c|!c.context.is_empty()),error:r.get(3)?,failed_messages:r.get(4)?})).map_err(err))
}
#[tauri::command]
pub async fn weixin_login_start(state: State<'_, WeixinState>) -> Result<Value, String> {
    let epoch = {
        let mut g = state.session.lock().map_err(err)?;
        if g.credential.is_some() {
            return Err("Disconnect the current WeChat account first".into());
        }
        g.epoch += 1;
        g.qr = None;
        g.epoch
    };
    let v = api::request(
        &api::client()?,
        api::ORIGIN,
        "get_bot_qrcode",
        None,
        Some(json!({"local_token_list":[]})),
        &[("bot_type", "3")],
    )
    .await?;
    let qr = v["qrcode"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() < 8192)
        .ok_or("WeChat did not return a QR login session")?;
    let content = v["qrcode_img_content"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() < 8192)
        .ok_or("WeChat did not return QR content")?;
    let mut g = state.session.lock().map_err(err)?;
    if g.epoch != epoch {
        return Err("WeChat login was cancelled".into());
    }
    g.qr = Some((qr.into(), api::ORIGIN.into(), now() + 240));
    Ok(json!({"content":content,"expiresIn":240}))
}
#[tauri::command]
pub async fn weixin_login_poll(
    storage: State<'_, AppStorage>,
    state: State<'_, WeixinState>,
    verify_code: Option<String>,
) -> Result<Value, String> {
    let (qr, base, epoch) = {
        let g = state.session.lock().map_err(err)?;
        let (q, b, expires) = g.qr.as_ref().ok_or("Start a new WeChat login")?;
        if *expires < now() {
            return Err("QR code expired; start again".into());
        }
        (q.clone(), b.clone(), g.epoch)
    };
    let mut query = vec![("qrcode", qr.as_str())];
    if let Some(code) = verify_code.as_deref().filter(|s| !s.is_empty()) {
        if code.len() > 12 || !code.bytes().all(|b| b.is_ascii_digit()) {
            return Err("Enter the verification digits shown in WeChat".into());
        }
        query.push(("verify_code", code));
    }
    let v = api::request(
        &api::client()?,
        &base,
        "get_qrcode_status",
        None,
        None,
        &query,
    )
    .await?;
    let mut g = state.session.lock().map_err(err)?;
    if g.epoch != epoch || g.qr.is_none() {
        return Err("WeChat login was cancelled".into());
    }
    let status = v["status"].as_str().ok_or("Invalid WeChat login status")?;
    if status == "scaned_but_redirect" {
        let host = v["redirect_host"]
            .as_str()
            .ok_or("Missing WeChat login redirect")?;
        let base = api::origin(&format!("https://{host}"))?;
        if let Some(q) = g.qr.as_mut() {
            q.1 = base;
        }
        return Ok(json!({"status":"wait"}));
    }
    if status == "confirmed" {
        let field = |key: &str| {
            v[key]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() < 8192)
                .map(str::to_string)
                .ok_or_else(|| format!("WeChat login missing {key}"))
        };
        let credential = Credential {
            token: field("bot_token")?,
            base: api::origin(v["baseurl"].as_str().unwrap_or(api::ORIGIN))?,
            owner: field("ilink_user_id")?,
            bot: field("ilink_bot_id")?,
            context: String::new(),
        };
        save_credential(&state.account, &credential)?;
        storage.with_db(|db| {db.connection.execute_batch("DELETE FROM weixin_inbox;DELETE FROM weixin_drafts;DELETE FROM weixin_runs;UPDATE weixin_outbox SET status='cancelled' WHERE status='pending';UPDATE weixin_config SET enabled=1,results=0,commands=0,results_since=0,cursor='',error='';").map_err(err)})?;
        g.credential = Some(credential);
        g.qr = None;
        g.epoch += 1;
    } else if matches!(
        status,
        "expired" | "binded_redirect" | "verify_code_blocked"
    ) {
        g.qr = None;
    } else if !matches!(
        status,
        "wait" | "scaned" | "need_verifycode" | "confirmed_but_need_verifycode"
    ) {
        return Err("This WeChat login step is not supported; restart QR login".into());
    }
    Ok(json!({"status":status}))
}
#[tauri::command]
pub fn weixin_configure(
    storage: State<'_, AppStorage>,
    state: State<'_, WeixinState>,
    enabled: bool,
    commands: bool,
) -> Result<(), String> {
    let mut g = state.session.lock().map_err(err)?;
    if enabled && g.credential.is_none() {
        return Err("Connect WeChat first".into());
    }
    storage.with_db(|db| {
        let tx = db.connection.transaction().map_err(err)?;
        tx.execute(
            "UPDATE weixin_config SET enabled=?1,commands=?2,error=''",
            params![enabled, commands],
        )
        .map_err(err)?;
        if !enabled {
            tx.execute(
                "UPDATE weixin_outbox SET status='cancelled' WHERE status='pending'",
                [],
            )
            .map_err(err)?;
        }

        if !commands {
            tx.execute("DELETE FROM weixin_drafts", []).map_err(err)?;
        }
        tx.commit().map_err(err)
    })?;
    g.epoch += 1;
    Ok(())
}
#[tauri::command]
pub fn weixin_disconnect(
    storage: State<'_, AppStorage>,
    state: State<'_, WeixinState>,
) -> Result<(), String> {
    let mut g = state.session.lock().map_err(err)?;
    match entry(&state.account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(_) => return Err("Could not remove WeChat credential from Keychain".into()),
    }
    storage.with_db(|db| {db.connection.execute("UPDATE weixin_notification_settings SET settings='{}',revision=revision+1,states='[]',state_revision=state_revision+1",[]).map_err(err)?;Ok(())})?;
    g.credential = None;
    g.qr = None;
    g.epoch += 1;
    storage.with_db(|db| reset_connection(&db.connection))
}
fn reset_connection(db: &Connection) -> Result<(), String> {
    let tx = db.unchecked_transaction().map_err(err)?;
    tx.execute_batch("UPDATE weixin_config SET enabled=0,results=0,commands=0,cursor='',error='';DELETE FROM weixin_inbox;DELETE FROM weixin_drafts;DELETE FROM weixin_runs;
        DELETE FROM weixin_outbox WHERE id NOT GLOB 'result-*';
        UPDATE weixin_outbox SET body='',error='',status=CASE status WHEN 'pending' THEN 'cancelled' WHEN 'sending' THEN 'unknown' ELSE status END;").map_err(err)?;
    tx.commit().map_err(err)
}
#[tauri::command]
pub fn weixin_test(
    storage: State<'_, AppStorage>,
    state: State<'_, WeixinState>,
) -> Result<(), String> {
    let g = state.session.lock().map_err(err)?;
    if !g.credential.as_ref().is_some_and(|c| !c.context.is_empty()) {
        return Err("Send a text message to the bot in WeChat first".into());
    }
    storage.with_db(|db| {
        let enabled: bool = db
            .connection
            .query_row("SELECT enabled FROM weixin_config", [], |r| r.get(0))
            .map_err(err)?;
        if !enabled {
            return Err("Enable the WeChat channel first".into());
        }
        let id: String = db
            .connection
            .query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
            .map_err(err)?;
        enqueue(
            &db.connection,
            &id,
            "微信通信测试：连接正常。此消息未调用模型。",
        )
    })
}
fn enqueue(db: &Connection, id: &str, text: &str) -> Result<(), String> {
    let text: String = text.chars().take(1800).collect();
    db.execute(
        "INSERT OR IGNORE INTO weixin_outbox(id,body,created) VALUES(?1,?2,?3)",
        params![id, text, now()],
    )
    .map_err(err)?;
    Ok(())
}
fn ingest(db: &Connection, v: &Value, c: &Credential, commands: bool) -> Result<(), String> {
    if v["msgs"].as_array().is_some_and(|m| m.len() > 100) {
        return Err("WeChat batch exceeds 100 messages".into());
    }
    let tx = db.unchecked_transaction().map_err(err)?;
    if let Some(messages) = v["msgs"].as_array() {
        for m in messages {
            if m["from_user_id"] != c.owner
                || m["message_type"] != 1
                || m["message_state"] != 2
                || m["group_id"].as_str().is_some_and(|s| !s.is_empty())
            {
                continue;
            }
            let Some(id) = m["message_id"]
                .as_str()
                .map(str::to_owned)
                .or_else(|| m["message_id"].as_u64().map(|n| n.to_string()))
            else {
                continue;
            };
            if tx
                .execute(
                    "INSERT OR IGNORE INTO weixin_inbox(id,created) VALUES(?1,?2)",
                    params![id, now()],
                )
                .map_err(err)?
                == 0
            {
                continue;
            }
            let text = m["item_list"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|i| i["type"] == 1)
                .filter_map(|i| i["text_item"]["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n");
            tx.execute_batch("SAVEPOINT weixin_command").map_err(err)?;
            let response = if text.chars().count() > 4200 {
                Err("消息过长，请限制在 4000 字以内。".into())
            } else {
                commands::handle(&tx, &text, commands)
            };
            let reply = match response {
                Ok(r) => r,
                Err(e) => {
                    tx.execute_batch("ROLLBACK TO weixin_command")
                        .map_err(err)?;
                    e
                }
            };
            tx.execute_batch("RELEASE weixin_command").map_err(err)?;
            enqueue(&tx, &format!("reply-{id}"), &reply)?;
        }
    }
    if let Some(cursor) = v["get_updates_buf"].as_str() {
        tx.execute("UPDATE weixin_config SET cursor=?", [cursor])
            .map_err(err)?;
    }
    tx.execute("DELETE FROM weixin_drafts WHERE expires<?", [now()])
        .map_err(err)?;
    tx.commit().map_err(err)
}
#[derive(Default)]
struct SummaryPlan {
    enabled: bool,
    busy: bool,
    finished: Option<(String, Option<String>)>,
    next: Option<summary::Candidate>,
}

fn collect_results(db: &Connection, summaries: &mut SummaryPlan) -> Result<(), String> {
    let (default_send, since): (bool, i64) = db
        .query_row("SELECT results,results_since FROM weixin_config", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(err)?;
    let mut s=db.prepare("SELECT r.id,t.id,t.stock_name,r.status,r.report,t.scope,r.delivery_json,r.delivery_decision,r.task_mode,t.language FROM research_runs r JOIN research_tasks t ON t.id=r.task_id WHERE r.status IN ('completed','failed') AND (r.automatic=1 OR r.notify_on_finish=1 OR EXISTS(SELECT 1 FROM weixin_runs w WHERE w.run=r.id)) AND (r.delivery_json IS NOT NULL OR (?1=1 AND r.created>=?2 AND EXISTS(SELECT 1 FROM weixin_runs w WHERE w.run=r.id))) AND NOT EXISTS(SELECT 1 FROM weixin_outbox o WHERE o.id='result-'||r.id) ORDER BY r.created,r.rowid LIMIT 10").map_err(err)?;
    let rows = s
        .query_map(params![default_send, since], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, bool>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, String>(9)?,
            ))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    for (run, task, name, status, report, scope, delivery, decision, task_mode, language) in rows {
        let scope: crate::research::context::Scope = serde_json::from_str(&scope).map_err(err)?;
        let d = delivery
            .map(|s| {
                serde_json::from_str::<crate::research::task_targets::Delivery>(&s).map_err(err)
            })
            .transpose()?
            .unwrap_or(crate::research::task_targets::Delivery {
                success: default_send,
                failure: default_send,
                content: "summary".into(),
            });
        d.validate()?;
        let id = format!("result-{run}");
        let suppressed = scope.private()
            || (status == "completed" && (!d.success || !decision))
            || (status == "failed" && !d.failure);
        let mut local_summary = None;
        if summaries.enabled
            && !suppressed
            && status == "completed"
            && task_mode != "snapshot"
            && d.content == "summary"
        {
            if let Some((_, content)) = summaries.finished.as_ref().filter(|(id, _)| id == &run) {
                local_summary = content.as_deref();
            } else {
                if !summaries.busy && summaries.next.is_none() {
                    summaries.next = Some(summary::Candidate {
                        run,
                        report,
                        language,
                    });
                }
                continue;
            }
        }
        let tx = db.unchecked_transaction().map_err(err)?;
        if suppressed {
            tx.execute("INSERT OR IGNORE INTO weixin_outbox(id,body,status,created) VALUES(?1,'','suppressed',?2)",params![id,now()]).map_err(err)?;
        } else {
            let body = if let Some(content) = local_summary {
                format!("{name} 任务已完成\n任务：{task}\n\n{content}\n\n模型摘要，完整报告请在 Agent 工作台查看。")
            } else if status == "completed" {
                let limit = if d.content == "full" { 32000 } else { 1400 };
                let content: String = report.chars().take(limit).collect();
                let footer = if report.chars().count() > limit {
                    "内容已截取，完整报告请在 Agent 工作台查看。"
                } else {
                    "可在 Agent 工作台继续追问。"
                };
                format!("{name} 任务已完成\n任务：{task}\n\n{content}\n\n{footer}")
            } else {
                format!("{name} 任务未完成\n任务：{task}\n请在应用任务管理中查看失败原因。")
            };
            let chars: Vec<_> = body.chars().collect();
            let parts = chars.chunks(1650).collect::<Vec<_>>();
            for (index, chunk) in parts.iter().enumerate() {
                let part_id = if index == 0 {
                    id.clone()
                } else {
                    format!("{id}-{}", index + 1)
                };
                enqueue(
                    &tx,
                    &part_id,
                    &format!(
                        "{}{}",
                        if parts.len() > 1 {
                            format!("[{}/{}]\n", index + 1, parts.len())
                        } else {
                            String::new()
                        },
                        chunk.iter().collect::<String>()
                    ),
                )?;
            }
        }
        tx.commit().map_err(err)?;
    }
    Ok(())
}
fn prepare_outbound(
    db: &Connection,
    conversation_ready: bool,
    summaries: &mut SummaryPlan,
) -> Result<Option<(String, String)>, String> {
    collect_results(db, summaries)?;
    if !conversation_ready {
        return Ok(None);
    }
    notifications::collect_technical(db)?;
    db.execute("UPDATE weixin_outbox SET status='expired' WHERE status='pending' AND expires IS NOT NULL AND expires<=unixepoch()",[]).map_err(err)?;
    let item: Option<(String, String)> = db.query_row("SELECT id,body FROM weixin_outbox WHERE status='pending' ORDER BY priority DESC,created,rowid LIMIT 1",[],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(err)?;
    if let Some((id, _)) = &item {
        db.execute("UPDATE weixin_outbox SET status='sending' WHERE id=?", [id])
            .map_err(err)?;
    }
    Ok(item)
}
pub fn start(app: AppHandle) {
    let account = format!("weixin-{}", app.config().identifier);
    app.manage(WeixinState {
        session: Mutex::new(Session::default()),
        account,
    });
    tauri::async_runtime::spawn(async move {
        let state = app.state::<WeixinState>();
        let storage = app.state::<AppStorage>();
        // Keychain reads happen away from app startup and never expose credentials to the webview.
        match read_credential(&state.account) {
            Ok(c) => {
                if let Ok(mut g) = state.session.lock() {
                    g.credential = c;
                }
            }
            Err(e) => {
                let _ = storage.with_db(|db| {
                    db.connection
                        .execute("UPDATE weixin_config SET error=?", [e])
                        .map_err(err)
                });
            }
        }
        let client = match api::client() {
            Ok(c) => c,
            Err(_) => return,
        };
        let mut summaries = summary::Worker::default();
        loop {
            if let Err(error) = tick(&app, &client, &mut summaries).await {
                let _ = storage.with_db(|db| {
                    db.connection
                        .execute("UPDATE weixin_config SET error=?", [error])
                        .map_err(err)
                });
                tokio::time::sleep(std::time::Duration::from_secs(10)).await;
            }
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        }
    });
}
async fn tick(
    app: &AppHandle,
    client: &reqwest::Client,
    worker: &mut summary::Worker,
) -> Result<(), String> {
    let state = app.state::<WeixinState>();
    let storage = app.state::<AppStorage>();
    let snapshot = {
        let g = state.session.lock().map_err(err)?;
        g.credential.clone().map(|c| (c, g.epoch))
    };
    let Some((mut c, epoch)) = snapshot else {
        return Ok(());
    };
    let cfg = storage.with_db(|db| {
        db.connection
            .query_row(
                "SELECT enabled,commands,cursor FROM weixin_config",
                [],
                |r| {
                    Ok((
                        r.get::<_, bool>(0)?,
                        r.get::<_, bool>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                },
            )
            .map_err(err)
    })?;
    if !cfg.0 {
        return Ok(());
    }
    let source = storage
        .with_db(|db| crate::prompts::source(&db.connection, crate::prompts::Key::WeixinSummary))?;
    let finished = worker.finished().await;
    let mut summaries = SummaryPlan {
        enabled: source == crate::prompts::Source::Cloud || crate::local_ai::enabled(app),
        busy: worker.busy(),
        finished,
        next: None,
    };
    let item = {
        let g = state.session.lock().map_err(err)?;
        if g.epoch != epoch {
            return Ok(());
        }
        storage
            .with_db(|db| prepare_outbound(&db.connection, !c.context.is_empty(), &mut summaries))?
    };
    if let Some(candidate) = summaries.next {
        worker.spawn(app.clone(), candidate, source);
    }
    if let Some((id, body)) = item {
        let result = api::request(
            client,
            &c.base,
            "sendmessage",
            Some(&c.token),
            Some(api::text_message(&c.owner, &c.context, &id, &body)),
            &[],
        )
        .await;
        let mut session = state.session.lock().map_err(err)?;
        if session.epoch != epoch {
            return Ok(());
        }
        let rejected = result
            .as_ref()
            .err()
            .is_some_and(|error| error == api::CONVERSATION_REJECTED);
        storage.with_db(|db| {
            db.connection
                .execute(
                    "UPDATE weixin_outbox SET status=?2,error=?3 WHERE id=?1 AND status='sending'",
                    params![
                        id,
                        if result.is_ok() {
                            "sent"
                        } else if rejected {
                            "failed"
                        } else {
                            "unknown"
                        },
                        result.as_ref().err().cloned().unwrap_or_default()
                    ],
                )
                .map_err(err)
        })?;
        if rejected {
            c.context.clear();
            session.credential = Some(c.clone());
            save_credential(&state.account, &c)?;
            return Ok(());
        }
        result?;
        return Ok(());
    }
    let v = match api::request(
        client,
        &c.base,
        "getupdates",
        Some(&c.token),
        Some(json!({"get_updates_buf":cfg.2})),
        &[],
    )
    .await
    {
        Ok(v) => v,
        Err(e) if e.contains("timed out") => return Ok(()),
        Err(e) => {
            if state.session.lock().map_err(err)?.epoch != epoch {
                return Ok(());
            }
            return Err(e);
        }
    };
    let mut g = state.session.lock().map_err(err)?;
    if g.epoch != epoch {
        return Ok(());
    }
    // Only the QR-scanning owner can refresh the reply context or issue commands.
    if let Some(context) = v["msgs"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| {
            m["from_user_id"] == c.owner
                && m["message_type"] == 1
                && m["message_state"] == 2
                && m["group_id"].as_str().unwrap_or("").is_empty()
        })
        .filter_map(|m| m["context_token"].as_str())
        .rfind(|s| !s.is_empty() && s.len() < 65536)
    {
        c.context = context.into();
        save_credential(&state.account, &c)?;
        g.credential = Some(c.clone());
    }
    storage.with_db(|db| {
        let (enabled, commands): (bool, bool) = db
            .connection
            .query_row("SELECT enabled,commands FROM weixin_config", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .map_err(err)?;
        if !enabled {
            return Ok(());
        }
        ingest(&db.connection, &v, &c, commands)?;
        db.connection
            .execute("UPDATE weixin_config SET error=''", [])
            .map_err(err)?;
        Ok(())
    })
}
