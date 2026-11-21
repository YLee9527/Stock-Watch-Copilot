//! App-owned schedules; DSH produces drafts, never silently persists a schedule.
use super::{err, question, queue, Work};
use crate::storage::AppStorage;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, State};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Schedule {
    pub kind: String,
    pub time: String,
    pub date: Option<String>,
    #[serde(default)]
    pub weekdays: Vec<u8>,
    pub time_zone: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveSchedule {
    pub task: Option<String>,
    pub card: String,
    pub goal: String,
    pub language: String,
    pub schedule: Schedule,
    pub enabled: bool,
    #[serde(default)]
    pub target: Option<super::task_targets::Target>,
    #[serde(default)]
    pub delivery: Option<super::task_targets::Delivery>,
    #[serde(default)]
    pub task_mode: Option<String>,
}

pub fn initialize(db: &Connection) -> Result<(), String> {
    for (name, definition) in [
        ("schedule_json", "TEXT"),
        ("schedule_enabled", "INTEGER NOT NULL DEFAULT 0"),
        ("schedule_error", "TEXT NOT NULL DEFAULT ''"),
    ] {
        let exists = db
            .prepare("PRAGMA table_info(research_tasks)")
            .map_err(err)?
            .query_map([], |r| r.get::<_, String>(1))
            .map_err(err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(err)?
            .iter()
            .any(|v| v == name);
        if !exists {
            db.execute_batch(&format!(
                "ALTER TABLE research_tasks ADD COLUMN {name} {definition}"
            ))
            .map_err(err)?;
        }
    }
    // Existing intervals become local wall-clock schedules; no interval UI remains.
    db.execute("UPDATE research_tasks SET schedule_json=json_object('kind',CASE WHEN cadence_hours=168 THEN 'weekly' ELSE 'daily' END,'time',strftime('%H:%M',coalesce(next_due,created),'unixepoch','+8 hours'),'date',NULL,'weekdays',json_array(CASE strftime('%w',coalesce(next_due,created),'unixepoch','+8 hours') WHEN '0' THEN 7 ELSE CAST(strftime('%w',coalesce(next_due,created),'unixepoch','+8 hours') AS INTEGER) END),'timeZone','Asia/Shanghai'),schedule_enabled=1,cadence_hours=0 WHERE schedule_json IS NULL AND cadence_hours>0", []).map_err(err)?;
    Ok(())
}
fn validate(db: &Connection, s: &Schedule) -> Result<(), String> {
    if s.time_zone != "Asia/Shanghai"
        || !matches!(
            s.kind.as_str(),
            "once" | "daily" | "weekdays" | "weekly" | "trading_days"
        )
    {
        return Err("Unsupported schedule or timezone".into());
    }
    let bytes = s.time.as_bytes();
    if bytes.len() != 5
        || bytes[2] != b':'
        || !bytes
            .iter()
            .enumerate()
            .all(|(i, v)| i == 2 || v.is_ascii_digit())
        || &s.time[..2] > "23"
        || &s.time[3..] > "59"
    {
        return Err("Use a valid HH:MM time".into());
    }
    if s.kind == "weekly"
        && (s.weekdays.is_empty() || s.weekdays.iter().any(|d| !(1..=7).contains(d)))
    {
        return Err("Choose weekdays (1–7)".into());
    }
    if s.kind == "once" {
        let date = s.date.as_deref().ok_or("Choose a date")?;
        let valid: bool = db
            .query_row(
                "SELECT length(?1)=10 AND coalesce(date(?1,'+0 days')=?1,0)",
                [date],
                |r| r.get(0),
            )
            .map_err(err)?;
        if !valid {
            return Err("Invalid date".into());
        }
    }
    Ok(())
}
/// Returns the first slot strictly after `after`, always in China local wall-clock time.
pub fn next_due(db: &Connection, s: &Schedule, after: i64) -> Result<Option<i64>, String> {
    validate(db, s)?;
    let calendar: Value =
        serde_json::from_str(include_str!("../../../src/data/cnTradingCalendar.json"))
            .map_err(err)?;
    let start: String = db
        .query_row("SELECT date(?1,'unixepoch','+8 hours')", [after], |r| {
            r.get(0)
        })
        .map_err(err)?;
    for offset in 0..=370 {
        let date: String = if s.kind == "once" {
            s.date.clone().unwrap()
        } else {
            db.query_row(
                "SELECT date(?1,?2)",
                params![start, format!("+{offset} days")],
                |r| r.get(0),
            )
            .map_err(err)?
        };
        let (weekday,stamp):(u8,i64)=db.query_row("SELECT CASE strftime('%w',?1) WHEN '0' THEN 7 ELSE CAST(strftime('%w',?1) AS INTEGER) END,unixepoch(?1||'T'||?2||':00','-8 hours')",params![date,s.time],|r|Ok((r.get(0)?,r.get(1)?))).map_err(err)?;
        if stamp <= after {
            if s.kind == "once" {
                return Ok(None);
            } else {
                continue;
            }
        }
        let matches = match s.kind.as_str() {
            "weekdays" => weekday <= 5,
            "weekly" => s.weekdays.contains(&weekday),
            "trading_days" => {
                if date.as_str() < calendar["from"].as_str().unwrap()
                    || date.as_str() > calendar["to"].as_str().unwrap()
                {
                    return Err(
                        "Trading calendar coverage unavailable; update the application calendar"
                            .into(),
                    );
                }
                weekday <= 5
                    && !calendar["closed"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|v| v.as_str() == Some(&date))
            }
            _ => true,
        };
        if matches {
            return Ok(Some(stamp));
        }
        if s.kind == "once" {
            break;
        }
    }
    Ok(None)
}
fn cancel_queued(db: &Connection, task: &str) -> Result<(), String> {
    db.execute("UPDATE research_runs SET status='cancelled',error='Schedule paused or removed' WHERE task_id=? AND automatic=1 AND status='queued'",[task]).map_err(err)?;
    Ok(())
}
pub(crate) fn save(db: &Connection, r: SaveSchedule, now: i64) -> Result<String, String> {
    question(&r.goal)?;
    if r.task_mode.as_deref().is_some_and(|m|!matches!(m,"snapshot"|"research")){return Err("Invalid task execution mode".into())}
    validate(db, &r.schedule)?;
    let due = if r.enabled {
        next_due(db, &r.schedule, now)?
            .ok_or("Schedule has no future occurrence")?
            .into()
    } else {
        None
    };
    let tx = db.unchecked_transaction().map_err(err)?;
    let target=r.target.clone().unwrap_or(super::task_targets::Target::Stock{card:r.card.clone()});
    let (instrument,name,target_card)=super::task_targets::identity(&tx,&target)?;
    if let Some(d)=&r.delivery {d.validate()?;}
    let id = if let Some(id) = r.task {
        let card: String = tx
            .query_row("SELECT card FROM research_tasks WHERE id=?", [&id], |v| {
                v.get(0)
            })
            .map_err(err)?;
        let previous=super::task_targets::for_task(&tx,&id)?.unwrap_or(super::task_targets::Target::Stock{card:card.clone()});
        if previous != target {
            return Err("Task security cannot be changed".into());
        }
        id
    } else {
        tx.query_row("INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,language) VALUES(lower(hex(randomblob(16))),?1,?2,?3,'{}',?4,?5,?6) RETURNING id",params![instrument,name,target_card,r.goal,now,r.language],|v|v.get::<_,String>(0)).map_err(err)?
    };
    if let Some(delivery)=&r.delivery {
        let scope:String=tx.query_row("SELECT scope FROM research_tasks WHERE id=?",[&id],|r|r.get(0)).map_err(err)?;
        let scope:super::context::Scope=serde_json::from_str(&scope).map_err(err)?;
        if scope.private() && (delivery.success||delivery.failure){return Err("Private research cannot be sent to WeChat".into())}
    }
    tx.execute("UPDATE research_tasks SET target_json=?2,delivery_json=COALESCE(?3,delivery_json),task_mode=COALESCE(?4,task_mode) WHERE id=?1",params![id,serde_json::to_string(&target).map_err(err)?,r.delivery.as_ref().map(serde_json::to_string).transpose().map_err(err)?,r.task_mode]).map_err(err)?;
    let serialized = serde_json::to_string(&r.schedule).map_err(err)?;
    tx.execute("UPDATE research_tasks SET goal=?2,schedule_json=?3,schedule_enabled=?4,next_due=?5,cadence_hours=0,schedule_error='' WHERE id=?1",params![id,r.goal,serialized,r.enabled,due]).map_err(err)?;
    cancel_queued(&tx, &id)?;
    tx.commit().map_err(err)?;
    Ok(id)
}
#[tauri::command]
pub fn research_schedule_save(
    storage: State<'_, AppStorage>,
    request: SaveSchedule,
) -> Result<String, String> {
    storage.with_db(|db| {
        let now = db
            .connection
            .query_row("SELECT unixepoch()", [], |r| r.get(0))
            .map_err(err)?;
        save(&db.connection, request, now)
    })
}
#[tauri::command]
pub fn research_schedules(storage: State<'_, AppStorage>) -> Result<Vec<Value>, String> {
    storage.with_db(|db| {
    let mut stmt=db.connection.prepare("SELECT t.id,t.card,t.instrument,t.stock_name,t.goal,t.schedule_json,t.schedule_enabled,t.next_due,t.schedule_error,(t.target_json IS NOT NULL OR EXISTS(SELECT 1 FROM stock_cards c WHERE c.id=t.card)),(SELECT status FROM research_runs r WHERE r.task_id=t.id ORDER BY created DESC,rowid DESC LIMIT 1),(SELECT max(started) FROM research_runs r WHERE r.task_id=t.id),(SELECT error FROM research_runs r WHERE r.task_id=t.id ORDER BY created DESC,rowid DESC LIMIT 1),t.target_json,t.delivery_json,t.task_mode FROM research_tasks t WHERE t.schedule_json IS NOT NULL ORDER BY t.created DESC,t.rowid DESC").map_err(err)?;
    let rows=stmt.query_map([],|r| {let s:String=r.get(5)?;Ok(json!({"id":r.get::<_,String>(0)?,"card":r.get::<_,String>(1)?,"instrument":r.get::<_,String>(2)?,"name":r.get::<_,String>(3)?,"goal":r.get::<_,String>(4)?,"schedule":serde_json::from_str::<Value>(&s).unwrap_or(Value::Null),"enabled":r.get::<_,bool>(6)?,"nextDue":r.get::<_,Option<i64>>(7)?,"error":r.get::<_,String>(8)?,"cardExists":r.get::<_,bool>(9)?,"lastStatus":r.get::<_,Option<String>>(10)?,"lastRun":r.get::<_,Option<i64>>(11)?,"lastError":r.get::<_,Option<String>>(12)?,"taskMode":r.get::<_,String>(15)?,"target":r.get::<_,Option<String>>(13)?.map(|s|serde_json::from_str::<Value>(&s).unwrap_or(Value::Null)),"delivery":r.get::<_,Option<String>>(14)?.map(|s|serde_json::from_str::<Value>(&s).unwrap_or(Value::Null))}))}).map_err(err)?;
    rows.collect::<Result<Vec<_>,_>>().map_err(err)
})
}
#[tauri::command]
pub fn research_schedule_action(
    storage: State<'_, AppStorage>,
    task: String,
    action: String,
) -> Result<(), String> {
    storage.with_db(|db| {
        let now = db
            .connection
            .query_row("SELECT unixepoch()", [], |r| r.get(0))
            .map_err(err)?;
        change_schedule(&db.connection, &task, &action, now)
    })
}
fn change_schedule(db: &Connection, task: &str, action: &str, now: i64) -> Result<(), String> {
    let tx = db.unchecked_transaction().map_err(err)?;
    let (goal,raw):(String,String)=tx.query_row("SELECT goal,schedule_json FROM research_tasks WHERE id=? AND schedule_json IS NOT NULL",[task],|r|Ok((r.get(0)?,r.get(1)?))).map_err(err)?;
    match action {
        "run" | "resume" => {
            let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM research_tasks t WHERE t.id=? AND (t.target_json IS NOT NULL OR EXISTS(SELECT 1 FROM stock_cards c WHERE c.id=t.card)))",[task],|r|r.get(0)).map_err(err)?;
            if !exists {
                return Err("Stock card removed".into());
            }
            if let Some(target)=super::task_targets::for_task(&tx,task)? {super::task_targets::validate(&tx,&target)?;}
            if action == "run" {
                queue(&tx, task, &goal, false)?;
                tx.execute("UPDATE research_runs SET notify_on_finish=1 WHERE task_id=? AND status='queued'", [task]).map_err(err)?;
            } else {
                let schedule: Schedule = serde_json::from_str(&raw).map_err(err)?;
                let next = next_due(&tx, &schedule, now)?
                    .ok_or("No future occurrence; edit the schedule")?;
                tx.execute("UPDATE research_tasks SET schedule_enabled=1,next_due=?2,schedule_error='' WHERE id=?1",params![task,next]).map_err(err)?;
            }
        }
        "pause" | "remove" => {
            cancel_queued(&tx, task)?;
            tx.execute("UPDATE research_tasks SET schedule_enabled=0,next_due=NULL,schedule_error='',schedule_json=CASE WHEN ?2='remove' THEN NULL ELSE schedule_json END WHERE id=?1",params![task,action]).map_err(err)?;
        }
        _ => return Err("Unsupported schedule action".into()),
    }
    tx.commit().map_err(err)
}

pub fn enqueue_due(db: &Connection) -> Result<(), String> {
    let now: i64 = db
        .query_row("SELECT unixepoch()", [], |r| r.get(0))
        .map_err(err)?;
    enqueue_at(db, now)
}
fn enqueue_at(db: &Connection, now: i64) -> Result<(), String> {
    db.execute("UPDATE research_tasks SET schedule_enabled=0,next_due=NULL,schedule_error='Stock card removed' WHERE schedule_json IS NOT NULL AND (target_json IS NULL OR json_extract(target_json,'$.kind')='stock') AND NOT EXISTS(SELECT 1 FROM stock_cards c WHERE c.id=research_tasks.card)",[]).map_err(err)?;
    db.execute("UPDATE research_tasks SET schedule_enabled=0,next_due=NULL,schedule_error='Task lane removed' WHERE schedule_json IS NOT NULL AND json_extract(target_json,'$.kind')='lane' AND NOT EXISTS(SELECT 1 FROM stock_lanes l WHERE l.id=json_extract(target_json,'$.lane'))",[]).map_err(err)?;
    // An automatic run waiting for budget must not turn into a later day's recap.
    db.execute("UPDATE research_runs SET status='cancelled',error='Missed recurring occurrence expired' WHERE automatic=1 AND status='queued' AND date(created,'unixepoch','+8 hours')<date(?1,'unixepoch','+8 hours') AND task_id IN (SELECT id FROM research_tasks WHERE schedule_json IS NOT NULL AND json_extract(schedule_json,'$.kind')!='once')",[now]).map_err(err)?;
    let mut stmt=db.prepare("SELECT id,schedule_json,next_due FROM research_tasks WHERE schedule_enabled=1 AND schedule_json IS NOT NULL AND (next_due IS NULL OR next_due<=?1)").map_err(err)?;
    let rows = stmt
        .query_map([now], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<i64>>(2)?,
            ))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    for (id, raw, due) in rows {
        let s: Schedule = serde_json::from_str(&raw).map_err(err)?;
        let same_day: bool = if let Some(due) = due {
            db.query_row(
                "SELECT date(?1,'unixepoch','+8 hours')=date(?2,'unixepoch','+8 hours')",
                params![due, now],
                |r| r.get(0),
            )
            .map_err(err)?
        } else {
            false
        };
        if due.is_some() && (s.kind == "once" || same_day) {
            db.execute("INSERT INTO research_runs(id,task_id,question,created,status,automatic,delivery_json,task_mode) SELECT lower(hex(randomblob(16))),id,goal,?2,'queued',1,delivery_json,task_mode FROM research_tasks t WHERE id=?1 AND NOT EXISTS(SELECT 1 FROM research_runs r WHERE r.task_id=t.id AND r.status IN ('queued','running'))",params![id,now]).map_err(err)?;
            let open:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM research_runs WHERE task_id=? AND status IN ('queued','running'))",[&id],|r|r.get(0)).map_err(err)?;
            if !open {
                continue;
            }
        }
        match next_due(db, &s, now) {
            Ok(next) => {
                db.execute("UPDATE research_tasks SET next_due=?2,schedule_enabled=?3,schedule_error='' WHERE id=?1",params![id,next,next.is_some()]).map_err(err)?;
            }
            Err(e) => {
                db.execute(
                    "UPDATE research_tasks SET next_due=NULL,schedule_error=?2 WHERE id=?1",
                    params![id, e],
                )
                .map_err(err)?;
            }
        }
    }
    Ok(())
}

