//! Provider-neutral financial inputs. These checks do not certify a supplier or unlock a strategy.
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const VERSION: &str = "pit-financials-1";
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Metric {
    Revenue,
    ParentNetProfit,
    AdjustedParentNetProfit,
    OperatingCashFlow,
    Equity,
    Receivables,
    Inventory,
    Debt,
    CapitalExpenditure,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Basis {
    Consolidated,
    ParentCompany,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PeriodKind {
    YearToDate,
    Instant,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Knowledge {
    PublishedHistory,
    ObservedSystem,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fact {
    pub instrument_id: String,
    pub metric: Metric,
    pub fiscal_year: i32,
    pub quarter: u8,
    pub period_kind: PeriodKind,
    pub period_end_ms: i64,
    pub basis: Basis,
    /// Explicit provider definition, including attribution. Different definitions cannot be combined.
    pub definition_id: String,
    pub currency: String,
    pub raw_value: Option<f64>,
    pub unit_multiplier: f64,
    pub published_at_ms: Option<i64>,
    /// For date-only publications this must be a verified next-session availability timestamp.
    pub conservative_available_at_ms: Option<i64>,
    pub availability_calendar_version: Option<String>,
    pub publication_time_precise: bool,
    pub available_at_ms: i64,
    pub fetched_at_ms: i64,
    pub revision_id: String,
    pub source_id: String,
    pub source_url: String,
    pub source_location: String,
    pub original_verified: bool,
    pub research_use_verified: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Derived {
    pub formula_version: String,
    pub instrument_id: String,
    pub metric: Metric,
    pub basis: Basis,
    pub definition_id: String,
    pub fiscal_year: i32,
    pub quarter: u8,
    pub value: f64,
    pub currency: String,
    pub source_revisions: Vec<String>,
    pub retrospective_download: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Query {
    pub source_id: String,
    pub instrument_id: String,
    pub metric: Metric,
    pub basis: Basis,
    pub definition_id: String,
    pub fiscal_year: i32,
    pub quarter: u8,
    pub cutoff_ms: i64,
    pub knowledge: Knowledge,
}

/// Only a real provider with independently established permissions may populate these facts.
/// A company-list title or a model extraction alone cannot set original_verified.
pub trait FinancialDataProvider {
    fn id(&self) -> &str;
    fn facts(&self, instrument_id: &str) -> Result<Vec<Fact>, String>;
}
fn valid_identity(id: &str) -> bool {
    id.strip_prefix("CN:")
        .and_then(|s| s.split_once(':'))
        .is_some_and(|(m, s)| {
            matches!(m, "SH" | "SZ" | "BJ") && s.len() == 6 && s.bytes().all(|b| b.is_ascii_digit())
        })
}
fn is_instant(metric: Metric) -> bool {
    matches!(
        metric,
        Metric::Equity | Metric::Receivables | Metric::Inventory | Metric::Debt
    )
}
pub fn validate(facts: &[Fact]) -> Result<(), String> {
    if facts.len() > 10000 {
        return Err("financial_fact_limit".into());
    }
    let mut revisions = BTreeSet::new();
    for f in facts {
        let url = reqwest::Url::parse(&f.source_url).map_err(|_| "financial_source_url")?;
        if !valid_identity(&f.instrument_id)
            || !(1900..=2200).contains(&f.fiscal_year)
            || !(1..=4).contains(&f.quarter)
            || (f.period_kind == PeriodKind::Instant) != is_instant(f.metric)
            || f.currency != "CNY"
            || !matches!(
                f.unit_multiplier,
                1.0 | 1000.0 | 10000.0 | 1000000.0 | 100000000.0
            )
            || f.raw_value
                .is_some_and(|v| !v.is_finite() || !(v * f.unit_multiplier).is_finite())
            || f.period_end_ms <= 0
            || f.period_end_ms > f.available_at_ms
            || f.published_at_ms.is_some_and(|v| v < f.period_end_ms)
            || f.conservative_available_at_ms.is_some_and(|v| {
                v < f.period_end_ms
                    || f.availability_calendar_version
                        .as_ref()
                        .is_none_or(|s| s.trim().is_empty())
            })
            || f.available_at_ms <= 0
            || f.fetched_at_ms < f.available_at_ms
            || f.published_at_ms
                .is_some_and(|v| v <= 0 || v > f.available_at_ms)
            || (f.publication_time_precise && f.published_at_ms.is_none())
            || (!f.publication_time_precise && f.published_at_ms.is_some())
            || f.conservative_available_at_ms
                .is_some_and(|v| v <= 0 || v > f.available_at_ms)
            || url.scheme() != "https"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.host_str().is_none()
            || [
                &f.definition_id,
                &f.revision_id,
                &f.source_id,
                &f.source_location,
            ]
            .iter()
            .any(|s| s.trim().is_empty() || s.len() > 1000)
            || !revisions.insert((
                f.instrument_id.clone(),
                f.source_id.clone(),
                f.revision_id.clone(),
                f.metric as u8,
                f.fiscal_year,
                f.quarter,
                f.basis as u8,
                f.definition_id.clone(),
            ))
        {
            return Err("financial_fact_invalid_or_duplicate".into());
        }
    }
    Ok(())
}

/// Missing values and unknown public timing remain unavailable; they never fall back to older facts.
pub fn select<'a>(facts: &'a [Fact], q: &Query) -> Result<Option<&'a Fact>, String> {
    validate(facts)?;
    if !valid_identity(&q.instrument_id)
        || !(1..=4).contains(&q.quarter)
        || !(1900..=2200).contains(&q.fiscal_year)
        || q.cutoff_ms <= 0
        || q.definition_id.trim().is_empty()
        || q.source_id.trim().is_empty()
    {
        return Err("financial_query_invalid".into());
    }
    let mut eligible: Vec<_> = facts
        .iter()
        .filter(|f| {
            f.source_id == q.source_id
                && f.instrument_id == q.instrument_id
                && f.metric == q.metric
                && f.basis == q.basis
                && f.definition_id == q.definition_id
                && f.fiscal_year == q.fiscal_year
                && f.quarter == q.quarter
        })
        .filter_map(|f| {
            let known = if f.publication_time_precise {
                f.published_at_ms
            } else {
                f.conservative_available_at_ms
            }?;
            (known <= q.cutoff_ms
                && (q.knowledge == Knowledge::PublishedHistory || f.available_at_ms <= q.cutoff_ms))
                .then_some((known, f))
        })
        .collect();
    eligible.sort_by_key(|(known, _)| *known);
    let Some((latest, fact)) = eligible.last() else {
        return Ok(None);
    };
    // Simultaneous conflicting versions/sources are unresolved, not broken by arbitrary revision IDs.
    if eligible.iter().filter(|(known, _)| known == latest).count() != 1 {
        return Err("financial_revision_conflict".into());
    }
    if !fact.original_verified || !fact.research_use_verified {
        return Err("financial_source_not_verified".into());
    }
    Ok(Some(fact))
}
fn combine(q: &Query, terms: &[(&Fact, f64)], formula: &str) -> Result<Option<Derived>, String> {
    if terms
        .iter()
        .any(|(f, _)| f.currency != "CNY" || f.period_kind != PeriodKind::YearToDate)
    {
        return Err("financial_period_not_comparable".into());
    }
    if terms.iter().any(|(f, _)| f.raw_value.is_none()) {
        return Ok(None);
    }
    let value = terms
        .iter()
        .map(|(f, sign)| f.raw_value.unwrap() * f.unit_multiplier * sign)
        .sum::<f64>();
    if !value.is_finite() {
        return Err("financial_calculation_overflow".into());
    }
    Ok(Some(Derived {
        formula_version: format!("{VERSION}:{formula}"),
        instrument_id: q.instrument_id.clone(),
        metric: q.metric,
        basis: q.basis,
        definition_id: q.definition_id.clone(),
        fiscal_year: q.fiscal_year,
        quarter: q.quarter,
        value,
        currency: "CNY".into(),
        source_revisions: terms
            .iter()
            .map(|(f, _)| format!("{}:{}", f.source_id, f.revision_id))
            .collect(),
        retrospective_download: terms.iter().any(|(f, _)| f.available_at_ms > q.cutoff_ms),
    }))
}
pub fn ttm(facts: &[Fact], q: &Query) -> Result<Option<Derived>, String> {
    if is_instant(q.metric) {
        return Err("financial_ttm_requires_flow".into());
    }
    let Some(current) = select(facts, q)? else {
        return Ok(None);
    };
    if q.quarter == 4 {
        return combine(q, &[(current, 1.)], "ttm-annual");
    }
    let mut annual = q.clone();
    annual.fiscal_year -= 1;
    annual.quarter = 4;
    let mut prior = q.clone();
    prior.fiscal_year -= 1;
    match (select(facts, &annual)?, select(facts, &prior)?) {
        (Some(a), Some(p)) => combine(
            q,
            &[(a, 1.), (current, 1.), (p, -1.)],
            "ttm-annual-plus-ytd-minus-prior-ytd",
        ),
        _ => Ok(None),
    }
}
pub fn single_quarter(facts: &[Fact], q: &Query) -> Result<Option<Derived>, String> {
    if is_instant(q.metric) {
        return Err("financial_quarter_requires_flow".into());
    }
    let Some(current) = select(facts, q)? else {
        return Ok(None);
    };
    if q.quarter == 1 {
        return combine(q, &[(current, 1.)], "single-q1");
    }
    let mut prior = q.clone();
    prior.quarter -= 1;
    match select(facts, &prior)? {
        Some(p) => combine(
            q,
            &[(current, 1.), (p, -1.)],
            "single-quarter-ytd-difference",
        ),
        None => Ok(None),
    }
}
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "state", content = "value", rename_all = "camelCase")]
pub enum Growth {
    PositiveBase(f64),
    Turnaround,
    LossNarrowing,
    LossWidening,
    NonPositiveBase,
}
pub fn growth(current: f64, prior: f64) -> Result<Growth, String> {
    if !current.is_finite() || !prior.is_finite() {
        return Err("financial_growth_non_finite".into());
    }
    if prior > 0. {
        let value = current / prior - 1.;
        if !value.is_finite() {
            return Err("financial_calculation_overflow".into());
        }
        return Ok(Growth::PositiveBase(value));
    }
    Ok(if prior < 0. && current > 0. {
        Growth::Turnaround
    } else if prior < 0. && current < 0. && current > prior {
        Growth::LossNarrowing
    } else if prior < 0. && current < prior {
        Growth::LossWidening
    } else {
        Growth::NonPositiveBase
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fact(year: i32, quarter: u8, value: Option<f64>, published: i64, revision: &str) -> Fact {
        Fact {
            instrument_id: "CN:SH:600000".into(),
            metric: Metric::Revenue,
            fiscal_year: year,
            quarter,
            period_kind: PeriodKind::YearToDate,
            period_end_ms: 50,
            basis: Basis::Consolidated,
            definition_id: "consolidated-revenue-v1".into(),
            currency: "CNY".into(),
            raw_value: value,
            unit_multiplier: 10000.,
            published_at_ms: Some(published),
            conservative_available_at_ms: None,
            availability_calendar_version: None,
            publication_time_precise: true,
            available_at_ms: published,
            fetched_at_ms: published,
            revision_id: revision.into(),
            source_id: "fixture-only".into(),
            source_url: "https://www.sse.com.cn/fixture".into(),
            source_location: "fixture/table/row".into(),
            original_verified: true,
            research_use_verified: true,
        }
    }
    fn query() -> Query {
        Query {
            source_id: "fixture-only".into(),
            instrument_id: "CN:SH:600000".into(),
            metric: Metric::Revenue,
            basis: Basis::Consolidated,
            definition_id: "consolidated-revenue-v1".into(),
            fiscal_year: 2025,
            quarter: 3,
            cutoff_ms: 500,
            knowledge: Knowledge::PublishedHistory,
        }
    }
    #[test]
    fn gold_ttm_and_quarter_preserve_normalized_units_and_all_revisions() {
        let facts = vec![
            fact(2024, 4, Some(100.), 100, "annual"),
            fact(2024, 3, Some(70.), 90, "prior"),
            fact(2025, 3, Some(90.), 300, "latest"),
            fact(2025, 2, Some(50.), 200, "half"),
        ];
        let result = ttm(&facts, &query()).unwrap().unwrap();
        assert_eq!(result.value, 1200000.);
        assert_eq!(result.source_revisions.len(), 3);
        assert_eq!(
            single_quarter(&facts, &query()).unwrap().unwrap().value,
            400000.
        );
        let mut q = query();
        q.quarter = 4;
        q.fiscal_year = 2024;
        assert_eq!(ttm(&facts, &q).unwrap().unwrap().value, 1000000.);
    }
    #[test]
    fn later_corrections_never_rewrite_cutoff_and_missing_correction_never_uses_older_value() {
        let facts = vec![
            fact(2025, 3, Some(90.), 300, "old"),
            fact(2025, 3, None, 700, "correction"),
        ];
        assert_eq!(
            select(&facts, &query()).unwrap().unwrap().revision_id,
            "old"
        );
        let mut q = query();
        q.cutoff_ms = 800;
        assert!(select(&facts, &q).unwrap().unwrap().raw_value.is_none());
        assert!(ttm(&facts, &q).unwrap().is_none());
        let conflict = vec![facts[0].clone(), fact(2025, 3, Some(91.), 300, "another")];
        assert!(select(&conflict, &query()).is_err());
    }
    #[test]
    fn downloaded_history_and_system_observation_are_distinct() {
        let mut f = fact(2025, 4, Some(100.), 100, "annual");
        f.available_at_ms = 900;
        f.fetched_at_ms = 900;
        let mut q = query();
        q.quarter = 4;
        let data = [f];
        assert!(ttm(&data, &q).unwrap().unwrap().retrospective_download);
        q.knowledge = Knowledge::ObservedSystem;
        assert!(ttm(&data, &q).unwrap().is_none());
    }
    #[test]
    fn uncertain_timing_scope_permission_and_bad_units_do_not_silently_pass() {
        let mut f = fact(2025, 3, Some(90.), 300, "date-only");
        f.publication_time_precise = false;
        f.published_at_ms = None;
        assert!(select(&[f.clone()], &query()).unwrap().is_none());
        f.conservative_available_at_ms = Some(300);
        assert!(select(&[f.clone()], &query()).is_err());
        f.availability_calendar_version = Some("fixture-calendar".into());
        assert!(select(&[f.clone()], &query()).unwrap().is_some());
        f.original_verified = false;
        assert!(select(&[f.clone()], &query()).is_err());
        f.original_verified = true;
        f.basis = Basis::ParentCompany;
        assert!(select(&[f.clone()], &query()).unwrap().is_none());
        f.unit_multiplier = 3.;
        assert!(validate(&[f]).is_err());
        assert!(ttm(
            &[],
            &Query {
                metric: Metric::Equity,
                ..query()
            }
        )
        .is_err());
    }
    #[test]
    fn diagnostic_reports_caller_attestations_and_never_unlocks_professional_scores() {
        let mut q = query();
        q.quarter = 4;
        let response = selection_financial_validate(ValidationRequest {
            facts: vec![fact(2025, 4, Some(100.), 300, "annual")],
            query: q,
        })
        .unwrap();
        assert!(!response.professional_ready);
        assert_eq!(response.source_trust, "callerReportedNotCertified");
        assert_eq!(response.ttm.unwrap().value, 1000000.);
        assert!(response.growth.is_none());
        let mut bad = query();
        bad.fiscal_year = i32::MIN;
        assert!(select(&[], &bad).is_err());
    }
    #[test]
    fn report_revision_can_have_multiple_metrics_without_cross_source_fallback() {
        let revenue = fact(2025, 3, Some(90.), 300, "report");
        let mut profit = revenue.clone();
        profit.metric = Metric::ParentNetProfit;
        profit.definition_id = "parent-profit".into();
        assert!(validate(&[revenue.clone(), profit]).is_ok());
        assert!(validate(&[revenue.clone(), revenue.clone()]).is_err());
        let mut q = query();
        q.source_id = "another-supplier".into();
        assert!(select(&[revenue], &q).unwrap().is_none());
    }
    #[test]
    fn nonpositive_base_is_categorical_not_explosive_growth() {
        assert_eq!(growth(5., -1.).unwrap(), Growth::Turnaround);
        assert_eq!(growth(-5., -10.).unwrap(), Growth::LossNarrowing);
        assert_eq!(growth(-15., -10.).unwrap(), Growth::LossWidening);
        assert_eq!(growth(5., 0.).unwrap(), Growth::NonPositiveBase);
        assert_eq!(
            growth(12., 10.).unwrap(),
            Growth::PositiveBase(0.19999999999999996)
        );
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub definition_version: String,
    pub source_id: String,
    pub source_trust: String,
    pub professional_ready: bool,
    pub selected: Option<Fact>,
    pub ttm: Option<Derived>,
    pub single_quarter: Option<Derived>,
    pub growth: Option<Growth>,
}
pub fn diagnose(provider: &dyn FinancialDataProvider, query: &Query) -> Result<Diagnostic, String> {
    if provider.id() != query.source_id {
        return Err("financial_provider_mismatch".into());
    }
    let facts = provider.facts(&query.instrument_id)?;
    let selected = select(&facts, query)?.cloned();
    let (trailing, quarter, growth) = if is_instant(query.metric) {
        (None, None, None)
    } else {
        let trailing = ttm(&facts, query)?;
        let mut prior_query = query.clone();
        prior_query.fiscal_year -= 1;
        let prior = ttm(&facts, &prior_query)?;
        let growth = match (&trailing, &prior) {
            (Some(a), Some(b)) => Some(growth(a.value, b.value)?),
            _ => None,
        };
        (trailing, single_quarter(&facts, query)?, growth)
    };
    Ok(Diagnostic {
        definition_version: VERSION.into(),
        source_id: provider.id().into(),
        source_trust: "callerReportedNotCertified".into(),
        professional_ready: false,
        selected,
        ttm: trailing,
        single_quarter: quarter,
        growth,
    })
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ValidationRequest {
    pub facts: Vec<Fact>,
    pub query: Query,
}
struct SubmittedFacts(Vec<Fact>, String);
impl FinancialDataProvider for SubmittedFacts {
    fn id(&self) -> &str {
        &self.1
    }
    fn facts(&self, _: &str) -> Result<Vec<Fact>, String> {
        Ok(self.0.clone())
    }
}
/// Read-only adapter diagnostic. Caller-provided verification flags do not establish source trust.
/// This command cannot save data, certify permissions, unlock a strategy or start a model.
#[tauri::command]
pub fn selection_financial_validate(request: ValidationRequest) -> Result<Diagnostic, String> {
    let provider = SubmittedFacts(request.facts, request.query.source_id.clone());
    diagnose(&provider, &request.query)
}
