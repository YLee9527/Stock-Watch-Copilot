use super::types::*;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

pub const ENGINE_VERSION: &str = "selection-1";
pub const EXPERIMENTAL_VERSION: &str = "quote-conditions-1";
pub const RISK_ITEMS: [&str; 6] = [
    "listing",
    "riskWarning",
    "suspension",
    "audit",
    "disclosure",
    "solvency",
];

pub fn strategies() -> Vec<StrategyStatus> {
    [
        ("quote", "行情条件筛选（实验）", vec![]),
        (
            "qg",
            "质量成长",
            vec![
                "pitFinancials",
                "comparableValuation",
                "revisedFormulaValidation",
            ],
        ),
        (
            "tp",
            "行业强势与趋势回撤",
            vec![
                "adjustedHistory",
                "industryTotalReturn",
                "revisedFormulaValidation",
            ],
        ),
        (
            "dq",
            "红利质量",
            vec![
                "pitDividends",
                "capitalExpenditure",
                "revisedFormulaValidation",
            ],
        ),
        (
            "cfv",
            "现金创造与合理估值",
            vec!["cashFlow", "enterpriseValue", "formulaValidation"],
        ),
        (
            "oi",
            "经营改善观察",
            vec!["pitQuarterlyFinancials", "formulaValidation"],
        ),
        (
            "mr",
            "中期相对强度",
            vec![
                "adjustedHistory",
                "benchmarkTotalReturn",
                "formulaValidation",
            ],
        ),
        (
            "dg",
            "分红稳定与增长",
            vec!["pitDividends", "cashCoverage", "formulaValidation"],
        ),
        (
            "eo",
            "基本面支持的事件观察",
            vec!["primaryEventDocuments", "eventStateValidation"],
        ),
        (
            "fs",
            "行业专用：银行优先",
            vec!["sectorFinancials", "sectorRiskRules", "formulaValidation"],
        ),
    ]
    .into_iter()
    .map(|(id, name, dependencies)| StrategyStatus {
        id: id.into(),
        name: name.into(),
        version: if id == "quote" {
            EXPERIMENTAL_VERSION.into()
        } else {
            "research-0.2".into()
        },
        locked: id != "quote",
        dependencies: dependencies.into_iter().map(String::from).collect(),
    })
    .collect()
}

pub fn validate_request(request: &SelectionRequest) -> Result<(), String> {
    if let Some(draft) = &request.draft {
        super::drafts::validate_snapshot(draft)?;
    }
    if request.strategy_id != "quote" || request.strategy_version != EXPERIMENTAL_VERSION {
        return Err("strategy_data_or_formula_not_ready".into());
    }
    if !request.confirmed {
        return Err("confirm_conditions_before_running".into());
    }
    if request.boards.is_empty() {
        return Err("select_at_least_one_board".into());
    }
    if request.conditions.len() > 32 {
        return Err("too_many_conditions".into());
    }
    let mut fields = BTreeSet::new();
    for condition in &request.conditions {
        if !fields.insert(condition.field) {
            return Err("duplicate_condition_field".into());
        }
        if condition.min.is_none() && condition.max.is_none() {
            return Err("empty_condition".into());
        }
        if condition
            .min
            .into_iter()
            .chain(condition.max)
            .any(|n| !n.is_finite())
        {
            return Err("invalid_numeric_bound".into());
        }
        if matches!((condition.min, condition.max), (Some(a), Some(b)) if a > b) {
            return Err("minimum_exceeds_maximum".into());
        }
    }
    Ok(())
}