fn draft_prompt(selected_scope: &super::task_targets::Target, name: &str, now: &str, text: &str) -> String {
    format!("Convert the user's flexible scheduled report/research request into a draft. The selected scope may be a stock, an entire category lane, or the full watchlist. Preserve the user's arbitrary read-only task instructions; do not substitute a fixed report template. Do not execute or create jobs. Return ONLY a JSON object with keys delivery (object with success/failure booleans and content: summary|full when the user explicitly requests WeChat sending; otherwise null), taskMode (snapshot only when the user explicitly requests a raw quote snapshot with no AI; research only when explicitly requesting AI processing; otherwise null), stockQuery (the exact stock name or six-digit code explicitly present in the user request, or null when no stock is explicitly named), goal (research instructions, no scheduling wording), schedule (kind: once|daily|weekdays|weekly|trading_days, time: HH:MM, date: YYYY-MM-DD or null, weekdays: array of Monday=1 through Sunday=7, timeZone: Asia/Shanghai). If the requested recurrence cannot be represented by these kinds, return clarification instead of substituting a different recurrence. Use the selected stock only when the user does not explicitly name a stock. Never invent stockQuery; it must be a verbatim substring of the user request. Require a specific execution time: if ambiguous, return only {{\"clarification\":\"a concise question in the requested language\"}}. Never equate weekdays with exchange trading days. Preserve the requested intent. Never substitute a single stock for a requested lane/watchlist scope; if the request requires a different scope, return clarification asking the user to change the data scope selector. Selected scope={selected_scope:?}, selected name={name:?}, Beijing local now={now}. User request={text:?}")
}

