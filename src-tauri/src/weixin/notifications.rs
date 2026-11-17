//! Notification policy is separate from task-owned delivery preferences.
use super::{enqueue, err, now, WeixinState};
use crate::storage::AppStorage;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;
#[derive(Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub enabled: bool,
    pub near_buy: bool,
    pub near_sell: bool,
    pub buy_reached: bool,
    pub sell_reached: bool,
    pub technical: bool,
    pub allow_plan_prices: bool,
    pub threshold: f64,
    pub cooldown_minutes: u32,
    pub scope: String,
    pub lane_id: Option<String>,
    pub stock_ids: Vec<String>,
    pub include_change: bool,
    pub include_distance: bool,
    pub include_source: bool,
    pub include_time: bool,
    pub start_time: String,
    pub end_time: String,
    pub daily_limit: u32,
    pub event_ttl_seconds: u32,
    pub default_task_success: bool,
    pub default_task_failure: bool,
    pub default_task_content: String,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: false,
            near_buy: true,
            near_sell: true,
            buy_reached: false,
            sell_reached: false,
            technical: false,
            allow_plan_prices: false,
            threshold: 0.01,
            cooldown_minutes: 30,
            scope: "all".into(),
            lane_id: None,
            stock_ids: Vec::new(),
            include_change: true,
            include_distance: true,
            include_source: true,
            include_time: true,
            start_time: "00:00".into(),
            end_time: "23:59".into(),
            daily_limit: 30,
            event_ttl_seconds: 120,
            default_task_success: false,
            default_task_failure: false,
            default_task_content: "summary".into(),
        }
    }
}
fn valid_time(s: &str) -> bool {
    s.len() == 5
        && s.as_bytes()[2] == b':'
        && s.bytes()
            .enumerate()
            .all(|(i, c)| i == 2 || c.is_ascii_digit())
        && &s[..2] <= "23"
        && &s[3..] <= "59"
}
impl Settings {
    fn validate(&self, db: &Connection) -> Result<(), String> {
        if !self.threshold.is_finite()
            || !(0.001..=0.2).contains(&self.threshold)
            || !(1..=1440).contains(&self.cooldown_minutes)
            || !(1..=200).contains(&self.daily_limit)
            || !(30..=600).contains(&self.event_ttl_seconds)
            || !valid_time(&self.start_time)
            || !valid_time(&self.end_time)
            || !matches!(self.scope.as_str(), "all" | "stocks" | "lane")
            || !matches!(self.default_task_content.as_str(), "summary" | "full")
        {
            return Err("Invalid WeChat notification settings".into());
        }
        if self.stock_ids.len() > 500 {
            return Err("Select up to 500 stocks".into());
        }
        if self.scope == "stocks" && self.stock_ids.is_empty() {
            return Err("Select stocks for notifications".into());
        }
        if self.scope == "lane" {
            let exists: bool = db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM stock_lanes WHERE id=?)",
                    params![self.lane_id],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if !exists {
                return Err("Select an existing stock lane".into());
            }
        }
        Ok(())
    }
}
pub fn initialize(db: &Connection) -> Result<(), String> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS weixin_notification_settings(id INTEGER PRIMARY KEY CHECK(id=1),settings TEXT NOT NULL DEFAULT '{}',revision INTEGER NOT NULL DEFAULT 0,state_revision INTEGER NOT NULL DEFAULT 0,states TEXT NOT NULL DEFAULT '[]',since INTEGER NOT NULL DEFAULT 0);").map_err(err)?;
    db.execute("INSERT OR IGNORE INTO weixin_notification_settings(id,settings) SELECT 1,json_object('defaultTaskSuccess',json(CASE WHEN results=1 THEN 'true' ELSE 'false' END),'defaultTaskFailure',json(CASE WHEN results=1 THEN 'true' ELSE 'false' END)) FROM weixin_config",[]).map_err(err)?;
    for (name, decl) in [
        ("kind", "TEXT NOT NULL DEFAULT 'task'"),
        ("expires", "INTEGER"),
        ("priority", "INTEGER NOT NULL DEFAULT 0"),
        ("alert_key", "TEXT"),
    ] {
        let exists: bool = db
            .prepare("SELECT name FROM pragma_table_info('weixin_outbox') WHERE name=?")
            .map_err(err)?
            .exists([name])
            .map_err(err)?;
        if !exists {
            db.execute_batch(&format!(
                "ALTER TABLE weixin_outbox ADD COLUMN {name} {decl}"
            ))
            .map_err(err)?;
        }
    }
    Ok(())
}
pub fn load(db: &Connection) -> Result<(Settings, i64, i64, Value), String> {
    let (raw, rev, srev, states): (String, i64, i64, String) = db
        .query_row(
            "SELECT settings,revision,state_revision,states FROM weixin_notification_settings",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(err)?;
    Ok((
        serde_json::from_str(&raw).map_err(err)?,
        rev,
        srev,
        serde_json::from_str(&states).map_err(err)?,
    ))
}
#[tauri::command]
pub fn weixin_notification_settings(storage: State<'_, AppStorage>) -> Result<Value, String> {
    storage.with_db(|db|{let(c,r,s,states)=load(&db.connection)?;let mut stmt=db.connection.prepare("SELECT id,name FROM stock_lanes ORDER BY sort_order,id").map_err(err)?;let lanes=stmt.query_map([],|r|Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?}))).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;let mut stmt=db.connection.prepare("SELECT id,name FROM stock_cards WHERE market IN ('SH','SZ','BJ') ORDER BY name,id").map_err(err)?;let stocks=stmt.query_map([],|r|Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?}))).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;Ok(json!({"settings":c,"revision":r,"stateRevision":s,"states":states,"lanes":lanes,"stocks":stocks}))})
}
#[tauri::command]
pub fn weixin_notification_save(
    storage: State<'_, AppStorage>,
    state: State<'_, WeixinState>,
    settings: Settings,
    revision: i64,
) -> Result<(), String> {
    let mut g = state.session.lock().map_err(err)?;
    storage.with_db(|db|{settings.validate(&db.connection)?;let tx=db.connection.transaction().map_err(err)?;
  if tx.execute("UPDATE weixin_notification_settings SET settings=?1,revision=revision+1,since=unixepoch() WHERE revision=?2",params![serde_json::to_string(&settings).map_err(err)?,revision]).map_err(err)?!=1{return Err("Notification settings changed; reload before saving".into())}
  tx.execute("UPDATE weixin_config SET results=?",[settings.default_task_success]).map_err(err)?;
  tx.execute("UPDATE weixin_outbox SET status='cancelled' WHERE status='pending' AND kind!='task'",[]).map_err(err)?;
  tx.commit().map_err(err)})?;
    g.epoch += 1;
    Ok(())
}
fn window_open(c: &Settings, minutes: &str) -> bool {
    if c.start_time <= c.end_time {
        minutes >= c.start_time.as_str() && minutes <= c.end_time.as_str()
    } else {
        minutes >= c.start_time.as_str() || minutes <= c.end_time.as_str()
    }
}
fn has_capacity(db: &Connection, c: &Settings) -> Result<bool, String> {
    let clock: String = db
        .query_row("SELECT strftime('%H:%M','now','+8 hours')", [], |r| {
            r.get(0)
        })
        .map_err(err)?;
    let count:i64=db.query_row("SELECT count(*) FROM weixin_outbox WHERE kind!='task' AND status NOT IN ('suppressed','cancelled','expired') AND date(created,'unixepoch','+8 hours')=date('now','+8 hours')",[],|r|r.get(0)).map_err(err)?;
    Ok(window_open(c, &clock) && count < i64::from(c.daily_limit))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PriceCommit {
    revision: i64,
    state_revision: i64,
    states: Value,
    events: Vec<PriceEvent>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PriceEvent {
    key: String,
    id: String,
    card_id: String,
    kind: String,
    target_price: f64,
    quote_updated_at: String,
    body: String,
}
fn commit(db: &Connection, request: PriceCommit) -> Result<bool, String> {
    let (c, rev, srev, previous_states) = load(db)?;
    let active: bool = db
        .query_row("SELECT enabled FROM weixin_config", [], |r| r.get(0))
        .map_err(err)?;
    if !active
        || !c.enabled
        || !c.allow_plan_prices
        || rev != request.revision
        || srev != request.state_revision
        || !has_capacity(db, &c)?
    {
        return Ok(false);
    }
    if !request.states.is_array()
        || request.states.as_array().unwrap().len() > 10000
        || request.states.to_string().len() > 2_000_000
        || request.events.len() > 500
    {
        return Err("Price notification batch exceeds limit".into());
    }
    let tx = db.unchecked_transaction().map_err(err)?;
    let mut rejected = std::collections::HashSet::new();
    for e in request.events {
        if !has_capacity(&tx, &c)? {
            rejected.insert(e.key.clone());
            continue;
        }
        let enabled = match e.kind.as_str() {
            "near_buy" => c.near_buy,
            "near_sell" => c.near_sell,
            "buy_reached" => c.buy_reached,
            "sell_reached" => c.sell_reached,
            _ => false,
        };
        let buy = matches!(e.kind.as_str(), "near_buy" | "buy_reached");
        let target:Option<(Option<f64>,bool,String)>=tx.query_row("SELECT CASE WHEN ?2 THEN planned_buy_price ELSE planned_sell_price END,pinned,lane_id FROM stock_cards WHERE id=?1",params![e.card_id,buy],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(err)?;
        let Some((Some(target), _pinned, lane)) = target else {
            rejected.insert(e.key.clone());
            continue;
        };
        if !enabled
            || target != e.target_price
            || (c.scope == "stocks" && !c.stock_ids.contains(&e.card_id))
            || (c.scope == "lane" && c.lane_id.as_deref() != Some(&lane))
        {
            rejected.insert(e.key.clone());
            continue;
        }
        let age: Option<i64> = tx
            .query_row(
                "SELECT unixepoch()-unixepoch(?1)",
                [&e.quote_updated_at],
                |r| r.get(0),
            )
            .map_err(err)?;
        if !age.is_some_and(|a| a >= -5 && a <= i64::from(c.event_ttl_seconds))
            || e.id.len() > 300
            || e.body.chars().count() > 1800
        {
            rejected.insert(e.key.clone());
            continue;
        }
        enqueue(&tx, &e.id, &e.body)?;
        tx.execute("UPDATE weixin_outbox SET kind='price',priority=20,expires=?2 WHERE id=?1 AND status='pending'",params![e.id,now()+i64::from(c.event_ttl_seconds)]).map_err(err)?;
    }
    let mut states = request.states;
    if let Some(list) = states.as_array_mut() {
        list.retain_mut(|item| {
            let key = item["key"].as_str().unwrap_or("");
            if !rejected.contains(key) {
                return true;
            }
            if let Some(old) = previous_states
                .as_array()
                .and_then(|all| all.iter().find(|s| s["key"] == key))
            {
                *item = old.clone();
                true
            } else {
                false
            }
        });
    }
    tx.execute("UPDATE weixin_notification_settings SET states=?1,state_revision=state_revision+1 WHERE state_revision=?2",params![states.to_string(),srev]).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(true)
}
#[tauri::command]
pub fn weixin_price_commit(
    storage: State<'_, AppStorage>,
    state: State<'_, WeixinState>,
    request: PriceCommit,
) -> Result<bool, String> {
    let _g = state.session.lock().map_err(err)?;
    storage.with_db(|db| commit(&db.connection, request))
}
pub fn collect_technical(db: &Connection) -> Result<(), String> {
    let (c, _, _, _) = load(db)?;
    if !c.enabled || !c.technical || !has_capacity(db, &c)? {
        return Ok(());
    }
    let since: i64 = db
        .query_row("SELECT since FROM weixin_notification_settings", [], |r| {
            r.get(0)
        })
        .map_err(err)?;
    let mut s=db.prepare("SELECT e.id,c.name,e.market,e.symbol,e.interval,e.condition_json,e.evidence_json,e.triggered_at,e.subscription_id,e.completed_bar_time FROM technical_alert_events e JOIN stock_cards c ON c.id=e.stock_card_id JOIN technical_alert_subscriptions s ON s.id=e.subscription_id WHERE s.enabled=1 AND s.current_revision_id=e.revision_id AND unixepoch(e.completed_bar_time)<=unixepoch() AND unixepoch(e.completed_bar_time)>=unixepoch()-CASE WHEN e.interval='1d' THEN 129600 ELSE CAST(e.interval AS INTEGER)*120 END AND unixepoch(e.triggered_at)>=?1 AND unixepoch(e.triggered_at)>=unixepoch()-?2 AND (?3!='stocks' OR c.id IN (SELECT value FROM json_each(?5))) AND (?3!='lane' OR c.lane_id=?4) AND NOT EXISTS(SELECT 1 FROM weixin_outbox o WHERE o.id='technical-'||e.id) ORDER BY e.completed_bar_time DESC,e.triggered_at DESC LIMIT 10").map_err(err)?;
    let rows = s
        .query_map(
            params![
                since,
                c.event_ttl_seconds,
                c.scope,
                c.lane_id,
                serde_json::to_string(&c.stock_ids).map_err(err)?
            ],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?,
                ))
            },
        )
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    for (id, name, market, symbol, interval, condition, evidence, time, subscription, bar_time) in
        rows
    {
        if !has_capacity(db, &c)? {
            break;
        }
        let alert_key = format!("technical-{subscription}");
        let recent:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM weixin_outbox WHERE alert_key=?1 AND created>?2 AND status NOT IN ('cancelled','expired'))",params![alert_key,now()-i64::from(c.cooldown_minutes)*60],|r|r.get(0)).map_err(err)?;
        if recent {
            continue;
        }
        let condition: Value = serde_json::from_str(&condition).map_err(err)?;
        let evidence: Value = serde_json::from_str(&evidence).map_err(err)?;
        let label = match condition["kind"].as_str().unwrap_or("") {
            "resistance_breakout" => "放量突破压力",
            "support_hold" => "支撑企稳",
            "support_breakdown" => "放量跌破支撑",
            "volume_expansion" => "成交量放大",
            "macd_cross" => "MACD 交叉",
            "ma_cross" => "均线交叉",
            _ => "技术条件满足",
        };
        let mut body = format!(
            "技术条件提醒\n{name} · {market} {symbol}\n条件：{label} · {interval}\n确认收盘价：{}",
            evidence["close"]
        );
        if c.include_time {
            body.push_str(&format!("\nK线时间：{bar_time}\n触发时间：{time}"));
        }
        if c.include_source {
            body.push_str("\n依据：应用内已订阅技术条件及已完成K线；详情见股票技术分析。");
        }
        let id = format!("technical-{id}");
        enqueue(db, &id, &body)?;
        db.execute("UPDATE weixin_outbox SET kind='technical',priority=10,expires=?2,alert_key=?3 WHERE id=?1",params![id,now()+i64::from(c.event_ttl_seconds),alert_key]).map_err(err)?;
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_clock_and_handles_overnight_window() {
        assert!(!valid_time("24:00"));
        assert!(!valid_time("９:30"));
        let c = Settings {
            start_time: "22:00".into(),
            end_time: "06:00".into(),
            ..Settings::default()
        };
        assert!(window_open(&c, "23:30"));
        assert!(window_open(&c, "05:00"));
        assert!(!window_open(&c, "12:00"));
    }
}

