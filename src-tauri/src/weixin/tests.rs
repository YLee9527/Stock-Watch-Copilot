use super::*;
fn db() -> Connection {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE stock_cards(id TEXT PRIMARY KEY,market TEXT,symbol TEXT,name TEXT); INSERT INTO stock_cards VALUES('card','SZ','002463','沪电股份');").unwrap();
    crate::research::initialize(&db).unwrap();
    initialize(&db).unwrap();
    db
}
fn credential() -> Credential {
    Credential {
        token: "secret".into(),
        base: api::ORIGIN.into(),
        owner: "owner".into(),
        bot: "bot".into(),
        context: "context".into(),
    }
}
fn incoming(id: &str, from: &str, text: &str) -> Value {
    json!({"message_id":id,"from_user_id":from,"message_type":1,"message_state":2,"item_list":[{"type":1,"text_item":{"text":text}}]})
}
fn apply(db: &Connection, m: Value, commands: bool) {
    ingest(
        db,
        &json!({"msgs":[m],"get_updates_buf":"next"}),
        &credential(),
        commands,
    )
    .unwrap();
}
fn draft_id(db: &Connection) -> String {
    db.query_row("SELECT id FROM weixin_drafts LIMIT 1", [], |r| r.get(0))
        .unwrap()
}
fn count(db: &Connection, table: &str) -> i64 {
    db.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
        .unwrap()
}
#[test]
fn only_owner_text_is_accepted_and_inbox_is_durable_and_idempotent() {
    let db = db();
    apply(&db, incoming("1", "stranger", "研究 002463 核查增长"), true);
    assert_eq!(count(&db, "weixin_inbox"), 0);
    let mut group = incoming("2", "owner", "研究 002463 核查增长");
    group["group_id"] = json!("group");
    apply(&db, group, true);
    assert_eq!(count(&db, "weixin_inbox"), 0);
    for _ in 0..2 {
        apply(&db, incoming("3", "owner", "研究 002463 核查增长"), true);
    }
    assert_eq!(count(&db, "weixin_drafts"), 1);
    assert_eq!(count(&db, "weixin_outbox"), 1);
    assert_eq!(count(&db, "research_tasks"), 0);
    let cursor: String = db
        .query_row("SELECT cursor FROM weixin_config", [], |r| r.get(0))
        .unwrap();
    assert_eq!(cursor, "next");
}
#[test]
fn creation_requires_confirmation_and_does_not_duplicate_paid_runs() {
    let db = db();
    apply(&db, incoming("1", "owner", "研究 002463 核查增长"), true);
    let id = draft_id(&db);
    for m in ["2", "2", "3"] {
        apply(&db, incoming(m, "owner", &format!("确认 {id}")), true);
    }
    assert_eq!(count(&db, "research_tasks"), 1);
    assert_eq!(count(&db, "research_runs"), 1);
    assert_eq!(count(&db, "weixin_runs"), 1);
    let scope: String = db
        .query_row("SELECT scope FROM research_tasks", [], |r| r.get(0))
        .unwrap();
    assert_eq!(scope, "{}");
}
#[test]
fn schedules_share_wall_clock_validation_and_do_not_run_on_save() {
    let db = db();
    apply(
        &db,
        incoming("1", "owner", "定时 002463 每天 16:00 收盘复盘"),
        true,
    );
    let id = draft_id(&db);
    apply(&db, incoming("2", "owner", &format!("确认 {id}")), true);
    assert_eq!(count(&db, "research_tasks"), 1);
    assert_eq!(count(&db, "research_runs"), 0);
    let enabled: bool = db
        .query_row("SELECT schedule_enabled FROM research_tasks", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert!(enabled);
    apply(
        &db,
        incoming("3", "owner", "定时 002463 每天 25:00 收盘复盘"),
        true,
    );
    assert_eq!(count(&db, "weixin_drafts"), 0);
}
#[test]
fn disabled_commands_expired_drafts_and_failed_confirmation_do_not_create_work() {
    let db = db();
    apply(&db, incoming("1", "owner", "研究 002463 核查增长"), false);
    assert_eq!(count(&db, "weixin_drafts"), 0);
    apply(&db, incoming("2", "owner", "研究 002463 核查增长"), true);
    let id = draft_id(&db);
    db.execute("UPDATE weixin_drafts SET expires=0", [])
        .unwrap();
    apply(&db, incoming("3", "owner", &format!("确认 {id}")), true);
    assert_eq!(count(&db, "research_runs"), 0);
    apply(&db, incoming("4", "owner", "研究 002463 核查增长"), true);
    let id = draft_id(&db);
    db.execute("DELETE FROM stock_cards", []).unwrap();
    apply(&db, incoming("5", "owner", &format!("确认 {id}")), true);
    assert_eq!(count(&db, "research_tasks"), 0);
    assert_eq!(count(&db, "weixin_drafts"), 1);
}
#[test]
fn public_reports_are_deduplicated_and_private_data_never_leaves_app() {
    let db = db();
    db.execute(
        r#"UPDATE weixin_notification_settings SET settings='{"defaultTaskSuccess":true}'"#,
        [],
    )
    .unwrap();
    apply(&db, incoming("1", "owner", "研究 002463 核查增长"), true);
    let id = draft_id(&db);
    apply(&db, incoming("2", "owner", &format!("确认 {id}")), true);
    db.execute(
        "UPDATE research_runs SET status='completed',report='Public report'",
        [],
    )
    .unwrap();
    db.execute("UPDATE weixin_config SET results=1", [])
        .unwrap();
    collect_results(&db, &mut SummaryPlan::default()).unwrap();
    let n = count(&db, "weixin_outbox");
    let public_body: String = db
        .query_row(
            "SELECT body FROM weixin_outbox WHERE id LIKE 'result-%' AND status='pending'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(public_body.contains("Public report"));
    collect_results(&db, &mut SummaryPlan::default()).unwrap();
    assert_eq!(count(&db, "weixin_outbox"), n);
    db.execute("DELETE FROM weixin_outbox WHERE id LIKE 'result-%'", [])
        .unwrap();
    db.execute("UPDATE research_tasks SET scope='{\"position\":true}'", [])
        .unwrap();
    collect_results(&db, &mut SummaryPlan::default()).unwrap();
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM weixin_outbox WHERE status='pending'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        n - 1
    );
    let task: String = db
        .query_row("SELECT id FROM research_tasks", [], |r| r.get(0))
        .unwrap();
    assert!(commands::handle(&db, &format!("报告 {task}"), true).is_err());
    assert!(commands::handle(&db, &format!("追问 {task} 继续"), true).is_err());
}
#[test]
fn scheduled_result_waits_for_conversation_and_is_not_replayed_after_disconnect() {
    let db = db();
    apply(
        &db,
        incoming("draft", "owner", "研究 002463 核查增长"),
        true,
    );
    apply(
        &db,
        incoming("confirm", "owner", &format!("确认 {}", draft_id(&db))),
        true,
    );
    db.execute_batch(
        "DELETE FROM weixin_runs; DELETE FROM weixin_outbox;
        UPDATE research_runs SET status='completed',automatic=1,report='Public report',
        delivery_json='{\"success\":true,\"failure\":false,\"content\":\"summary\"}';",
    )
    .unwrap();

    assert_eq!(
        prepare_outbound(&db, false, &mut SummaryPlan::default()).unwrap(),
        None
    );
    assert_eq!(
        prepare_outbound(&db, false, &mut SummaryPlan::default()).unwrap(),
        None
    );
    assert_eq!(count(&db, "weixin_outbox"), 1);
    let (id, body) = prepare_outbound(&db, true, &mut SummaryPlan::default())
        .unwrap()
        .unwrap();
    assert!(body.contains("Public report"));
    assert_eq!(
        prepare_outbound(&db, true, &mut SummaryPlan::default()).unwrap(),
        None
    );
    db.execute(
        "UPDATE weixin_outbox SET status='pending' WHERE id=?",
        [&id],
    )
    .unwrap();

    reset_connection(&db).unwrap();
    assert_eq!(
        prepare_outbound(&db, true, &mut SummaryPlan::default()).unwrap(),
        None
    );
    let state: (String, String) = db
        .query_row(
            "SELECT status,body FROM weixin_outbox WHERE id=?",
            [&id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(state, ("cancelled".into(), String::new()));
}
#[test]
fn restart_and_restore_never_replay_unknown_deliveries() {
    let db = db();
    enqueue(&db, "test", "message").unwrap();
    db.execute("UPDATE weixin_outbox SET status='sending'", [])
        .unwrap();
    initialize(&db).unwrap();
    let status: String = db
        .query_row("SELECT status FROM weixin_outbox", [], |r| r.get(0))
        .unwrap();
    assert_eq!(status, "unknown");
    enqueue(&db, "pending", "message").unwrap();
    db.execute(
        "UPDATE weixin_config SET enabled=1,commands=1,results=1",
        [],
    )
    .unwrap();
    after_restore(&db).unwrap();
    let enabled: bool = db
        .query_row("SELECT enabled FROM weixin_config", [], |r| r.get(0))
        .unwrap();
    assert!(!enabled);
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM weixin_outbox WHERE status='pending'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        0
    );
}

#[test]
fn full_results_and_conditional_delivery_preserve_task_owned_preferences() {
    let db = db();
    db.execute(r#"UPDATE weixin_notification_settings SET settings='{"defaultTaskSuccess":true,"defaultTaskContent":"full"}'"#,[]).unwrap();
    apply(
        &db,
        incoming("full-1", "owner", "研究 002463 任意自由任务"),
        true,
    );
    let id = draft_id(&db);
    apply(
        &db,
        incoming("full-2", "owner", &format!("确认 {id}")),
        true,
    );
    let task: String = db
        .query_row("SELECT id FROM research_tasks", [], |r| r.get(0))
        .unwrap();
    db.execute(
        "UPDATE research_runs SET status='completed',report=?",
        ["报告内容。".repeat(1200)],
    )
    .unwrap();
    // Changing defaults cannot disable a task or a queued run's frozen preferences.
    db.execute("UPDATE weixin_config SET results=0", [])
        .unwrap();
    db.execute("UPDATE weixin_notification_settings SET settings='{}'", [])
        .unwrap();
    collect_results(&db, &mut SummaryPlan::default()).unwrap();
    let parts: i64 = db
        .query_row(
            "SELECT count(*) FROM weixin_outbox WHERE id LIKE 'result-%' AND status='pending'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(parts >= 3);
    let longest: i64 = db
        .query_row("SELECT max(length(body)) FROM weixin_outbox", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert!(longest <= 1800);
    let before = count(&db, "weixin_outbox");
    collect_results(&db, &mut SummaryPlan::default()).unwrap();
    assert_eq!(count(&db, "weixin_outbox"), before);
    crate::research::queue(&db, &task, "仅有重要变化时发送", false).unwrap();
    db.execute(
        "INSERT INTO weixin_runs SELECT id,task_id FROM research_runs WHERE status='queued'",
        [],
    )
    .unwrap();
    db.execute("UPDATE research_runs SET status='completed',report='No material change; saved locally',delivery_decision=0 WHERE status='queued'",[]).unwrap();
    collect_results(&db, &mut SummaryPlan::default()).unwrap();
    let suppressed: i64 = db
        .query_row(
            "SELECT count(*) FROM weixin_outbox WHERE id LIKE 'result-%' AND status='suppressed'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(suppressed, 1);
    let saved: i64 = db
        .query_row(
            "SELECT count(*) FROM research_runs WHERE report='No material change; saved locally'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(saved, 1);
}

#[test]
fn local_summary_waits_off_queue_then_enqueues_once_or_falls_back() {
    for output in [Some("• Selected report sentence.".to_string()), None] {
        let db = db();
        db.execute(
            r#"UPDATE weixin_notification_settings SET settings='{"defaultTaskSuccess":true}'"#,
            [],
        )
        .unwrap();
        apply(
            &db,
            incoming("summary-1", "owner", "研究 002463 核查增长"),
            true,
        );
        let id = draft_id(&db);
        apply(
            &db,
            incoming("summary-2", "owner", &format!("确认 {id}")),
            true,
        );
        let report = "研究正文。".repeat(400);
        db.execute(
            "UPDATE research_runs SET status='completed',report=?1",
            [&report],
        )
        .unwrap();

        let mut plan = SummaryPlan {
            enabled: true,
            ..Default::default()
        };
        collect_results(&db, &mut plan).unwrap();
        let candidate = plan
            .next
            .take()
            .expect("eligible report is submitted to the local worker");
        assert_eq!(candidate.report, report);
        let mut busy = SummaryPlan {
            enabled: true,
            busy: true,
            ..Default::default()
        };
        collect_results(&db, &mut busy).unwrap();
        assert!(busy.next.is_none());
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM weixin_outbox WHERE id LIKE 'result-%'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );

        let expected_local = output.is_some();
        let mut finished = SummaryPlan {
            enabled: true,
            finished: Some((candidate.run, output)),
            ..Default::default()
        };
        collect_results(&db, &mut finished).unwrap();
        let body: String = db
            .query_row(
                "SELECT body FROM weixin_outbox WHERE id LIKE 'result-%'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        if expected_local {
            assert!(body.contains("Selected report sentence."));
            assert!(body.contains("模型摘要"));
            assert!(!body.contains("研究正文"));
        } else {
            assert!(body.contains(&report.chars().take(1400).collect::<String>()));
            assert!(body.contains("内容已截取"));
        }
        assert_eq!(
            db.query_row("SELECT report FROM research_runs", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            report
        );
        let count_before = count(&db, "weixin_outbox");
        collect_results(&db, &mut finished).unwrap();
        assert_eq!(count(&db, "weixin_outbox"), count_before);
    }
}
