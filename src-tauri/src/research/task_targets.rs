//! Flexible task input scopes; the user's instructions determine the report, not a task-type enum.
use super::{context, err};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Target {
    Stock { card: String },
    Lane { lane: String },
    Watchlist,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Delivery {
    pub success: bool,
    pub failure: bool,
    pub content: String,
}
impl Delivery {
    pub fn validate(&self) -> Result<(), String> {
        if !matches!(self.content.as_str(), "summary" | "full") {
            return Err("Choose summary or full task result".into());
        }
        Ok(())
    }
}
pub fn validate(db: &Connection, target: &Target) -> Result<(), String> {
    let exists = match target {
        Target::Stock { card } => db.query_row(
            "SELECT EXISTS(SELECT 1 FROM stock_cards WHERE id=? AND market IN ('SH','SZ','BJ'))",
            [card],
            |r| r.get::<_, bool>(0),
        ),
        Target::Lane { lane } => db.query_row(
            "SELECT EXISTS(SELECT 1 FROM stock_lanes WHERE id=?)",
            [lane],
            |r| r.get::<_, bool>(0),
        ),
        Target::Watchlist => return Ok(()),
    }
    .map_err(err)?;
    if !exists {
        return Err("Task data scope no longer exists; select it again".into());
    }
    Ok(())
}
pub fn identity(db: &Connection, target: &Target) -> Result<(String, String, String), String> {
    validate(db, target)?;
    match target {
        Target::Stock { card } => db
            .query_row(
                "SELECT 'CN:'||market||':'||symbol,name,id FROM stock_cards WHERE id=?",
                [card],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(err),
        Target::Lane { lane } => db
            .query_row(
                "SELECT 'TASK:LANE',name,'' FROM stock_lanes WHERE id=?",
                [lane],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(err),
        Target::Watchlist => Ok(("TASK:WATCHLIST".into(), "全部自选".into(), String::new())),
    }
}
pub fn snapshot(db: &Connection, target: &Target) -> Result<Value, String> {
    let lane = if let Target::Lane { lane } = target {
        Some(lane.as_str())
    } else {
        None
    };
    let mut stmt=db.prepare("SELECT id,market,symbol,name FROM stock_cards WHERE market IN ('SH','SZ','BJ') AND (?1 IS NULL OR lane_id=?1) ORDER BY lane_id,sort_order,id LIMIT 201").map_err(err)?;
    let rows = stmt
        .query_map(params![lane], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    let truncated = rows.len() > 200;
    let mut members = Vec::new();
    for (card, market, symbol, name) in rows.into_iter().take(200) {
        let data = context::snapshot(
            db,
            &format!("CN:{market}:{symbol}"),
            &card,
            &context::Scope::default(),
        )?;
        members.push(json!({"card":card,"market":market,"symbol":symbol,"name":name,"data":data}));
    }
    let missing = matches!(target, Target::Lane { .. })
        && !db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM stock_lanes WHERE id=?)",
                params![lane],
                |r| r.get::<_, bool>(0),
            )
            .map_err(err)?;
    Ok(
        json!({"target":target,"members":members,"truncated":truncated,"targetMissing":missing,"dataPolicy":"Public data only. Cached quotes retain their asOf/source/stale metadata; never describe an older close as live. Identify the trading date. Report missing data and empty/truncated scopes. Do not invent holdings, plans or transactions."}),
    )
}
pub fn for_task(db: &Connection, task: &str) -> Result<Option<Target>, String> {
    let raw: Option<String> = db
        .query_row(
            "SELECT target_json FROM research_tasks WHERE id=?",
            [task],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?
        .flatten();
    raw.map(|s| serde_json::from_str(&s).map_err(err))
        .transpose()
}

/// Local snapshots use the same task/run queue but need no model key or DSH runtime.
pub fn run_snapshots(db: &Connection) -> Result<Vec<(String, String)>, String> {
    let mut q=db.prepare("SELECT r.id,t.id,r.question,t.instrument,t.card,t.scope FROM research_runs r JOIN research_tasks t ON t.id=r.task_id WHERE r.status='queued' AND r.task_mode='snapshot' ORDER BY r.created,r.rowid LIMIT 5").map_err(err)?;
    let rows = q
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
            ))
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    let mut finished = Vec::new();
    for (run, task, goal, instrument, card, scope) in rows {
        let tx = db.unchecked_transaction().map_err(err)?;
        let data = (|| {
            if let Some(target) =
                for_task(&tx, &task)?.filter(|t| !matches!(t, Target::Stock { .. }))
            {
                snapshot(&tx, &target)
            } else {
                let scope: context::Scope = serde_json::from_str(&scope).map_err(err)?;
                let public = context::snapshot(&tx, &instrument, &card, &scope)?;
                Ok(
                    json!({"members":[{"name":tx.query_row("SELECT stock_name FROM research_tasks WHERE id=?",[&task],|r|r.get::<_,String>(0)).map_err(err)?,"instrument":instrument,"data":public}]}),
                )
            }
        })();
        let (status, report, error, data) = match data {
            Ok(data) => {
                let mut report=format!("## {goal}\n\n行情数据快照，不含 AI 分析。以下保留数据源原始时间；收盘数据不代表盘中实时行情。\n\n| 股票 | 价格 | 涨跌幅（%） | 数据时间 | 来源 | 状态 |\n| --- | --- | --- | --- | --- | --- |\n");
                for m in data["members"].as_array().into_iter().flatten() {
                    let q = &m["data"]["quote"];
                    let value = |v: &Value| {
                        if v.is_null() {
                            "未知".into()
                        } else {
                            v.as_str()
                                .map(str::to_string)
                                .unwrap_or_else(|| v.to_string())
                        }
                    };
                    report.push_str(&format!(
                        "| {} {} | {} | {} | {} | {} | {} |\n",
                        m["name"].as_str().unwrap_or("未知"),
                        m["symbol"]
                            .as_str()
                            .or_else(|| m["instrument"].as_str())
                            .unwrap_or(""),
                        value(&q["price"]),
                        value(&q["changePercent"]),
                        value(&q["asOf"]),
                        value(&q["source"]),
                        if q.is_null() {
                            "缺少行情"
                        } else if q["stale"] == true {
                            "缓存／过期"
                        } else {
                            "缓存快照"
                        }
                    ));
                }
                if data["members"].as_array().is_none_or(|m| m.is_empty()) {
                    report.push_str("\n当前范围没有可用的 A 股成员。\n");
                }
                if data["truncated"] == true {
                    report.push_str("\n范围超过200张卡片，本次仅列出前200张。\n");
                }
                if data["targetMissing"] == true {
                    report.push_str("\n原栏目已删除，无法取得成员。\n");
                }
                ("completed", report, String::new(), data)
            }
            Err(e) => ("failed", String::new(), e, Value::Null),
        };
        if tx.execute("UPDATE research_runs SET status=?2,report=?3,error=?4,snapshot=?5,started=unixepoch(),model='local-data-snapshot' WHERE id=?1 AND status='queued'",params![run,status,report,error,data.to_string()]).map_err(err)?==1{finished.push((run,status.into()));}
        tx.commit().map_err(err)?;
    }
    Ok(finished)
}

/// A delivery decision never suppresses report persistence or failure reporting.
pub fn should_deliver(raw: &str) -> bool {
    let raw = raw
        .trim()
        .strip_prefix("```json")
        .or_else(|| raw.trim().strip_prefix("```"))
        .unwrap_or(raw.trim())
        .trim()
        .trim_end_matches("```")
        .trim();
    serde_json::from_str::<Value>(raw)
        .ok()
        .and_then(|v| v["send_result"].as_bool())
        .unwrap_or(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE stock_lanes(id TEXT,name TEXT,sort_order INTEGER);INSERT INTO stock_lanes VALUES('lane','自选',0),('other','其他',1);CREATE TABLE stock_cards(id TEXT PRIMARY KEY,market TEXT,symbol TEXT,name TEXT,lane_id TEXT,sort_order INTEGER);INSERT INTO stock_cards VALUES('a','SZ','002463','旧成员','lane',0),('b','SH','600000','新成员','other',0);CREATE TABLE quote_cache(provider_id TEXT,market TEXT,symbol TEXT,price REAL,change_percent REAL,quote_updated_at TEXT,stale INTEGER,cached_at TEXT);INSERT INTO quote_cache VALUES('sina','SH','600000',10,1.2,'2026-11-17T15:00:00+08:00',0,'2026-11-17');").unwrap();
        crate::research::initialize(&db).unwrap();
        db
    }
    fn create(db: &Connection, target: Target) -> String {
        super::super::schedules::save(
            db,
            super::super::schedules::SaveSchedule {
                task: None,
                card: String::new(),
                goal: "每天比较本栏公开信息，并按我的要求编排报告".into(),
                language: "zh-CN".into(),
                schedule: super::super::schedules::Schedule {
                    kind: "daily".into(),
                    time: "18:00".into(),
                    date: None,
                    weekdays: vec![],
                    time_zone: "Asia/Shanghai".into(),
                },
                enabled: true,
                target: Some(target),
                delivery: Some(Delivery {
                    success: true,
                    failure: false,
                    content: "full".into(),
                }),
                task_mode: Some("snapshot".into()),
            },
            1_790_000_000,
        )
        .unwrap()
    }
    #[test]
    fn workspace_lane_research_queues_a_public_run_with_dynamic_members() {
        let db = db();
        let request = |lane: &str| super::super::CreateLaneResearch {
            lane: lane.into(),
            goal: "比较栏目内股票".into(),
            language: "zh-CN".into(),
            capabilities: Some(vec![]),
        };
        assert!(super::super::create_lane_research(&db, request("missing")).is_err());
        let task = super::super::create_lane_research(&db, request("lane")).unwrap();
        let (status, automatic, mode, scope): (String, bool, String, String) = db
            .query_row("SELECT r.status,r.automatic,r.task_mode,t.scope FROM research_runs r JOIN research_tasks t ON t.id=r.task_id WHERE t.id=?", [&task], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)))
            .unwrap();
        assert_eq!((status.as_str(), automatic, mode.as_str(), scope.as_str()), ("queued", false, "research", "{}"));
        let target = for_task(&db, &task).unwrap().unwrap();
        assert_eq!(target, Target::Lane { lane: "lane".into() });
        db.execute_batch("UPDATE stock_cards SET lane_id='other' WHERE id='a'; UPDATE stock_cards SET lane_id='lane' WHERE id='b';").unwrap();
        let data = snapshot(&db, &target).unwrap();
        let members = data["members"].as_array().unwrap();
        assert_eq!(members.len(), 1);
        assert_eq!(members[0]["symbol"], "600000");
    }
    #[test]
    fn dynamic_lane_members_and_delivery_are_frozen_per_run_without_a_model() {
        let db = db();
        let task = create(
            &db,
            Target::Lane {
                lane: "lane".into(),
            },
        );
        db.execute(
            "UPDATE stock_cards SET lane_id=CASE WHEN id='a' THEN 'other' ELSE 'lane' END",
            [],
        )
        .unwrap();
        crate::research::queue(&db, &task, "按任意用户标题输出", false).unwrap();
        db.execute(r#"UPDATE research_tasks SET delivery_json='{"success":false,"failure":false,"content":"summary"}'"#,[]).unwrap();
        let results = run_snapshots(&db).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].1, "completed");
        let (report, model, data, delivery): (String, String, String, String) = db
            .query_row(
                "SELECT report,model,snapshot,delivery_json FROM research_runs",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert!(report.contains("新成员"));
        assert!(!report.contains("旧成员"));
        assert!(report.contains("2026-11-17"));
        assert_eq!(model, "local-data-snapshot");
        assert_eq!(
            serde_json::from_str::<Value>(&data).unwrap()["members"][0]["symbol"],
            "600000"
        );
        assert!(serde_json::from_str::<Delivery>(&delivery).unwrap().success);
        assert!(run_snapshots(&db).unwrap().is_empty());
    }
    #[test]
    fn empty_scopes_are_reported_and_changing_a_saved_target_is_rejected() {
        let db = db();
        let task = create(&db, Target::Watchlist);
        db.execute("DELETE FROM stock_cards", []).unwrap();
        crate::research::queue(&db, &task, "快照", false).unwrap();
        run_snapshots(&db).unwrap();
        let report: String = db
            .query_row("SELECT report FROM research_runs", [], |r| r.get(0))
            .unwrap();
        assert!(report.contains("没有可用"));
        assert!(validate(
            &db,
            &Target::Lane {
                lane: "missing".into()
            }
        )
        .is_err());
        assert!(Delivery {
            success: true,
            failure: false,
            content: "unsupported".into()
        }
        .validate()
        .is_err());
    }
    #[test]
    fn conditional_delivery_defaults_to_sending_and_understands_json_fences() {
        assert!(!should_deliver(
            "```json\n{\"send_result\":false,\"report\":\"saved\"}\n```"
        ));
        assert!(should_deliver("{\"report\":\"saved\"}"));
        assert!(should_deliver("invalid result"));
    }
}

pub fn start_snapshots(app: tauri::AppHandle) {
    use tauri::Manager;
    tauri::async_runtime::spawn(async move {
        loop {
            let storage = app.state::<crate::storage::AppStorage>();
            match storage.with_db(|db| {
                super::schedules::enqueue_due(&db.connection)?;
                run_snapshots(&db.connection)
            }) {
                Ok(runs) => {
                    for (id, status) in runs {
                        super::schedules::notify_result(&app, &storage, &id, &status)
                    }
                }
                Err(e) => eprintln!("scheduled snapshot: {e}"),
            };
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        }
    });
}