fn local_schedule_prompt(prompt: &str) -> String {
    let examples = r#"以下是输出示例，请根据最后的实际输入生成 JSON：
- 「每个交易日下午3点总结自选股」→ {"delivery":null,"taskMode":null,"stockQuery":null,"goal":"总结自选股","schedule":{"kind":"trading_days","time":"15:00","date":null,"weekdays":[],"timeZone":"Asia/Shanghai"}}
- 「每天晚上8点总结该栏目」→ {"delivery":null,"taskMode":null,"stockQuery":null,"goal":"总结该栏目","schedule":{"kind":"daily","time":"20:00","date":null,"weekdays":[],"timeZone":"Asia/Shanghai"}}
- 「每周日晚上8点分析宁德时代（300750）的下周走势，报告完成后发微信摘要。\n\n正文覆盖下周一至周五，列出支撑和风险。」→ {"delivery":{"success":true,"failure":false,"content":"summary"},"taskMode":"research","stockQuery":"300750","goal":"分析宁德时代的下周走势","schedule":{"kind":"weekly","time":"20:00","date":null,"weekdays":[7],"timeZone":"Asia/Shanghai"}}
- 「每个交易日总结自选股」→ {"clarification":"请提供具体执行时间。"}
执行周期只按用户指定的运行日期推断，报告覆盖的日期、历史日期或假期说明不进入 schedule。weekly 的 weekdays 只填实际执行的星期，周六是 6，周日是 7。重复任务的 date 填 null。交易日必须使用 trading_days。没有具体执行时间就返回 clarification，北京时间的当前时间不得用作默认时间。
用户明确要求将报告或摘要发到微信时填写 delivery，成功后发摘要使用 success=true、content=summary；只有明确要求失败通知才填 failure=true。用户给了六位股票代码时优先用六位代码，自选股和栏目都不是股票名。
任务有空行分隔的正文时，goal 写简短的任务主旨；原文的后续段落会由应用保留。单段任务仍保留完整执行要求。以上规则优先于示例。
"#;
    format!("{examples}\n{prompt}")
}

