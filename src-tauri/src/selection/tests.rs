use super::*;
use crate::market_intelligence::{MarketScreenRow, MetricValue};

pub(crate) fn fixture() -> (FrozenUniverse, SelectionRequest) {
    let quote = MarketScreenRow {
        instrument_id: "CN:SH:600000".into(),
        market: "SH".into(),
        symbol: "600000".into(),
        name: "测试样本".into(),
        provider_symbol: "sh600000".into(),
        price: Some(10.),
        previous_close: Some(10.),
        change_amount: Some(0.),
        change_percent: Some(0.),
        volume: Some(1000.),
        amount: Some(10000.),
        turnover_rate: Some(1.),
        pe: MetricValue {
            status: "negative".into(),
            value: Some(-5.),
            basis: "test".into(),
        },
        pb: MetricValue {
            status: "missing".into(),
            value: None,
            basis: "test".into(),
        },
        market_cap: Some(1e10),
        float_market_cap: Some(1e10),
        trading_status: "Closed".into(),
        freshness: "Fresh".into(),
        source_updated_at: Some("2026-11-13T15:00:00+08:00".into()),
        fetched_at: "1".into(),
    };
    let row = Instrument {
        quote,
        board: Some(Board::Main),
        listed_trading_days: Some(300),
        industry: Some("test-industry".into()),
        industry_version: Some("test-1".into()),
        quote_date: Some("2026-11-13".into()),
        risks: RISK_ITEMS
            .iter()
            .map(|item| RiskCheck {
                item: (*item).into(),
                state: RiskState::Checked,
                source: Some("https://example.org/test-fixture".into()),
                checked_at_ms: Some(100),
                valid_until_ms: Some(1000),
                reason: "test-only".into(),
            })
            .collect(),
    };
    let universe = FrozenUniverse {
        version: 1,
        provider_id: "fixture".into(),
        node_id: "hs_a".into(),
        quote_generation_id: "q1".into(),
        membership_generation_id: "m1".into(),
        market_date: Some("2026-11-13".into()),
        information_cutoff_ms: 200,
        captured_at_ms: 200,
        mode: SnapshotMode::Close,
        complete: true,
        completed_session: true,
        calendar_verified: true,
        license_verified: true,
        rows: vec![row],
    };
    let request = SelectionRequest {
        strategy_id: "quote".into(),
        strategy_version: EXPERIMENTAL_VERSION.into(),
        boards: vec![Board::Main],
        conditions: vec![Condition {
            field: Field::Price,
            min: Some(5.),
            max: Some(15.),
            origin: ConditionOrigin::User,
        }],
        sort_by: Field::Price,
        descending: true,
        confirmed: true,
        preview: false,
        draft: None,
    };
    (universe, request)
}

#[test]
fn frozen_replay_and_order_are_independent_of_input_order() {
    let (mut universe, request) = fixture();
    let mut second = universe.rows[0].clone();
    second.quote.instrument_id = "CN:SH:600001".into();
    second.quote.symbol = "600001".into();
    universe.rows.push(second);
    let a = screen(&universe, &request).unwrap();
    let hash = fingerprint(&universe, &request).unwrap();
    universe.rows.reverse();
    universe.rows[0].risks.reverse();
    let b = screen(&universe, &request).unwrap();
    assert_eq!(
        serde_json::to_value(a).unwrap(),
        serde_json::to_value(b).unwrap()
    );
    assert_eq!(hash, fingerprint(&universe, &request).unwrap());
}

#[test]
fn incomplete_mixed_and_unknown_dates_cannot_form_formal_results() {
    let (mut u, mut r) = fixture();
    u.complete = false;
    assert!(screen(&u, &r).is_err());
    u.complete = true;
    u.rows[0].quote_date = Some("2026-11-12".into());
    assert!(screen(&u, &r)
        .unwrap_err()
        .contains("mixed_or_unknown_quote_date"));
    r.preview = true;
    let result = screen(&u, &r).unwrap();
    assert_eq!(result.coverage.matching, 0);
    assert_eq!(result.coverage.preview_matching, 1);
}