pub fn fingerprint(
    universe: &FrozenUniverse,
    request: &SelectionRequest,
) -> Result<String, String> {
    let mut universe = universe.clone();
    universe
        .rows
        .sort_by(|a, b| a.quote.instrument_id.cmp(&b.quote.instrument_id));
    for row in &mut universe.rows {
        row.risks.sort_by(|a, b| a.item.cmp(&b.item));
    }
    let mut request = request.clone();
    request.conditions.sort_by_key(|c| c.field);
    request.boards.sort_by_key(|b| format!("{b:?}"));
    request.boards.dedup();
    let bytes =
        serde_json::to_vec(&(ENGINE_VERSION, universe, request)).map_err(|e| e.to_string())?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

pub fn screen(
    universe: &FrozenUniverse,
    request: &SelectionRequest,
) -> Result<SelectionResult, String> {
    validate_request(request)?;
    if universe.version != 1 || !universe.complete {
        return Err("incomplete_snapshot_generation".into());
    }
    if universe.rows.len() > 50_000 {
        return Err("universe_too_large".into());
    }
    let mut ids = BTreeSet::new();
    if universe
        .rows
        .iter()
        .any(|r| !ids.insert(&r.quote.instrument_id))
    {
        return Err("duplicate_instrument".into());
    }
    let mut blockers = Vec::new();
    if universe.rows.is_empty() {
        blockers.push("empty_universe".into());
    }
    if !universe.license_verified {
        blockers.push("provider_license_not_verified".into());
    }
    if !universe.calendar_verified {
        blockers.push("calendar_not_verified".into());
    }
    if !universe.completed_session {
        blockers.push("close_not_verified".into());
    }
    if universe.mode == SnapshotMode::Intraday {
        blockers.push("intraday_preview_only".into());
    }
    if universe.mode == SnapshotMode::Unverified {
        blockers.push("snapshot_time_not_verified".into());
    }
    if universe.market_date.is_none() {
        blockers.push("quote_date_unknown".into());
    }
    if universe.information_cutoff_ms > universe.captured_at_ms {
        blockers.push("future_information_cutoff".into());
    }
    if universe
        .rows
        .iter()
        .any(|r| r.quote_date.is_none() || r.quote_date != universe.market_date)
    {
        blockers.push("mixed_or_unknown_quote_date".into());
    }
    if !request.preview && !blockers.is_empty() {
        return Err(format!("data_not_ready:{}", blockers.join(",")));
    }
    let formal_ready = blockers.is_empty();
    let mut coverage = Coverage {
        universe: universe.rows.len(),
        ..Coverage::default()
    };
    let mut candidates = Vec::with_capacity(universe.rows.len());
    for row in &universe.rows {
        let quote = &row.quote;
        let mut reasons = Vec::new();
        let identity_valid = quote.instrument_id == format!("CN:{}:{}", quote.market, quote.symbol)
            && matches!(quote.market.as_str(), "SH" | "SZ" | "BJ")
            && quote.symbol.len() == 6
            && quote.symbol.bytes().all(|b| b.is_ascii_digit());
        let eligible = identity_valid
            && row
                .board
                .as_ref()
                .is_some_and(|b| request.boards.contains(b))
            && row.listed_trading_days.is_some_and(|n| n >= 250);
        if !identity_valid {
            reasons.push("invalid_security_identity".into());
        }
        if row.board.is_none() {
            reasons.push("board_unknown".into());
        } else if !row
            .board
            .as_ref()
            .is_some_and(|b| request.boards.contains(b))
        {
            reasons.push("board_out_of_scope".into());
        }
        if row.listed_trading_days.is_none() {
            reasons.push("listing_age_unknown".into());
        } else if row.listed_trading_days.is_some_and(|n| n < 250) {
            reasons.push("listing_age_below_250".into());
        }
        if eligible {
            coverage.identity_eligible += 1;
        }
        let rules: Vec<_> = request
            .conditions
            .iter()
            .map(|condition| {
                let value = condition.field.value(quote);
                let state = match value {
                    None => RuleState::InsufficientData,
                    Some(v)
                        if condition.min.is_some_and(|n| v < n)
                            || condition.max.is_some_and(|n| v > n) =>
                    {
                        RuleState::Unmatched
                    }
                    Some(_) => RuleState::Matching,
                };
                RuleResult {
                    field: condition.field,
                    value,
                    min: condition.min,
                    max: condition.max,
                    state,
                }
            })
            .collect();
        let rule_state = if rules.iter().any(|r| r.state == RuleState::InsufficientData) {
            RuleState::InsufficientData
        } else if rules.iter().any(|r| r.state == RuleState::Unmatched) {
            RuleState::Unmatched
        } else {
            RuleState::Matching
        };
        let computable = rule_state != RuleState::InsufficientData
            && quote.price.is_some_and(|n| n.is_finite() && n > 0.);
        if !computable {
            reasons.push("quote_or_condition_data_missing".into());
        }
        if eligible && computable {
            coverage.computable += 1;
        }
        let risks = normalize_risks(&row.risks, universe.information_cutoff_ms);
        let risk_state = if risks.iter().any(|r| r.state == RiskState::Excluded)
            || quote.trading_status == "Suspended"
        {
            RiskState::Excluded
        } else if risks.iter().any(|r| r.state == RiskState::Unknown) {
            RiskState::Unknown
        } else {
            RiskState::Checked
        };
        if !computable
            || row.board.is_none()
            || row.listed_trading_days.is_none()
            || risk_state == RiskState::Unknown
        {
            *coverage
                .missing_by_industry
                .entry(row.industry.clone().unwrap_or_else(|| "unknown".into()))
                .or_default() += 1;
            *coverage
                .missing_by_market
                .entry(quote.market.clone())
                .or_default() += 1;
            let size = match quote.market_cap {
                Some(v) if v.is_finite() && v >= 100_000_000_000. => "100bnPlus",
                Some(v) if v.is_finite() && v >= 10_000_000_000. => "10to100bn",
                Some(v) if v.is_finite() && v > 0. => "below10bn",
                _ => "unknown",
            };
            *coverage.missing_by_size.entry(size.into()).or_default() += 1;
        }
        match risk_state {
            RiskState::Excluded => reasons.push("risk_excluded".into()),
            RiskState::Unknown => reasons.push("risk_unknown".into()),
            _ => (),
        }
        if eligible && computable && risk_state == RiskState::Checked {
            coverage.risk_checked += 1;
        }
        if rule_state == RuleState::Unmatched {
            reasons.push("conditions_unmatched".into());
        }
        let formal = formal_ready
            && eligible
            && computable
            && risk_state == RiskState::Checked
            && rule_state == RuleState::Matching;
        if formal {
            coverage.matching += 1;
        }
        let preview_eligible = identity_valid
            && computable
            && rule_state == RuleState::Matching
            && row
                .board
                .as_ref()
                .is_none_or(|b| request.boards.contains(b))
            && row.listed_trading_days.is_none_or(|n| n >= 250)
            && risk_state != RiskState::Excluded;
        if preview_eligible {
            coverage.preview_matching += 1;
        }
        if !formal {
            let primary = reasons
                .first()
                .cloned()
                .unwrap_or_else(|| "snapshot_not_ready".into());
            *coverage.primary_exclusions.entry(primary).or_default() += 1;
        }
        candidates.push(Candidate {
            instrument_id: quote.instrument_id.clone(),
            name: quote.name.clone(),
            market: quote.market.clone(),
            symbol: quote.symbol.clone(),
            industry: row.industry.clone(),
            rules,
            rule_state,
            risk_state,
            risks,
            reasons,
            formal,
            preview_eligible,
            evidence_state: "notReviewed".into(),
        });
    }
    // Sort values come only from the frozen input. All ties are broken by stable identity.
    let values: std::collections::BTreeMap<_, _> = universe
        .rows
        .iter()
        .map(|r| {
            (
                r.quote.instrument_id.as_str(),
                request.sort_by.value(&r.quote),
            )
        })
        .collect();
    candidates.sort_by(|a, b| {
        a.industry
            .cmp(&b.industry)
            .then_with(|| {
                match (
                    values[a.instrument_id.as_str()],
                    values[b.instrument_id.as_str()],
                ) {
                    (Some(x), Some(y)) => {
                        if request.descending {
                            y.total_cmp(&x)
                        } else {
                            x.total_cmp(&y)
                        }
                    }
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    _ => std::cmp::Ordering::Equal,
                }
            })
            .then_with(|| a.instrument_id.cmp(&b.instrument_id))
    });
    Ok(SelectionResult {
        engine_version: ENGINE_VERSION.into(),
        formal_ready,
        blockers,
        coverage,
        candidates,
    })
}

fn normalize_risks(input: &[RiskCheck], cutoff: i64) -> Vec<RiskCheck> {
    RISK_ITEMS
        .iter()
        .map(|item| {
            let rows: Vec<_> = input.iter().filter(|r| r.item == *item).collect();
            let Some(row) = rows.first().filter(|_| rows.len() == 1) else {
                return RiskCheck {
                    item: (*item).into(),
                    state: RiskState::Unknown,
                    source: None,
                    checked_at_ms: None,
                    valid_until_ms: None,
                    reason: "missing_or_duplicate_check".into(),
                };
            };
            let mut row = (*row).clone();
            if row
                .source
                .as_ref()
                .is_none_or(|s| !(s.starts_with("https://") || s.starts_with("http://")))
                || row.checked_at_ms.is_none_or(|t| t > cutoff || t <= 0)
                || row.valid_until_ms.is_none_or(|t| t < cutoff)
                || (matches!(*item, "listing" | "riskWarning" | "suspension")
                    && row.state == RiskState::NotApplicable)
            {
                row.state = RiskState::Unknown;
                row.reason = "unverified_expired_or_future_check".into();
            }
            row
        })
        .collect()
}

#[cfg(test)]
#[path = "tests.rs"]
pub(crate) mod tests;