fn has_explicit_clock(text: &str) -> bool {
    let mut previous = ' ';
    let mut chars = text.chars().filter(|ch| !ch.is_whitespace()).peekable();
    while let Some(ch) = chars.next() {
        if matches!(ch, ':' | '：') && previous.is_ascii_digit() && chars.peek().is_some_and(char::is_ascii_digit)
            || matches!(ch, '点' | '點' | '时' | '時')
                && (previous.is_ascii_digit() || "零〇一二两三四五六七八九十".contains(previous))
        {
            return true;
        }
        previous = ch;
    }
    text.contains("午夜") || text.contains("正午")
}

#[tauri::command]
pub async fn research_schedule_draft(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    text: String,
    card: String,
    target: Option<super::task_targets::Target>,
    language: Option<String>,
) -> Result<Value, String> {
    let language = language.as_deref().unwrap_or("zh-CN");
    question(&text)?;
    let selected_scope = target.clone().unwrap_or(super::task_targets::Target::Stock { card: card.clone() });
    let (name, now) = storage.with_db(|db| {
        let (_, name, _) = super::task_targets::identity(&db.connection, &selected_scope)?;
        let now: String = db.connection
            .query_row("SELECT datetime('now','+8 hours')", [], |row| row.get(0))
            .map_err(err)?;
        Ok((name, now))
    })?;
    let prompt = draft_prompt(&selected_scope, &name, &now, &text);
    let local = crate::local_ai::enabled(&app);
    let raw = if local {
        if !has_explicit_clock(&text) {
            return Err(if language == "en-US" { "Enter an explicit execution time, such as 16:00." } else { "请提供具体执行时间，例如 16:00。" }.into());
        }
        let prompt = storage.with_db(|db| crate::prompts::apply(
            &db.connection, crate::prompts::Key::LocalScheduleDraft, language, local_schedule_prompt(&prompt),
        ))?;
        crate::local_ai::draft(&app, prompt).await?
    } else {
        let root = crate::research_runtime::root(&app)?;
        let guard = crate::research_runtime::execution_guard(&root)?;
        let crate::models::Route { model, base, account } = storage.with_db(|db| {
            crate::models::require_route(&db.connection, crate::models::Scope::Agent)
        })?;
        let prompt = storage.with_db(|db| crate::prompts::apply(
            &db.connection, crate::prompts::Key::CloudScheduleDraft, language, prompt,
        ))?;
        let work = Work {
            id: String::new(),
            draft_id: None,
            review_input: None,
            prompt,
            model,
            base,
            account: Ok(account),
            _runtime_guard: guard,
            private: true,
            prior: false,
            web_subjects: vec![],
            language: String::new(),
        };
        tauri::async_runtime::spawn_blocking(move || super::runtime::execute(&app, work))
            .await
            .map_err(err)??
    };
    let (mut draft, s) = parse_draft(&raw)?;
    if local && text.trim_start().starts_with("每个交易日") && s.kind != "trading_days" {
        return Err("本地模型返回的周期与原文不一致，请手动选择交易日。".into());
    }
    if let Some(object)=draft.as_object_mut(){object.remove("card");object.remove("target");}
    if local {
        preserve_local_draft_details(&mut draft, &text);
    }
    storage.with_db(|db| {
        validate(&db.connection, &s)?;
        question(draft["goal"].as_str().ok_or("Missing research goal")?)?;
        if let Some(value)=draft.get("delivery").filter(|v|!v.is_null()){let d:super::task_targets::Delivery=serde_json::from_value(value.clone()).map_err(err)?;d.validate()?;}
        if let Some(value)=draft.get("taskMode").filter(|v|!v.is_null()){if !matches!(value.as_str(),Some("research"|"snapshot")){return Err("Invalid draft execution mode".into())}}
        if target.as_ref().is_none_or(|t| matches!(t,super::task_targets::Target::Stock{..})) {
            draft["card"] = json!(resolve_card(&db.connection,&card,&text,draft["stockQuery"].as_str())?);
        }
        draft["target"] = serde_json::to_value(&target).map_err(err)?;
        Ok(())
    })?;
    draft["processing"] = json!(if local { "local" } else { "cloud" });
    Ok(draft)
}

