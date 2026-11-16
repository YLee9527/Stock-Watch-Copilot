use super::*;
fn plan() -> Plan {
    Plan {
        name: "fixture prospective rules".into(),
        horizons_trading_days: vec![20, 60, 120],
        benchmark_name: "fixture total-return benchmark".into(),
        benchmark_version: "fixture-only-1".into(),
        costs: Costs {
            commission_bps: 3.,
            minimum_commission_cny: 5.,
            sell_stamp_tax_bps: 5.,
            transfer_bps: 0.1,
            slippage_bps: vec![10., 30., 50.],
            participation_limit: 0.01,
        },
        sample_limit: 3,
        seed: "ABCDEF0123456789ABCDEF0123456789".into(),
        allow_unverified: false,
    }
}
fn storage() -> crate::storage::StorageDb {
    let path = std::env::temp_dir().join(format!(
        "selection-study-{}.sqlite",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let db = crate::storage::StorageDb::open(&path).unwrap();
    db.connection.execute("INSERT INTO app_settings(id,active_provider_id,fallback_provider_ids,refresh_interval_ms,auto_refresh_enabled,request_timeout_ms,near_price_threshold,updated_at) VALUES('default','sina','[]',3000,0,5000,0.01,'fixture')",[]).unwrap();
    db
}
fn baseline(db: &mut Connection) -> repository::SavedRun {
    let (input, mut request) = super::super::engine::tests::fixture();
    request.preview = true;
    repository::save(db, "study-base", input, request).unwrap()
}
fn create(
    db: &mut Connection,
    base: &repository::SavedRun,
    plan: Plan,
    key: &str,
    now: i64,
) -> Study {
    create_at(
        db,
        Create {
            baseline_run_id: base.id.clone(),
            request_key: key.into(),
            plan,
            confirmed: true,
        },
        now,
    )
    .unwrap()
}
fn later(
    db: &mut Connection,
    base: &repository::SavedRun,
    at: i64,
    key: &str,
) -> repository::SavedRun {
    let mut input = base.input.clone();
    input.quote_generation_id = key.into();
    input.membership_generation_id = format!("{key}-members");
    input.captured_at_ms = at;
    input.information_cutoff_ms = at;
    for row in &mut input.rows {
        for risk in &mut row.risks {
            risk.checked_at_ms = Some(at - 1);
            risk.valid_until_ms = Some(at + 10000);
        }
    }
    let mut run = repository::save(db, key, input, base.request.clone()).unwrap();
    // Controlled clock fixture only. Production creation never accepts an injected source timestamp.
    run.created_at_ms = at;
    db.execute(
        "UPDATE selection_runs SET created_at_ms=?1,payload=?2 WHERE id=?3",
        params![at, serde_json::to_string(&run).unwrap(), run.id],
    )
    .unwrap();
    run
}
#[test]
fn registration_is_confirmed_idempotent_and_changes_are_new_protocols() {
    let mut storage = storage();
    let db = &mut storage.connection;
    let base = baseline(db);
    let at = base.created_at_ms + 1000;
    let request = |confirmed| Create {
        baseline_run_id: base.id.clone(),
        request_key: "registration".into(),
        plan: plan(),
        confirmed,
    };
    assert!(create_at(db, request(false), at).is_err());
    let study = create_at(db, request(true), at).unwrap();
    assert!(!study.protocol.ai_evaluation);
    assert_eq!(
        create_at(db, request(true), at + 1000).unwrap().id,
        study.id
    );
    let mut changed = request(true);
    changed.plan.costs.commission_bps = 4.;
    assert!(create_at(db, changed, at + 1000)
        .unwrap_err()
        .contains("conflict"));
    let mut p = plan();
    p.costs.commission_bps = 4.;
    let next = create(db, &base, p, "registration-next", at + 2000);
    assert_ne!(next.fingerprint, study.fingerprint);
    assert_eq!(
        get(db, &study.id).unwrap().protocol.costs.commission_bps,
        3.
    );
    assert!(remove(db, &next.id, 1, true).is_err());
    assert!(remove(db, &next.id, 0, false).is_err());
    remove(db, &next.id, 0, true).unwrap();
    assert!(repository::get(db, &base.id).is_ok());
    let mut corrupt = study.clone();
    corrupt.protocol.sample_limit = 2;
    assert!(validate_study(&corrupt).is_err());
}
#[test]
fn sealed_inputs_require_later_new_matching_data_and_do_not_become_ai_evaluation() {
    let mut storage = storage();
    let db = &mut storage.connection;
    let base = baseline(db);
    let at = base.created_at_ms + 1000;
    let study = create(db, &base, plan(), "order", at);
    assert!(seal_at(db, &study.id, &base.id, true, at + 20).is_err());
    let current = later(db, &base, at + 10, "later-data");
    assert!(seal_at(db, &study.id, &current.id, false, at + 20).is_err());
    let sealed = seal_at(db, &study.id, &current.id, true, at + 20).unwrap();
    assert!(sealed.payload.formal_input);
    assert!(!sealed.payload.ai_evaluation_eligible);
    let mut tampered = sealed.clone();
    tampered.payload.sampling.selected[0].instrument_id = "CN:SH:600999".into();
    tampered.fingerprint = digest(&tampered.payload).unwrap();
    assert!(verify_input(&study, &tampered).is_err());
    assert_eq!(
        seal_at(db, &study.id, &current.id, true, at + 30)
            .unwrap()
            .id,
        sealed.id
    );
    let mut duplicate = later(db, &base, at + 35, "duplicate-generation");
    duplicate.input.quote_generation_id = current.input.quote_generation_id.clone();
    duplicate.input.membership_generation_id = current.input.membership_generation_id.clone();
    duplicate.result = super::super::engine::screen(&duplicate.input, &duplicate.request).unwrap();
    duplicate.fingerprint =
        super::super::engine::fingerprint(&duplicate.input, &duplicate.request).unwrap();
    db.execute(
        "UPDATE selection_runs SET fingerprint=?1,payload=?2 WHERE id=?3",
        params![
            duplicate.fingerprint,
            serde_json::to_string(&duplicate).unwrap(),
            duplicate.id
        ],
    )
    .unwrap();
    assert!(seal_at(db, &study.id, &duplicate.id, true, at + 40)
        .unwrap_err()
        .contains("already_sealed"));
    let mut changed = later(db, &base, at + 40, "changed-parameters");
    changed.request.conditions[0].min = Some(6.);
    changed.result = super::super::engine::screen(&changed.input, &changed.request).unwrap();
    changed.fingerprint =
        super::super::engine::fingerprint(&changed.input, &changed.request).unwrap();
    db.execute(
        "UPDATE selection_runs SET payload=?1 WHERE id=?2",
        params![serde_json::to_string(&changed).unwrap(), changed.id],
    )
    .unwrap();
    assert!(seal_at(db, &study.id, &changed.id, true, at + 50).is_err());
    let mut preview = later(db, &base, at + 60, "preview-data");
    preview.input.license_verified = false;
    preview.request.preview = true;
    preview.result = super::super::engine::screen(&preview.input, &preview.request).unwrap();
    preview.fingerprint =
        super::super::engine::fingerprint(&preview.input, &preview.request).unwrap();
    db.execute(
        "UPDATE selection_runs SET payload=?1 WHERE id=?2",
        params![serde_json::to_string(&preview).unwrap(), preview.id],
    )
    .unwrap();
    assert!(seal_at(db, &study.id, &preview.id, true, at + 70).is_err());
    let mut demonstration = plan();
    demonstration.allow_unverified = true;
    let demo = create(db, &base, demonstration, "preview-permitted", at);
    let input = seal_at(db, &demo.id, &preview.id, true, at + 70).unwrap();
    assert!(!input.payload.formal_input);
    assert!(!input.payload.ai_evaluation_eligible);
    let mut backwards = sealed.clone();
    backwards.payload.source.created_at_ms = at - 1;
    backwards.fingerprint = digest(&backwards.payload).unwrap();
    assert!(verify_input(&study, &backwards).is_err());
}
#[test]
fn sampling_includes_risk_and_list_strata_preserves_uncovered_groups_and_replays() {
    let mut storage = storage();
    let db = &mut storage.connection;
    let base = baseline(db);
    let study = create(db, &base, plan(), "sampling", base.created_at_ms + 1000);
    let mut run = base.clone();
    let prototype = run.input.rows[0].clone();
    run.input.rows.clear();
    for i in 0..60 {
        let mut row = prototype.clone();
        row.quote.symbol = format!("{:06}", 600000 + i);
        row.quote.instrument_id = format!("CN:SH:{}", row.quote.symbol);
        row.industry = Some(format!("fixture-industry-{}", i % 2));
        if i % 3 == 1 {
            row.risks.clear();
        } else if i % 3 == 2 {
            row.risks[0].state = super::super::types::RiskState::Excluded;
        }
        run.input.rows.push(row);
    }
    run.result = super::super::engine::screen(&run.input, &run.request).unwrap();
    let sample = sampling::draw(&run, &study.protocol).unwrap();
    assert_eq!(sample.population, 60);
    assert_eq!(sample.selected.len(), 3);
    assert!(!sample.all_strata_covered);
    assert!(sample.strata.iter().any(|s| s.selected == 0));
    assert!(sample
        .strata
        .iter()
        .any(|s| s.risk_state == super::super::types::RiskState::Excluded));
    assert_eq!(
        sample.strata.iter().map(|s| s.population).sum::<usize>(),
        60
    );
    assert_eq!(sample.strata.iter().map(|s| s.selected).sum::<usize>(), 3);
    run.input.rows.reverse();
    assert_eq!(sampling::draw(&run, &study.protocol).unwrap(), sample);
    let mut p = study.protocol.clone();
    p.sample_limit = 200;
    let all = sampling::draw(&run, &p).unwrap();
    assert_eq!(all.selected.len(), 60);
    assert!(all.all_strata_covered);
    assert!(all
        .strata
        .iter()
        .all(|s| s.within_stratum_expansion == Some(1.)));
}
#[test]
fn study_copies_survive_source_deletion_and_backup_but_reject_corrupt_or_old_partial_sets() {
    let mut storage = storage();
    let db = &mut storage.connection;
    let base = baseline(db);
    let at = base.created_at_ms + 1000;
    let study = create(db, &base, plan(), "backup", at);
    let current = later(db, &base, at + 10, "archived-data");
    let sealed = seal_at(db, &study.id, &current.id, true, at + 20).unwrap();
    assert_eq!(references(db, &base.id).unwrap(), 1);
    assert_eq!(references(db, &current.id).unwrap(), 1);
    assert!(super::super::handoff::delete(db, &base.id, 0, 0).is_err());
    super::super::handoff::delete(db, &base.id, 0, 1).unwrap();
    super::super::handoff::delete(db, &current.id, 0, 1).unwrap();
    assert!(get(db, &study.id).is_ok());
    verify_input(&study, &sealed).unwrap();
    assert!(!input_view(db, sealed).unwrap().original_reference_available);
    let manifest = storage
        .export_backup_manifest(serde_json::json!({}))
        .unwrap();
    storage.validate_backup(&manifest).unwrap();
    let mut bad = manifest.clone();
    bad.data.tables.get_mut("selection_study_inputs").unwrap()[0]
        .insert("study_id".into(), serde_json::json!("missing"));
    assert!(storage.validate_backup(&bad).is_err());
    storage.import_backup(&manifest).unwrap();
    assert!(get(&storage.connection, &study.id).is_ok());
    let mut old = manifest.clone();
    old.format_version = 5;
    old.data.tables.remove("selection_studies");
    old.data.tables.remove("selection_study_inputs");
    storage.import_backup(&old).unwrap();
    assert_eq!(
        storage
            .connection
            .query_row("SELECT count(*) FROM selection_studies", [], |r| r
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
}