#[test]
fn missing_negative_and_zero_are_different() {
    let (mut u, mut r) = fixture();
    r.conditions = vec![Condition {
        field: Field::Pe,
        min: Some(-10.),
        max: Some(-1.),
        origin: ConditionOrigin::User,
    }];
    assert_eq!(screen(&u, &r).unwrap().coverage.matching, 1);
    u.rows[0].quote.pe.status = "missing".into();
    assert_eq!(
        screen(&u, &r).unwrap().candidates[0].rule_state,
        RuleState::InsufficientData
    );
    u.rows[0].quote.pe.status = "valid".into();
    u.rows[0].quote.pe.value = Some(0.);
    let result = screen(&u, &r).unwrap();
    assert_eq!(result.candidates[0].rule_state, RuleState::Unmatched);
    assert_eq!(result.coverage.computable, 1);
}

#[test]
fn expired_future_duplicate_and_missing_risks_never_mean_safe() {
    let (u, r) = fixture();
    for variant in 0..4 {
        let mut u = u.clone();
        match variant {
            0 => u.rows[0].risks[0].valid_until_ms = Some(199),
            1 => u.rows[0].risks[0].checked_at_ms = Some(201),
            2 => {
                let duplicate = u.rows[0].risks[0].clone();
                u.rows[0].risks.push(duplicate);
            }
            _ => u.rows[0].risks.clear(),
        }
        let result = screen(&u, &r).unwrap();
        assert_eq!(result.coverage.matching, 0);
        assert_eq!(result.candidates[0].risk_state, RiskState::Unknown);
        assert_eq!(result.coverage.missing_by_industry["test-industry"], 1);
    }
}

#[test]
fn risk_exclusions_and_out_of_scope_never_enter_preview() {
    let (mut u, mut r) = fixture();
    r.preview = true;
    u.rows[0].board = Some(Board::Star);
    assert_eq!(screen(&u, &r).unwrap().coverage.preview_matching, 0);
    u.rows[0].board = Some(Board::Main);
    u.rows[0].risks[0].state = RiskState::Excluded;
    assert_eq!(screen(&u, &r).unwrap().coverage.preview_matching, 0);
}

#[test]
fn unknown_identity_metadata_is_explicit_preview_only() {
    let (mut u, mut r) = fixture();
    r.preview = true;
    u.rows[0].board = None;
    u.rows[0].listed_trading_days = None;
    let result = screen(&u, &r).unwrap();
    assert_eq!(result.coverage.identity_eligible, 0);
    assert_eq!(result.coverage.preview_matching, 1);
    assert!(!result.candidates[0].formal);
    assert!(result.candidates[0]
        .reasons
        .contains(&"board_unknown".into()));
    assert_eq!(
        result.coverage.primary_exclusions.values().sum::<usize>(),
        1
    );
}

#[test]
fn invalid_drafts_and_unready_strategies_are_rejected() {
    let (u, mut r) = fixture();
    r.confirmed = false;
    assert!(screen(&u, &r).is_err());
    r.confirmed = true;
    r.conditions[0].min = Some(20.);
    assert!(screen(&u, &r).is_err());
    r.conditions[0].min = Some(5.);
    r.strategy_id = "qg".into();
    assert!(screen(&u, &r).is_err());
    assert_eq!(strategies().iter().filter(|s| s.locked).count(), 9);
}

#[test]
fn zero_match_is_success_and_funnel_counts_reconcile() {
    let (u, mut r) = fixture();
    r.conditions[0].max = Some(6.);
    let result = screen(&u, &r).unwrap();
    assert_eq!(result.coverage.matching, 0);
    assert_eq!(result.coverage.risk_checked, 1);
    assert_eq!(
        result.coverage.primary_exclusions.values().sum::<usize>() + result.coverage.matching,
        result.coverage.universe
    );
}

#[test]
fn intraday_license_and_calendar_gates_are_independent() {
    let (mut u, mut r) = fixture();
    u.mode = SnapshotMode::Intraday;
    u.license_verified = false;
    u.calendar_verified = false;
    assert!(screen(&u, &r).is_err());
    r.preview = true;
    let result = screen(&u, &r).unwrap();
    assert_eq!(result.blockers.len(), 3);
    assert_eq!(result.coverage.matching, 0);
}