fn preserve_local_draft_details(draft: &mut Value, text: &str) {
    let text = text.trim().replace("\r\n", "\n");
    if let Some((_, details)) = text.split_once("\n\n") {
        if let Some(goal) = draft["goal"].as_str() {
            let details = details.trim();
            if !details.is_empty() && !goal.contains(details) {
                let goal = format!("{}\n\n{details}", goal.trim());
                draft["goal"] = json!(if question(&goal).is_ok() { goal } else { text });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_draft_requires_a_clock_instead_of_guessing_from_current_time() {
        for text in ["每个交易日总结自选股", "每周一总结600519", "观察5日均线", "代码600519：总结"] {
            assert!(!has_explicit_clock(text), "{text}");
        }
        for text in ["每个交易日下午4点总结", "周一十六点半", "每天 16:00", "每日午夜"] {
            assert!(has_explicit_clock(text), "{text}");
        }
    }

    #[test]
    #[ignore = "requires an already installed local model; never downloads"]
    fn local_model_evaluates_selection_and_schedule_drafts() {
        use crate::{local_ai, selection::drafts};
        use crate::selection::types::Field;
        let root = std::path::PathBuf::from(std::env::var_os("STOCK_LOCAL_AI_TEST_ROOT").unwrap());
        let started = std::time::Instant::now();
        let request = "沪深主板，成交额至少1亿元，股价不超过30元";
        let infer = |prompt| tauri::async_runtime::block_on(local_ai::draft_with_installation(&root, prompt)).unwrap();
        let db = database();
        let prompt = crate::prompts::apply(&db, crate::prompts::Key::LocalSelectionDraft, "zh-CN", drafts::local_prompt(request)).unwrap();
        let raw = infer(prompt);
        let normalized = drafts::normalize_local_draft(&raw, request).unwrap_or_else(|err| panic!("{err}: {raw}"));
        let draft = drafts::parse(&normalized, request).unwrap();
        assert_eq!(serde_json::to_value(&draft.boards).unwrap(), json!(["main"]));
        assert_eq!(draft.conditions.len(), 2);
        assert!(draft.conditions.iter().any(|item| item.field == Field::Amount && item.min == Some(100_000_000.) && item.max.is_none()));
        assert!(draft.conditions.iter().any(|item| item.field == Field::Price && item.min.is_none() && item.max == Some(30.)));
        eprintln!("Validated selection draft in {:.2?}", started.elapsed());

        let started = std::time::Instant::now();
        let request = "每个交易日下午4点总结自选股";
        let prompt = draft_prompt(&super::super::task_targets::Target::Watchlist, "全部自选", "2026-11-21 11:20:00", request);
        let prompt = crate::prompts::apply(&db, crate::prompts::Key::LocalScheduleDraft, "zh-CN", local_schedule_prompt(&prompt)).unwrap();
        let raw = infer(prompt);
        let (draft, schedule) = parse_draft(&raw).unwrap();
        validate(&database(), &schedule).unwrap();
        assert_eq!(schedule.kind, "trading_days");
        assert_eq!(schedule.time, "16:00");
        assert_eq!(draft["stockQuery"], Value::Null);
        assert_eq!(draft["goal"], "总结自选股");
        eprintln!("Validated schedule draft in {:.2?}", started.elapsed());
    }

    #[test]
    #[ignore = "requires an already installed local model; never downloads"]
    fn local_model_generates_sunday_wechat_stock_draft() {
        let root = std::path::PathBuf::from(std::env::var_os("STOCK_LOCAL_AI_TEST_ROOT").unwrap());
        let text = r#"每周日北京时间 22:00，对沪电股份（SZ 002463）生成下周走势研判。报告生成成功后，将摘要发送到微信。

以执行时已经公开的信息为依据，研判下周一至周五的实际交易日。遇到节假日，注明实际交易日和首个交易日。使用最近一个已完成交易日的收盘数据，标注行情和消息的日期。

1. **下周判断**：开头用一句话给出基准判断（偏强、震荡或偏弱），并说明最主要的依据。
2. **上周回顾**：列出收盘价、周涨跌和成交量变化，结合近期高低点和日线、周线结构，给出最值得关注的支撑与压力区间及其依据。
3. **可能的催化与风险**：优先核对深交所和巨潮资讯的公司公告。结合 PCB、AI 服务器产业链，以及上周五美股半导体板块表现，挑出与沪电股份关系最直接的变化。对重要信息附上来源和日期，并区分已确认事实与市场推断。
4. **三种情景**：分别写明基准、偏强和偏弱情景的触发条件。用收盘价、成交量或已核实事件描述条件，并说明出现什么信号时需要修正基准判断。数据不足时，明确指出缺口。

报告开头集中写出三到四条可独立阅读的要点，方便微信摘录。优先保留下周基准判断、关键价位、触发条件和最大风险。每条尽量用一句话写完整。"#;
        let db = database();
        let scope = super::super::task_targets::Target::Stock { card: "other-card".into() };
        let prompt = draft_prompt(&scope, "其他股票", "2026-11-21 22:00:00", text);
        let prompt = crate::prompts::apply(&db, crate::prompts::Key::LocalScheduleDraft, "zh-CN", local_schedule_prompt(&prompt)).unwrap();
        let raw = tauri::async_runtime::block_on(crate::local_ai::draft_with_installation(&root, prompt)).unwrap();
        let (mut draft, schedule) = parse_draft(&raw).unwrap_or_else(|error| panic!("{error}: {raw}"));
        validate(&db, &schedule).unwrap_or_else(|error| panic!("{error}: {raw}"));
        assert_eq!(schedule.kind, "weekly", "{raw}");
        assert_eq!(schedule.time, "22:00", "{raw}");
        assert_eq!(schedule.weekdays, [7], "{raw}");
        assert!(schedule.date.is_none(), "{raw}");
        assert!(draft["stockQuery"].is_string(), "{raw}");
        assert_eq!(resolve_card(&db, "other-card", text, draft["stockQuery"].as_str()).unwrap_or_else(|error| panic!("{error}: {raw}")), "card");
        assert_eq!(draft["delivery"], json!({"success": true, "failure": false, "content": "summary"}), "{raw}");
        assert_eq!(draft["taskMode"], "research");
        preserve_local_draft_details(&mut draft, text);
        let goal = draft["goal"].as_str().unwrap();
        assert!(goal.ends_with(text.split_once("\n\n").unwrap().1), "{raw}");
        question(goal).unwrap();
    }

    fn database() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE stock_lanes(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE stock_cards(id TEXT PRIMARY KEY,market TEXT,symbol TEXT,name TEXT); INSERT INTO stock_cards VALUES('card','SZ','002463','沪电股份');").unwrap();
        super::super::initialize(&db).unwrap();
        db
    }
    fn stamp(db: &Connection, date: &str) -> i64 {
        db.query_row("SELECT unixepoch(?1,'-8 hours')", [date], |r| r.get(0))
            .unwrap()
    }
    fn schedule(kind: &str) -> Schedule {
        Schedule {
            kind: kind.into(),
            time: "16:00".into(),
            date: None,
            weekdays: vec![1, 3],
            time_zone: "Asia/Shanghai".into(),
        }
    }
    fn create(db: &Connection, kind: &str, now: i64) -> String {
        save(
            db,
            SaveSchedule {
                task: None,
                card: "card".into(),
                goal: "整理当天复盘".into(),
                language: "zh-CN".into(),
                schedule: schedule(kind),
                enabled: true,
                target: None,
                delivery: None,
                task_mode: None,
            },
            now,
        )
        .unwrap()
    }
    fn count(db: &Connection, status: &str) -> i64 {
        db.query_row(
            "SELECT count(*) FROM research_runs WHERE status=?",
            [status],
            |r| r.get(0),
        )
        .unwrap()
    }
    #[test]
    fn named_stocks_resolve_locally_without_accepting_invented_or_ambiguous_targets() {
        let db = database();
        assert_eq!(
            resolve_card(&db, "other", "每个交易日整理沪电股份", Some("沪电股份")).unwrap(),
            "card"
        );
        assert_eq!(
            resolve_card(&db, "other", "每日整理002463", Some("002463")).unwrap(),
            "card"
        );
        assert!(resolve_card(&db, "card", "沪电股份", Some("别的股票")).is_err());
        db.execute(
            "INSERT INTO stock_cards VALUES('card2','SH','600000','测试股份')",
            [],
        )
        .unwrap();
        assert!(resolve_card(&db, "card", "复盘股份", Some("股份")).is_err());
    }

    #[test]
    fn dsh_drafts_require_structured_validated_output_or_clarification() {
        let raw = r#"```json
{"goal":"整理当天复盘","schedule":{"kind":"trading_days","time":"16:00","date":null,"weekdays":[],"timeZone":"Asia/Shanghai"}}
```"#;
        let (draft, schedule) = parse_draft(raw).unwrap();
        assert_eq!(draft["goal"], "整理当天复盘");
        assert_eq!(schedule.time, "16:00");
        assert!(validate(&database(), &schedule).is_ok());
        assert_eq!(
            parse_draft(r#"{"clarification":"请指定执行时间"}"#).unwrap_err(),
            "请指定执行时间"
        );
        assert!(parse_draft("已安排好，没有结构化输出").is_err());
        assert!(parse_draft(r#"{"goal":"","schedule":{}}"#).is_err());
        assert!(parse_draft(&raw.replace(
            "\"time\":\"16:00\"",
            "\"time\":\"16:00\",\"script\":\"shell\""
        ))
        .is_err());
    }

    #[test]
    fn calendar_skips_exchange_holidays_and_weekends_and_rejects_unknown_year() {
        let db = database();
        let s = schedule("trading_days");
        assert_eq!(
            next_due(&db, &s, stamp(&db, "2026-09-30 17:00:00")).unwrap(),
            Some(stamp(&db, "2026-10-08 16:00:00"))
        );
        assert_eq!(
            next_due(&db, &s, stamp(&db, "2026-11-13 16:00:00")).unwrap(),
            Some(stamp(&db, "2026-11-16 16:00:00"))
        );
        assert!(next_due(&db, &s, stamp(&db, "2026-12-31 17:00:00"))
            .unwrap_err()
            .contains("coverage"));
        assert_eq!(
            next_due(
                &db,
                &schedule("weekdays"),
                stamp(&db, "2026-09-30 17:00:00")
            )
            .unwrap(),
            Some(stamp(&db, "2026-10-01 16:00:00"))
        );
    }
    #[test]
    fn wall_clock_supports_once_daily_selected_weekdays_and_validates_inputs() {
        let db = database();
        let now = stamp(&db, "2026-11-13 17:00:00");
        assert_eq!(
            next_due(&db, &schedule("daily"), now).unwrap(),
            Some(stamp(&db, "2026-11-14 16:00:00"))
        );
        assert_eq!(
            next_due(&db, &schedule("weekly"), now).unwrap(),
            Some(stamp(&db, "2026-11-16 16:00:00"))
        );
        let mut s = schedule("once");
        s.date = Some("2026-11-14".into());
        let due = stamp(&db, "2026-11-14 16:00:00");
        assert_eq!(next_due(&db, &s, now).unwrap(), Some(due));
        assert_eq!(next_due(&db, &s, due).unwrap(), None);
        for time in ["25:00", "12:60", "4:00", "１２:３０", ""] {
            s.time = time.into();
            assert!(next_due(&db, &s, now).is_err());
        }
        s.time = "16:00".into();
        s.date = Some("2026-02-30".into());
        assert!(next_due(&db, &s, now).is_err());
        s.kind = "weekly".into();
        s.weekdays = vec![];
        assert!(next_due(&db, &s, now).is_err());
        s.kind = "daily".into();
        s.time_zone = "UTC".into();
        assert!(next_due(&db, &s, now).is_err());
    }
    #[test]
    fn notifications_cover_scheduled_and_run_now_but_not_followups_or_cancelled_runs() {
        let db = database();
        let now = stamp(&db, "2026-11-13 15:00:00");
        let task = create(&db, "daily", now);
        change_schedule(&db, &task, "run", now).unwrap();
        let run: String = db.query_row("SELECT id FROM research_runs", [], |r| r.get(0)).unwrap();
        assert!(notification_target(&db, &run).unwrap().is_none());
        for status in ["completed", "failed"] {
            db.execute("UPDATE research_runs SET status=?", [status]).unwrap();
            assert_eq!(notification_target(&db, &run).unwrap(), Some(("沪电股份".into(), "zh-CN".into())));
        }
        // Removing a schedule while it runs must not remove its completion notification.
        change_schedule(&db, &task, "remove", now).unwrap();
        assert!(notification_target(&db, &run).unwrap().is_some());
        db.execute("UPDATE research_runs SET status='cancelled'", []).unwrap();
        assert!(notification_target(&db, &run).unwrap().is_none());
        db.execute("UPDATE research_runs SET status='completed',notify_on_finish=0", []).unwrap();
        assert!(notification_target(&db, &run).unwrap().is_none());
        db.execute("UPDATE research_runs SET automatic=1", []).unwrap();
        assert!(notification_target(&db, &run).unwrap().is_some());
    }

    #[test]
    fn due_runs_are_idempotent_and_do_not_drift_from_wall_clock() {
        let db = database();
        let id = create(&db, "daily", stamp(&db, "2026-11-13 15:00:00"));
        let now = stamp(&db, "2026-11-13 18:00:00");
        enqueue_at(&db, now).unwrap();
        enqueue_at(&db, now).unwrap();
        assert_eq!(count(&db, "queued"), 1);
        assert_eq!(
            db.query_row(
                "SELECT next_due FROM research_tasks WHERE id=?",
                [&id],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            stamp(&db, "2026-11-14 16:00:00")
        );
        assert!(change_schedule(&db, &id, "run", now).is_err());
    }
    #[test]
    fn pause_remove_and_edit_cancel_only_queued_automatic_runs_and_preserve_history() {
        let db = database();
        let now = stamp(&db, "2026-11-13 15:00:00");
        let id = create(&db, "daily", now);
        enqueue_at(&db, stamp(&db, "2026-11-13 17:00:00")).unwrap();
        change_schedule(&db, &id, "pause", now).unwrap();
        assert_eq!(count(&db, "cancelled"), 1);
        assert!(!db
            .query_row(
                "SELECT schedule_enabled FROM research_tasks WHERE id=?",
                [&id],
                |r| r.get::<_, bool>(0)
            )
            .unwrap());
        change_schedule(&db, &id, "resume", now).unwrap();
        change_schedule(&db, &id, "run", now).unwrap();
        change_schedule(&db, &id, "pause", now).unwrap();
        assert_eq!(count(&db, "queued"), 1); // manual run survives
        db.execute(
            "UPDATE research_runs SET status='completed',report='kept' WHERE status='queued'",
            [],
        )
        .unwrap();
        change_schedule(&db, &id, "remove", now).unwrap();
        assert_eq!(count(&db, "completed"), 1);
        assert!(db
            .query_row(
                "SELECT schedule_json FROM research_tasks WHERE id=?",
                [&id],
                |r| r.get::<_, Option<String>>(0)
            )
            .unwrap()
            .is_none());
        assert!(change_schedule(&db, &id, "resume", now).is_err());
    }
    #[test]
    fn missed_recurring_slots_expire_and_missing_cards_never_resume() {
        let db = database();
        let id = create(&db, "daily", stamp(&db, "2026-11-13 15:00:00"));
        let yesterday = stamp(&db, "2026-11-13 17:00:00");
        enqueue_at(&db, yesterday).unwrap();
        db.execute("UPDATE research_runs SET created=?", [yesterday])
            .unwrap();
        enqueue_at(&db, stamp(&db, "2026-11-14 10:00:00")).unwrap();
        assert_eq!(count(&db, "cancelled"), 1);
        assert_eq!(count(&db, "queued"), 0);
        db.execute("DELETE FROM stock_cards", []).unwrap();
        enqueue_at(&db, stamp(&db, "2026-11-14 18:00:00")).unwrap();
        assert!(change_schedule(&db, &id, "resume", yesterday).is_err());
        assert!(change_schedule(&db, &id, "run", yesterday).is_err());
        assert!(!db
            .query_row(
                "SELECT schedule_enabled FROM research_tasks WHERE id=?",
                [id],
                |r| r.get::<_, bool>(0)
            )
            .unwrap());
    }
    #[test]
    fn migration_preserves_existing_schedule_time_once_and_pauses_are_durable() {
        let db = database();
        let due = stamp(&db, "2026-11-16 16:30:00");
        db.execute("INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,next_due,cadence_hours,language) VALUES('legacy','CN:SZ:002463','沪电股份','card','{}','复盘',1,?1,168,'zh-CN')",[due]).unwrap();
        initialize(&db).unwrap();
        let raw: String = db
            .query_row(
                "SELECT schedule_json FROM research_tasks WHERE id='legacy'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let s: Schedule = serde_json::from_str(&raw).unwrap();
        assert_eq!(s.kind, "weekly");
        assert_eq!(s.time, "16:30");
        assert_eq!(s.weekdays, vec![1]);
        change_schedule(&db, "legacy", "pause", due).unwrap();
        initialize(&db).unwrap();
        assert!(!db
            .query_row(
                "SELECT schedule_enabled FROM research_tasks WHERE id='legacy'",
                [],
                |r| r.get::<_, bool>(0)
            )
            .unwrap());
        assert_eq!(
            db.query_row(
                "SELECT cadence_hours FROM research_tasks WHERE id='legacy'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );
    }
    #[test]
    fn editing_updates_next_occurrence_without_running_immediately() {
        let db = database();
        let now = stamp(&db, "2026-11-13 15:00:00");
        let id = create(&db, "daily", now);
        let mut s = schedule("daily");
        s.time = "17:30".into();
        save(
            &db,
            SaveSchedule {
                task: Some(id.clone()),
                card: "card".into(),
                goal: "修改后的复盘要求".into(),
                language: "zh-CN".into(),
                schedule: s,
                enabled: true,
                target: None,
                delivery: None,
                task_mode: None,
            },
            now,
        )
        .unwrap();
        enqueue_at(&db, stamp(&db, "2026-11-13 16:30:00")).unwrap();
        assert_eq!(count(&db, "queued"), 0);
        enqueue_at(&db, stamp(&db, "2026-11-13 17:30:00")).unwrap();
        assert_eq!(count(&db, "queued"), 1);
        assert_eq!(
            db.query_row(
                "SELECT question FROM research_runs WHERE task_id=?",
                [id],
                |r| r.get::<_, String>(0)
            )
            .unwrap(),
            "修改后的复盘要求"
        );
    }
}

fn parse_draft(raw: &str) -> Result<(Value, Schedule), String> {
    let start = raw.find('{').ok_or("DSH returned no structured draft")?;
    let end = raw.rfind('}').ok_or("DSH returned no structured draft")?;
    let draft: Value = serde_json::from_str(&raw[start..=end]).map_err(err)?;
    if let Some(q) = draft.get("clarification").and_then(Value::as_str) {
        return Err(q.to_string());
    }
    let schedule = serde_json::from_value(draft["schedule"].clone()).map_err(err)?;
    question(draft["goal"].as_str().ok_or("Missing research goal")?)?;
    Ok((draft, schedule))
}

fn resolve_card(
    db: &Connection,
    selected: &str,
    text: &str,
    query: Option<&str>,
) -> Result<String, String> {
    let Some(query) = query else {
        return Ok(selected.to_string());
    };
    if query.chars().count() < 2 || query.chars().count() > 30 || !text.contains(query) {
        return Err("请确认研究股票，DSH 返回的股票名称与输入不一致".into());
    }
    let mut statement = db.prepare("SELECT id,market,symbol FROM stock_cards WHERE market IN ('SH','SZ','BJ') AND (instr(name,?1)>0 OR symbol=?1) ORDER BY CASE WHEN id=?2 THEN 0 ELSE 1 END,id").map_err(err)?;
    let rows = statement
        .query_map(params![query, selected], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    let first = rows
        .first()
        .ok_or("未找到对应的 A 股卡片，请先新增股票或明确股票名称/代码")?;
    if rows.iter().any(|row| row.1 != first.1 || row.2 != first.2) {
        return Err("匹配到多只股票，请使用完整名称或六位代码".into());
    }
    Ok(first.0.clone())
}

fn notification_target(db: &Connection, run: &str) -> Result<Option<(String, String)>, String> {
    db.query_row("SELECT t.stock_name,t.language FROM research_runs r JOIN research_tasks t ON t.id=r.task_id WHERE r.id=? AND (r.automatic=1 OR r.notify_on_finish=1) AND r.status IN ('completed','failed')", [run], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(err)
}

/// Deliver only after the run's persisted terminal transition, respecting the global switch.
pub fn notify_result(app: &AppHandle, storage: &AppStorage, run: &str, status: &str) {
    use tauri_plugin_notification::NotificationExt;
    let info = storage.with_db(|db| {
        let settings = db.load_app_settings()?;
        if !settings.notifications_enabled || !settings.notify_task_completed_enabled { return Ok(None); }
        notification_target(&db.connection, run)
    });
    if !matches!(status, "completed" | "failed") { return; }
    if let Ok(Some((name, language))) = info {
        let completed = status == "completed";
        let (title, body) = if language == "zh-CN" {
            (
                if completed {
                    "定时任务已完成"
                } else {
                    "定时任务未完成"
                },
                format!(
                    "{name}：{}",
                    if completed {
                        "报告已保存，可在 Agent 工作台查看。"
                    } else {
                        "请在任务管理中查看失败原因。"
                    }
                ),
            )
        } else {
            (
                if completed {
                    "Scheduled research completed"
                } else {
                    "Scheduled research failed"
                },
                format!(
                    "{name}: {}",
                    if completed {
                        "Report saved. Open Agent workspace to view it."
                    } else {
                        "Open Task manager for details."
                    }
                ),
            )
        };
        if let Err(error) = app.notification().builder().title(title).body(body).show() {
            eprintln!("research notification: {error}");
        }
    }
}
