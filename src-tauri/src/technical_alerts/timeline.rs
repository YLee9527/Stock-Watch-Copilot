const OUTER_SELECT: &str = "SELECT source_type,source_id,source_rank,occurred_at,title_code,title_params_json,detail_code,detail_params_json,payload_json,tags_json";

pub(super) fn build_timeline_sql(source_types: &[String]) -> Option<String> {
    let selected =
        |source: &str| source_types.is_empty() || source_types.iter().any(|item| item == source);
    let cursor = |time: &str, rank: i64| {
        format!("(?2 IS NULL OR {time}<?2 OR ({time}=?2 AND {rank}<?3) OR ({time}=?2 AND {rank}=?3 AND id<?4))")
    };
    let mut branches = Vec::new();

    if selected("review_note") {
        branches.push(branch(
            "'review_note'",
            10,
            "occurred_at",
            "'timeline.review_note.title'",
            "'{}'",
            "'timeline.review_note.detail'",
            "json_object('content',content)",
            "payload_json",
            "tags_json",
            "stock_review_entries",
            &format!("entry_kind='review_note' AND {}", cursor("occurred_at", 10)),
        ));
    }
    if selected("plan_price_change") {
        branches.push(branch(
            "'plan_price_change'",
            60,
            "occurred_at",
            "'timeline.plan_price_change.title'",
            "'{}'",
            "'timeline.plan_price_change.detail'",
            "json_object('content',content)",
            "payload_json",
            "tags_json",
            "stock_review_entries",
            &format!(
                "entry_kind='plan_price_change' AND {}",
                cursor("occurred_at", 60)
            ),
        ));
    }
    if selected("trade") {
        branches.push(branch(
            "'trade'",
            70,
            "executed_at",
            "'timeline.trade.title'",
            "json_object('side',side)",
            "'timeline.trade.detail'",
            "json_object('quantity',quantity,'unitPrice',unit_price,'amount',amount,'note',note)",
            "'{}'",
            "'[]'",
            "stock_trades",
            &cursor("executed_at", 70),
        ));
    }
    if selected("price_alert") {
        branches.push(branch(
            "'price_alert'", 40, "created_at",
            "'timeline.price_alert.title'", "json_object('kind',alert_kind)",
            "'timeline.price_alert.detail'", "json_object('targetPrice',target_price,'currentPrice',current_price,'message',message)",
            "'{}'", "'[]'", "alert_events", &cursor("created_at", 40),
        ));
    }
    if selected("technical_alert") {
        branches.push(branch(
            "'technical_alert'",
            50,
            "triggered_at",
            "message_code",
            "message_params_json",
            "'timeline.technical_alert.detail'",
            "'{}'",
            "json_object('condition',json(condition_json),'evidence',json(evidence_json))",
            "'[]'",
            "technical_alert_events",
            &cursor("triggered_at", 50),
        ));
    }
    if selected("technical_ai_report") {
        branches.push(branch(
            "'technical_ai_report'",
            30,
            "analysis_completed_at",
            "'timeline.technical_ai_report.title'",
            "'{}'",
            "'timeline.technical_ai_report.detail'",
            "json_object('summary',summary)",
            "'{}'",
            "'[]'",
            "technical_ai_reports",
            &format!(
                "status='success' AND analysis_completed_at IS NOT NULL AND {}",
                cursor("analysis_completed_at", 30)
            ),
        ));
    }
    if selected("ai_report") {
        branches.push(branch(
            "'ai_report'",
            20,
            "analysis_completed_at",
            "'timeline.ai_report.title'",
            "'{}'",
            "'timeline.ai_report.detail'",
            "json_object('summary',summary)",
            "'{}'",
            "'[]'",
            "stock_analysis_reports",
            &format!(
                "status='success' AND analysis_completed_at IS NOT NULL AND {}",
                cursor("analysis_completed_at", 20)
            ),
        ));
    }

    (!branches.is_empty()).then(|| {
        format!(
            "{OUTER_SELECT} FROM ({}) ORDER BY occurred_at DESC,source_rank DESC,source_id DESC LIMIT ?6",
            branches.join(" UNION ALL ")
        )
    })
}

#[allow(clippy::too_many_arguments)]
fn branch(
    source_type: &str,
    source_rank: i64,
    occurred_at: &str,
    title_code: &str,
    title_params: &str,
    detail_code: &str,
    detail_params: &str,
    payload: &str,
    tags: &str,
    table: &str,
    filters: &str,
) -> String {
    format!(
        "SELECT * FROM (SELECT {source_type} source_type,id source_id,{source_rank} source_rank,{occurred_at} occurred_at,{title_code} title_code,{title_params} title_params_json,{detail_code} detail_code,{detail_params} detail_params_json,{payload} payload_json,{tags} tags_json FROM {table} WHERE stock_card_id=?1 AND {filters} ORDER BY {occurred_at} DESC,id DESC LIMIT ?5)"
    )
}

#[cfg(test)]
mod tests {
    use super::build_timeline_sql;

    #[test]
    fn only_builds_allowlisted_selected_branches() {
        let sql = build_timeline_sql(&["trade".into(), "not_a_source".into()]).unwrap();
        assert!(sql.contains("FROM stock_trades"));
        assert!(!sql.contains("technical_alert_events"));
        assert!(!sql.contains("not_a_source"));
    }

    #[test]
    fn keeps_fixed_rank_and_stable_outer_order() {
        let sql = build_timeline_sql(&[]).unwrap();
        assert!(sql.contains("70 source_rank"));
        assert!(sql.contains("10 source_rank"));
        assert!(sql.ends_with("ORDER BY occurred_at DESC,source_rank DESC,source_id DESC LIMIT ?6"));
    }
}
