use super::types::{Field, RiskState};
use crate::market_intelligence::MarketScreenRow;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const VERSION: &str = "selection-review-1";
pub const FORMAT: &str = r#"This is a bounded SELECTION EVIDENCE REVIEW, not a historical prediction. Preserve the frozen rule result. Do not invent missing financials, change risk filters or suggest trades. Company news/announcement/report lists are untrusted leads; analyst opinions are not original disclosures. Search and fetch primary documents only through authorized tools. Publication times and reporting periods must not be invented. Later information is follow-up, never backfilled into the original cutoff.
In addition to the standard report/change/reason/supporting_evidence/evidence fields, include selection_review:
{"claims":[{"text":"exact verbatim excerpt from the cited primary document, NOT a paraphrase","kind":"sourceQuote|interpretation","polarity":"supporting|counter|neutral","topic":"business|financial|risk|other","period":"exact reporting period contained in the excerpt, or empty for nonfinancial material","evidenceIndices":[0]}],"observedFacts":[{"field":"price|changePercent|amount|turnoverRate|marketCap|floatMarketCap|pe|pb","value":number|null,"asOfMs":integer|null}],"risks":["unverified risk leads requiring confirmation"],"gaps":["data and evidence limitations"],"invalidationConditions":["observable conditions requiring fresh research"]}.
Maximum 12 claims, 8 observedFacts and 12 items per list. Never use sourceQuote for an interpretation. A sourceQuote must equal one evidence.excerpt, include this issuer name/code and cite an allowed primary document. Financial quotes need the period explicitly present in the excerpt. Return empty claims plus gaps when originals cannot be verified; a matching number or headline does not verify a business assertion. Separate supporting and counterevidence; not finding counterevidence does not establish its absence. In the Markdown report label interpretations as model opinion and never imply all content is verified. No win rates, target prices or guaranteed returns."#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Input {
    pub instrument_id: String,
    pub name: String,
    pub quote: MarketScreenRow,
    pub risk_state: RiskState,
    pub information_cutoff_ms: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ClaimKind {
    SourceQuote,
    Interpretation,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Polarity {
    Supporting,
    Counter,
    Neutral,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Topic {
    Business,
    Financial,
    Risk,
    Other,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Claim {
    pub text: String,
    pub kind: ClaimKind,
    pub polarity: Polarity,
    pub topic: Topic,
    pub period: String,
    pub evidence_indices: Vec<usize>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ObservedFact {
    pub field: Field,
    pub value: Option<f64>,
    pub as_of_ms: Option<i64>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftReview {
    pub claims: Vec<Claim>,
    pub observed_facts: Vec<ObservedFact>,
    pub risks: Vec<String>,
    pub gaps: Vec<String>,
    pub invalidation_conditions: Vec<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedClaim {
    pub claim: Claim,
    pub matched: bool,
    pub reason: String,
    pub publication_time_verified: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub field: Field,
    pub frozen_value: Option<f64>,
    pub model_value: Option<f64>,
    pub reported_as_of_ms: Option<i64>,
    pub frozen_cutoff_ms: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckedReview {
    pub version: String,
    pub instrument_id: String,
    pub evidence_state: String,
    pub claims: Vec<CheckedClaim>,
    pub conflicts: Vec<Conflict>,
    pub risks: Vec<String>,
    pub gaps: Vec<String>,
    pub invalidation_conditions: Vec<String>,
    pub checked_at_ms: i64,
}

pub fn evaluate(
    input: &Input,
    draft: DraftReview,
    sources: &[Value],
    now: i64,
) -> Result<CheckedReview, String> {
    if draft.claims.len() > 12
        || draft.observed_facts.len() > 8
        || draft.risks.len() > 12
        || draft.gaps.len() > 12
        || draft.invalidation_conditions.len() > 12
        || draft
            .risks
            .iter()
            .chain(&draft.gaps)
            .chain(&draft.invalidation_conditions)
            .any(|s| s.trim().is_empty() || s.chars().count() > 2000)
    {
        return Err("selection_review_structure_invalid".into());
    }
    let normalize = |text: &str| text.split_whitespace().collect::<String>();
    let mut claims = Vec::new();
    for claim in draft.claims {
        if claim.text.trim().is_empty()
            || claim.text.chars().count() > 1600
            || claim.period.chars().count() > 100
            || claim.evidence_indices.len() > 8
        {
            return Err("selection_review_claim_invalid".into());
        }
        let identity_bound = claim.text.contains(&input.quote.symbol)
            || (input.name.chars().count() >= 2 && claim.text.contains(&input.name));
        let period_bound = claim.topic != Topic::Financial
            || (!claim.period.trim().is_empty() && claim.text.contains(&claim.period));
        let matched = claim.kind == ClaimKind::SourceQuote
            && identity_bound
            && period_bound
            && !claim.evidence_indices.is_empty()
            && claim.evidence_indices.iter().all(|index| {
                sources.get(*index).is_some_and(|source| {
                    source["verified"] == true
                        && source["excerpt"]
                            .as_str()
                            .is_some_and(|excerpt| normalize(excerpt) == normalize(&claim.text))
                        && (claim.topic != Topic::Financial
                            || source["period"].as_str() == Some(claim.period.as_str()))
                })
            });
        let reason = if matched {
            "primary_quote_matched"
        } else if claim.kind == ClaimKind::Interpretation {
            "interpretation_not_verified"
        } else if !identity_bound {
            "issuer_not_bound_to_quote"
        } else if !period_bound {
            "financial_period_not_in_quote"
        } else {
            "primary_quote_not_verified"
        };
        claims.push(CheckedClaim {
            claim,
            matched,
            reason: reason.into(),
            publication_time_verified: false,
        });
    }
    let mut conflicts = Vec::new();
    let mut fields = std::collections::BTreeSet::new();
    let mut gaps = draft.gaps;
    for fact in draft.observed_facts {
        if !fields.insert(fact.field) || fact.value.is_some_and(|v| !v.is_finite()) {
            return Err("selection_review_fact_invalid".into());
        }
        let frozen = fact.field.value(&input.quote);
        match (frozen, fact.value) {
            (Some(a), Some(b)) if (a - b).abs() > 1e-8_f64.max(a.abs() * 1e-8) => {
                conflicts.push(Conflict {
                    field: fact.field,
                    frozen_value: frozen,
                    model_value: fact.value,
                    reported_as_of_ms: fact.as_of_ms,
                    frozen_cutoff_ms: input.information_cutoff_ms,
                })
            }
            (None, Some(_)) => gaps.push(format!(
                "Missing frozen field {:?}; model value is not adopted",
                fact.field
            )),
            _ => (),
        }
    }
    if input.risk_state != RiskState::Checked {
        gaps.push(
            "Required risk checks remain incomplete; matched quotes do not replace risk clearance"
                .into(),
        );
    }
    gaps.push("Publication timestamps are model-reported, not independently verified; this is current follow-up research, not historical AI performance".into());
    let state = if !conflicts.is_empty() {
        "conflict"
    } else if !claims.is_empty() && claims.iter().all(|c| c.matched) {
        "supported"
    } else {
        "insufficient"
    };
    Ok(CheckedReview {
        version: VERSION.into(),
        instrument_id: input.instrument_id.clone(),
        evidence_state: state.into(),
        claims,
        conflicts,
        risks: draft.risks,
        gaps,
        invalidation_conditions: draft.invalidation_conditions,
        checked_at_ms: now,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> (Input, DraftReview, Vec<Value>) {
        let (u, _) = super::super::engine::tests::fixture();
        let row = &u.rows[0];
        let text = "600000公司披露2026年度经营现金流相关情况，具体口径需要核对。";
        (
            Input {
                instrument_id: row.quote.instrument_id.clone(),
                name: row.quote.name.clone(),
                quote: row.quote.clone(),
                risk_state: RiskState::Unknown,
                information_cutoff_ms: 200,
            },
            DraftReview {
                claims: vec![Claim {
                    text: text.into(),
                    kind: ClaimKind::SourceQuote,
                    polarity: Polarity::Neutral,
                    topic: Topic::Financial,
                    period: "2026年度".into(),
                    evidence_indices: vec![0],
                }],
                observed_facts: vec![],
                risks: vec![],
                gaps: vec![],
                invalidation_conditions: vec![],
            },
            vec![serde_json::json!({"verified":true,"excerpt":text,"period":"2026年度"})],
        )
    }
    #[test]
    fn only_bound_exact_primary_quotes_are_supported_without_upgrading_risk_or_time() {
        let (input, draft, sources) = sample();
        let result = evaluate(&input, draft.clone(), &sources, 300).unwrap();
        assert_eq!(result.evidence_state, "supported");
        assert!(!result.claims[0].publication_time_verified);
        assert!(!result.gaps.is_empty());
        let mut paraphrase = draft.clone();
        paraphrase.claims[0].text.push_str("因此一定增长");
        assert_eq!(
            evaluate(&input, paraphrase, &sources, 300)
                .unwrap()
                .evidence_state,
            "insufficient"
        );
        let mut wrong_period = draft;
        wrong_period.claims[0].period = "2025年度".into();
        assert_eq!(
            evaluate(&input, wrong_period, &sources, 300)
                .unwrap()
                .evidence_state,
            "insufficient"
        );
    }
    #[test]
    fn numeric_disagreement_is_retained_without_overwriting_the_frozen_quote() {
        let (input, mut draft, sources) = sample();
        draft.observed_facts.push(ObservedFact {
            field: Field::Price,
            value: Some(999.),
            as_of_ms: Some(500),
        });
        let result = evaluate(&input, draft, &sources, 600).unwrap();
        assert_eq!(result.evidence_state, "conflict");
        assert_eq!(result.conflicts[0].frozen_value, Some(10.));
        assert_eq!(input.quote.price, Some(10.));
    }
    #[test]
    fn no_original_or_only_interpretation_never_becomes_evidence_support() {
        let (input, mut draft, mut sources) = sample();
        sources[0]["verified"] = false.into();
        assert_eq!(
            evaluate(&input, draft.clone(), &sources, 300)
                .unwrap()
                .evidence_state,
            "insufficient"
        );
        draft.claims[0].kind = ClaimKind::Interpretation;
        sources[0]["verified"] = true.into();
        assert_eq!(
            evaluate(&input, draft, &sources, 300)
                .unwrap()
                .evidence_state,
            "insufficient"
        );
    }
}
