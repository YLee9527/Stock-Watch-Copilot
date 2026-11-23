use super::{err, now};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

fn default_delivery(db: &Connection) -> Result<String, String> {
    let c = super::notifications::load(db)?.0;
    serde_json::to_string(&crate::research::task_targets::Delivery {
        success: c.default_task_success,
        failure: c.default_task_failure,
        content: c.default_task_content,
    })
    .map_err(err)
}

pub const HELP: &str = "股票研究助手（仅绑定账号可用）\n研究 002463 近期基本面如何？\n追问 <完整任务ID> 进一步核查订单\n定时 002463 每天 16:00 收盘复盘\n定时支持：每天、工作日、交易日\n任务 — 查看最近任务\n报告 <完整任务ID> — 查看公开报告\n确认 <草案编号> — 确认执行或保存计划（10分钟有效）\n研究与追问会使用模型额度；仅支持已加入看板的 A 股。";
fn card(db: &Connection, query: &str) -> Result<(String, String, String, String), String> {
    let mut s=db.prepare("SELECT id,market,symbol,name FROM stock_cards WHERE market IN ('SH','SZ','BJ') AND (symbol=?1 OR name=?1) ORDER BY id LIMIT 2").map_err(err)?;
    let rows = s
        .query_map([query], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    if rows.len() != 1 {
        return Err(
            "请使用唯一的已关注股票名称或六位代码；同一股票在多栏时请在应用中操作。".into(),
        );
    }
    Ok(rows.into_iter().next().unwrap())
}
fn public_task(db: &Connection, task: &str) -> Result<(), String> {
    let raw: String = db
        .query_row("SELECT scope FROM research_tasks WHERE id=?", [task], |r| {
            r.get(0)
        })
        .map_err(|_| "未找到任务，请发送“任务”查看完整 ID。")?;
    let scope: crate::research::context::Scope = serde_json::from_str(&raw).map_err(err)?;
    if scope.private() {
        return Err("此任务含有个人资料，请在应用中查看或操作。".into());
    }
    Ok(())
}
fn draft(db: &Connection, body: Value, summary: &str) -> Result<String, String> {
    let id:String=db.query_row("INSERT INTO weixin_drafts(id,body,expires) VALUES(lower(hex(randomblob(8))),?1,?2) RETURNING id",params![body.to_string(),now()+600],|r|r.get(0)).map_err(err)?;
    Ok(format!(
        "{summary}\n发送“确认 {id}”后生效（10分钟内）。研究和追问将使用模型额度。"
    ))
}
// Called within the inbox transaction: deduplication, task creation and the reply commit together.
pub fn handle(db: &Connection, text: &str, enabled: bool) -> Result<String, String> {
    let text = text.trim().trim_start_matches('/');
    if matches!(text, "帮助" | "help" | "开始") {
        return Ok(HELP.into());
    }
    if !enabled {
        return Err("微信远程操作未开启，请在应用 → 设置 → 插件 → 微信中开启。".into());
    }
    if text == "任务" {
        let mut s=db.prepare("SELECT id,stock_name,goal FROM research_tasks WHERE COALESCE(json_extract(scope,'$.plans'),0)=0 AND COALESCE(json_extract(scope,'$.position'),0)=0 AND json_extract(scope,'$.tradesFrom') IS NULL ORDER BY created DESC,rowid DESC LIMIT 8").map_err(err)?;
        let rows = s
            .query_map([], |r| {
                Ok(format!(
                    "{} · {}\n{}",
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(0)?
                ))
            })
            .map_err(err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(err)?;
        return Ok(if rows.is_empty() {
            "暂无公开研究任务。".into()
        } else {
            rows.join("\n\n")
        });
    }
    let (verb, rest) = text.split_once(char::is_whitespace).ok_or(HELP)?;
    let rest = rest.trim();
    if verb == "报告" {
        public_task(db, rest)?;
        let report:Option<String>=db.query_row("SELECT report FROM research_runs WHERE task_id=? AND status='completed' ORDER BY created DESC,rowid DESC LIMIT 1",[rest],|r|r.get(0)).optional().map_err(err)?;
        return Ok(report.unwrap_or_else(|| "尚无已完成报告。".into()));
    }
    if verb == "确认" {
        let body: Option<String> = db
            .query_row(
                "SELECT body FROM weixin_drafts WHERE id=?1 AND expires>?2",
                params![rest, now()],
                |r| r.get(0),
            )
            .optional()
            .map_err(err)?;
        let body: Value =
            serde_json::from_str(&body.ok_or("草案不存在、已执行或已过期。")?).map_err(err)?;
        let task = if body["kind"] == "ask" {
            let task = body["task"].as_str().ok_or("Invalid draft")?;
            public_task(db, task)?;
            crate::research::queue(
                db,
                task,
                body["goal"].as_str().ok_or("Invalid draft")?,
                false,
            )?;
            task.to_string()
        } else {
            let (card, market, symbol, name) =
                card(db, body["query"].as_str().ok_or("Invalid draft")?)?;
            let goal = body["goal"].as_str().ok_or("Invalid draft")?;
            let task:String=db.query_row("INSERT INTO research_tasks(id,instrument,stock_name,card,scope,goal,created,language,delivery_json) VALUES(lower(hex(randomblob(16))),?1,?2,?3,'{}',?4,?5,'zh-CN',?6) RETURNING id",params![format!("CN:{market}:{symbol}"),name,card,goal,now(),default_delivery(db)?],|r|r.get(0)).map_err(err)?;
            if body["kind"] == "schedule" {
                let schedule: crate::research::schedules::Schedule =
                    serde_json::from_value(body["schedule"].clone()).map_err(err)?;
                let due = crate::research::schedules::next_due(db, &schedule, now())?
                    .ok_or("计划没有下次执行时间。")?;
                db.execute("UPDATE research_tasks SET schedule_json=?2,schedule_enabled=1,next_due=?3 WHERE id=?1",params![task,body["schedule"].to_string(),due]).map_err(err)?;
            } else {
                crate::research::queue(db, &task, goal, false)?;
            }
            task
        };
        if body["kind"] != "schedule" {
            db.execute("INSERT INTO weixin_runs(run,task) SELECT id,task_id FROM research_runs WHERE task_id=? AND status='queued'",[&task]).map_err(err)?;
        }
        db.execute("DELETE FROM weixin_drafts WHERE id=?", [rest])
            .map_err(err)?;
        return Ok(format!(
            "{}\n任务：{task}\n可在 Agent 工作台或任务管理中查看。",
            if body["kind"] == "schedule" {
                "定时计划已保存，不会立即执行。"
            } else {
                "已加入研究队列。"
            }
        ));
    }
    if matches!(verb, "研究" | "追问" | "定时") {
        let (query, goal) = rest
            .split_once(char::is_whitespace)
            .ok_or("请提供股票/任务ID与研究要求。")?;
        let goal = goal.trim();
        if goal.is_empty() || goal.chars().count() > 4000 {
            return Err("研究要求需为 1–4000 字。".into());
        }
        if verb == "追问" {
            public_task(db, query)?;
            return draft(
                db,
                json!({"kind":"ask","task":query,"goal":goal}),
                &format!("追问任务 {query}：{goal}"),
            );
        }
        let (_, _, _, name) = card(db, query)?;
        if verb == "定时" {
            let mut parts = goal.splitn(3, char::is_whitespace);
            let kind = match parts.next() {
                Some("每天") => "daily",
                Some("工作日") => "weekdays",
                Some("交易日") => "trading_days",
                _ => return Err("格式：定时 002463 每天|工作日|交易日 16:00 研究要求".into()),
            };
            let time = parts.next().ok_or("请填写 HH:MM 执行时间。")?;
            let goal = parts.next().unwrap_or("").trim();
            if goal.is_empty() {
                return Err("请填写研究要求。".into());
            }
            let schedule = json!({"kind":kind,"time":time,"date":null,"weekdays":[],"timeZone":"Asia/Shanghai"});
            let parsed: crate::research::schedules::Schedule =
                serde_json::from_value(schedule.clone()).map_err(err)?;
            crate::research::schedules::next_due(db, &parsed, now())?.ok_or("无可用执行时间。")?;
            return draft(
                db,
                json!({"kind":"schedule","query":query,"goal":goal,"schedule":schedule}),
                &format!("{name}：{kind} {time} 北京时间\n{goal}"),
            );
        }
        return draft(
            db,
            json!({"kind":"research","query":query,"goal":goal}),
            &format!("研究 {name}：{goal}"),
        );
    }
    Ok(HELP.into())
}