#[cfg(test)]
mod delivery_tests {
    use super::*;
    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE stock_lanes(id TEXT,name TEXT);CREATE TABLE stock_cards(id TEXT PRIMARY KEY,market TEXT,symbol TEXT,name TEXT,planned_buy_price REAL,planned_sell_price REAL,pinned INTEGER,lane_id TEXT);INSERT INTO stock_cards VALUES('c','SZ','002463','测试股',100,110,0,'lane'),('d','SZ','000001','测试二',100,110,0,'lane'),('e','SH','600000','测试三',100,110,0,'lane');").unwrap();
        crate::research::initialize(&db).unwrap();
        super::super::initialize(&db).unwrap();
        db.execute("UPDATE weixin_config SET enabled=1", [])
            .unwrap();
        db
    }
    fn configure(db: &Connection, mut c: Settings) {
        c.start_time = "00:00".into();
        c.end_time = "23:59".into();
        db.execute(
            "UPDATE weixin_notification_settings SET settings=?",
            [serde_json::to_string(&c).unwrap()],
        )
        .unwrap();
    }
    fn request(db: &Connection, id: &str) -> PriceCommit {
        let stamp: String = db
            .query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
                r.get(0)
            })
            .unwrap();
        PriceCommit {
            revision: 0,
            state_revision: 0,
            states: json!([{ "key":format!("{id}:near_buy:100"),"inRange":true,"enteredAt":stamp,"lastQueuedAt":stamp}]),
            events: vec![PriceEvent {
                key: format!("{id}:near_buy:100"),
                id: format!("price-{id}"),
                card_id: id.into(),
                kind: "near_buy".into(),
                target_price: 100.,
                quote_updated_at: stamp,
                body: "计划价提醒".into(),
            }],
        }
    }
    fn count(db: &Connection) -> i64 {
        db.query_row(
            "SELECT count(*) FROM weixin_outbox WHERE status='pending'",
            [],
            |r| r.get(0),
        )
        .unwrap()
    }
    #[test]
    fn consent_scope_and_revision_protect_transactional_price_delivery() {
        let db = db();
        configure(
            &db,
            Settings {
                enabled: true,
                ..Settings::default()
            },
        );
        assert!(!commit(&db, request(&db, "c")).unwrap());
        assert_eq!(count(&db), 0);
        configure(
            &db,
            Settings {
                enabled: true,
                allow_plan_prices: true,
                scope: "stocks".into(),
                stock_ids: vec!["d".into()],
                ..Settings::default()
            },
        );
        assert!(commit(&db, request(&db, "c")).unwrap());
        assert_eq!(count(&db), 0);
        configure(
            &db,
            Settings {
                enabled: true,
                allow_plan_prices: true,
                ..Settings::default()
            },
        );
        let mut r = request(&db, "c");
        r.state_revision = 1;
        assert!(commit(&db, r).unwrap());
        assert_eq!(count(&db), 1);
        assert!(!commit(&db, request(&db, "c")).unwrap());
        assert_eq!(count(&db), 1);
    }
    #[test]
    fn stale_quotes_are_not_queued_or_marked_notified_and_daily_capacity_allows_partial_batches() {
        let db = db();
        configure(
            &db,
            Settings {
                enabled: true,
                allow_plan_prices: true,
                daily_limit: 2,
                ..Settings::default()
            },
        );
        let mut stale = request(&db, "c");
        stale.events[0].quote_updated_at = "2000-01-01T00:00:00Z".into();
        assert!(commit(&db, stale).unwrap());
        assert_eq!(count(&db), 0);
        assert_eq!(load(&db).unwrap().3, json!([]));
        let mut r = request(&db, "c");
        r.state_revision = 1;
        for id in ["d", "e"] {
            let extra = request(&db, id);
            r.states
                .as_array_mut()
                .unwrap()
                .extend(extra.states.as_array().unwrap().clone());
            r.events.extend(extra.events);
        }
        assert!(commit(&db, r).unwrap());
        assert_eq!(count(&db), 2);
        assert_eq!(load(&db).unwrap().3.as_array().unwrap().len(), 2);
        let (priority, expires): (i64, i64) = db
            .query_row(
                "SELECT priority,expires FROM weixin_outbox LIMIT 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(priority, 20);
        assert!(expires >= now());
    }
    #[test]
    fn technical_events_are_independent_of_system_notification_status_and_have_their_own_cooldown()
    {
        let db = db();
        configure(
            &db,
            Settings {
                enabled: true,
                technical: true,
                ..Settings::default()
            },
        );
        db.execute_batch("CREATE TABLE technical_alert_subscriptions(id TEXT,enabled INTEGER,current_revision_id TEXT);INSERT INTO technical_alert_subscriptions VALUES('sub',1,'rev');CREATE TABLE technical_alert_events(id TEXT,stock_card_id TEXT,subscription_id TEXT,revision_id TEXT,market TEXT,symbol TEXT,interval TEXT,condition_json TEXT,evidence_json TEXT,triggered_at TEXT,notification_status TEXT,completed_bar_time TEXT);INSERT INTO technical_alert_events VALUES('a','c','sub','rev','SZ','002463','1d','{\"kind\":\"macd_cross\"}','{\"close\":100}',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'suppressed',strftime('%Y-%m-%dT%H:%M:%fZ','now'));").unwrap();
        collect_technical(&db).unwrap();
        assert_eq!(count(&db), 1);
        db.execute("INSERT INTO technical_alert_events SELECT 'b',stock_card_id,subscription_id,revision_id,market,symbol,interval,condition_json,evidence_json,triggered_at,notification_status,completed_bar_time FROM technical_alert_events LIMIT 1",[]).unwrap();
        collect_technical(&db).unwrap();
        assert_eq!(count(&db), 1);
    }
}
