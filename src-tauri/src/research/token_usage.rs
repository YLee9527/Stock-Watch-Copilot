//! DSH rc.2 root-agent step accounting. Never an invoice or delegated-agent total.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const MAX_COUNT: u64 = 9_007_199_254_740_991;
const MAX_STEPS: usize = 256;
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Sample {
    input_tokens: u64,
    output_tokens: u64,
    total_tokens: Option<u64>,
    cache_read_tokens: Option<u64>,
    cache_write_tokens: Option<u64>,
    reasoning_tokens: Option<u64>,
}
fn count(value: &Value) -> Option<u64> {
    value.as_u64().filter(|v| *v <= MAX_COUNT)
}
fn sum(values: impl IntoIterator<Item = u64>) -> Option<u64> {
    values
        .into_iter()
        .try_fold(0u64, |a, b| a.checked_add(b).filter(|v| *v <= MAX_COUNT))
}
fn sample(value: &Value) -> Option<Sample> {
    let input = count(&value["inputTokens"])?;
    let output = count(&value["outputTokens"])?;
    for key in [
        "totalTokens",
        "cacheReadTokens",
        "cacheWriteTokens",
        "reasoningTokens",
    ] {
        if value.get(key).is_some() && count(&value[key]).is_none() {
            return None;
        }
    }
    let read = value.get("cacheReadTokens").and_then(count);
    let write = value.get("cacheWriteTokens").and_then(count);
    let reasoning = value.get("reasoningTokens").and_then(count);
    if reasoning.is_some_and(|v| v > output) {
        return None;
    }
    // DSH inputTokens is uncached input. Cache buckets are additional, not subsets.
    let known_input = sum([input, read.unwrap_or(0), write.unwrap_or(0)])?;
    let total = if let Some(total) = value.get("totalTokens").and_then(count) {
        let prompt = total.checked_sub(output)?;
        if prompt < known_input || (read.is_some() && write.is_some() && prompt != known_input) {
            return None;
        }
        Some(total)
    } else if read.is_some() && write.is_some() {
        sum([known_input, output])
    } else {
        None
    };
    Some(Sample {
        input_tokens: input,
        output_tokens: output,
        total_tokens: total,
        cache_read_tokens: read,
        cache_write_tokens: write,
        reasoning_tokens: reasoning,
    })
}
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Step {
    ended: bool,
    sample: Option<Sample>,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Accounting {
    version: String,
    session_id: Option<String>,
    finalized: bool,
    completed: bool,
    invalid: bool,
    truncated: bool,
    steps: BTreeMap<String, Step>,
}
impl Default for Accounting {
    fn default() -> Self {
        Self {
            version: "root-tokens-1".into(),
            session_id: None,
            finalized: false,
            completed: false,
            invalid: false,
            truncated: false,
            steps: BTreeMap::new(),
        }
    }
}
impl Accounting {
    pub(super) fn validate(&self) -> Result<(), String> {
        if self.version != "root-tokens-1"
            || self.steps.len() > MAX_STEPS
            || self
                .session_id
                .as_ref()
                .is_some_and(|s| s.is_empty() || s.len() > 200)
            || self.completed && !self.finalized
        {
            return Err("Invalid research token accounting".into());
        }
        for (key, step) in &self.steps {
            let parts: Vec<_> = key.split(':').collect();
            if parts.len() != 2
                || parts.iter().any(|p| {
                    p.parse::<u64>()
                        .ok()
                        .filter(|v| *v > 0 && *v <= MAX_COUNT)
                        .is_none()
                })
            {
                return Err("Invalid research token step".into());
            }
            if key
                != &format!(
                    "{}:{}",
                    parts[0].parse::<u64>().unwrap(),
                    parts[1].parse::<u64>().unwrap()
                )
            {
                return Err("Invalid research token step identity".into());
            }
            if let Some(s) = &step.sample {
                let mut raw = json!({"inputTokens":s.input_tokens,"outputTokens":s.output_tokens});
                for (key, value) in [
                    ("totalTokens", s.total_tokens),
                    ("cacheReadTokens", s.cache_read_tokens),
                    ("cacheWriteTokens", s.cache_write_tokens),
                    ("reasoningTokens", s.reasoning_tokens),
                ] {
                    if let Some(value) = value {
                        raw[key] = json!(value);
                    }
                }
                if !step.ended || sample(&raw).as_ref() != Some(s) {
                    return Err("Invalid research token sample".into());
                }
            }
        }
        Ok(())
    }
    fn apply(&mut self, event: &Value) {
        match event["type"].as_str() {
            Some("session") => {
                let id = event["sessionId"]
                    .as_str()
                    .filter(|s| !s.is_empty() && s.len() <= 200);
                if id.is_none()
                    || self
                        .session_id
                        .as_deref()
                        .is_some_and(|old| Some(old) != id)
                    || self.finalized
                {
                    self.invalid = true;
                } else {
                    self.session_id = id.map(str::to_owned);
                }
            }
            Some("status")
                if matches!(event["phase"].as_str(), Some("step_start" | "step_end")) =>
            {
                let (Some(turn), Some(step)) = (count(&event["turn"]), count(&event["step"]))
                else {
                    self.invalid = true;
                    return;
                };
                if turn == 0 || step == 0 || self.finalized || self.session_id.is_none() {
                    self.invalid = true;
                    return;
                }
                let key = format!("{turn}:{step}");
                if !self.steps.contains_key(&key) && self.steps.len() >= MAX_STEPS {
                    self.truncated = true;
                    return;
                }
                if event["phase"] == "step_start" {
                    if self.steps.get(&key).is_some_and(|s| s.ended) {
                        self.invalid = true;
                    }
                    self.steps.entry(key).or_default();
                } else {
                    let parsed = sample(&event["usage"]);
                    match self.steps.get_mut(&key) {
                        Some(existing) if existing.ended => {
                            if existing.sample != parsed {
                                self.invalid = true;
                                existing.sample = None;
                            }
                        }
                        Some(existing) => {
                            existing.ended = true;
                            existing.sample = parsed;
                        }
                        None => {
                            self.invalid = true;
                            self.steps.insert(
                                key,
                                Step {
                                    ended: true,
                                    sample: parsed,
                                },
                            );
                        }
                    }
                }
            }
            Some("final") => {
                let completed = event["reason"]["kind"] == "completed";
                if self.session_id.as_deref() != event["sessionId"].as_str()
                    || self.session_id.is_none()
                    || self.finalized && self.completed != completed
                {
                    self.invalid = true;
                }
                self.finalized = true;
                self.completed = completed;
            }
            _ => {}
        }
    }
    fn summary(&self) -> Value {
        let samples: Vec<_> = self
            .steps
            .values()
            .filter_map(|s| s.sample.as_ref())
            .collect();
        let total = |field: fn(&Sample) -> Option<u64>| -> Option<u64> {
            if samples.is_empty() {
                return None;
            }
            sum(samples
                .iter()
                .map(|s| field(s))
                .collect::<Option<Vec<_>>>()?)
        };
        let complete = self.finalized
            && self.completed
            && self.session_id.is_some()
            && !self.invalid
            && !self.truncated
            && !self.steps.is_empty()
            && samples.len() == self.steps.len()
            && self.steps.values().all(|s| s.ended);
        let complete = complete
            && total(|s| Some(s.input_tokens)).is_some()
            && total(|s| Some(s.output_tokens)).is_some();
        json!({"version":self.version,"scope":"rootAgent","steps":self.steps.len(),"reportedSteps":samples.len(),
            "complete":complete,"truncated":self.truncated,"invalid":self.invalid,
            "uncachedInputTokens":total(|s|Some(s.input_tokens)),"outputTokens":total(|s|Some(s.output_tokens)),
            "reportedTotalTokens":total(|s|s.total_tokens),"cacheReadTokens":total(|s|s.cache_read_tokens),
            "cacheWriteTokens":total(|s|s.cache_write_tokens),"reasoningTokens":total(|s|s.reasoning_tokens),
            "actualCost":Value::Null})
    }
}
pub(super) fn record(meta: &mut Value, event: &Value) -> Result<(), String> {
    if !matches!(event["type"].as_str(), Some("session" | "status" | "final")) {
        return Ok(());
    }
    let mut accounting: Accounting = meta
        .get("tokenAccounting")
        .map(|v| serde_json::from_value(v.clone()))
        .transpose()
        .map_err(|_| "Invalid research token accounting")?
        .unwrap_or_default();
    accounting.validate()?;
    accounting.apply(event);
    meta["tokenAccounting"] = serde_json::to_value(accounting).map_err(|e| e.to_string())?;
    Ok(())
}
pub(super) fn summary(meta: &Value) -> Result<Value, String> {
    let Some(value) = meta.get("tokenAccounting") else {
        return Ok(Value::Null);
    };
    let accounting: Accounting =
        serde_json::from_value(value.clone()).map_err(|_| "Invalid research token accounting")?;
    accounting.validate()?;
    Ok(accounting.summary())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn feed(meta: &mut Value, events: Vec<Value>) {
        for event in events {
            record(meta, &event).unwrap();
        }
    }
    fn start() -> Value {
        json!({"type":"session","sessionId":"test"})
    }
    fn begin(step: u64) -> Value {
        json!({"type":"status","phase":"step_start","turn":1,"step":step})
    }
    fn end(step: u64, usage: Value) -> Value {
        json!({"type":"status","phase":"step_end","turn":1,"step":step,"usage":usage})
    }
    fn finish() -> Value {
        json!({"type":"final","sessionId":"test","reason":{"kind":"completed"},"text":"private report not retained"})
    }
    #[test]
    fn retains_only_provider_counters_and_counts_cache_without_double_counting_reasoning() {
        let mut meta = json!({"plugins":[],"selectionAttempt":{"batchId":"b"}});
        let event = end(
            1,
            json!({"inputTokens":10,"outputTokens":5,"cacheReadTokens":20,"cacheWriteTokens":2,"reasoningTokens":3,"totalTokens":37,"secret":"discard"}),
        );
        feed(
            &mut meta,
            vec![start(), begin(1), event.clone(), event, finish()],
        );
        let s = summary(&meta).unwrap();
        assert_eq!(s["complete"], true);
        assert_eq!(s["reportedTotalTokens"], 37);
        assert_eq!(s["uncachedInputTokens"], 10);
        assert_eq!(s["reasoningTokens"], 3);
        assert!(!meta.to_string().contains("private report"));
        assert!(!meta.to_string().contains("secret"));
        assert_eq!(meta["selectionAttempt"]["batchId"], "b");
    }
    #[test]
    fn missing_steps_interruption_and_unknown_cache_are_never_zero_or_exact_totals() {
        let mut meta = json!({});
        feed(
            &mut meta,
            vec![
                start(),
                begin(1),
                end(1, json!({"inputTokens":3,"outputTokens":4})),
                begin(2),
            ],
        );
        let s = summary(&meta).unwrap();
        assert_eq!(s["complete"], false);
        assert_eq!(s["uncachedInputTokens"], 3);
        assert!(s["reportedTotalTokens"].is_null());
        assert!(s["actualCost"].is_null());
        feed(&mut meta, vec![end(2, Value::Null), finish()]);
        assert_eq!(summary(&meta).unwrap()["complete"], false);
        assert!(summary(&json!({})).unwrap().is_null());
    }
    #[test]
    fn rejects_invalid_counters_conflicting_replays_and_wrong_session() {
        for invalid in [
            json!({"inputTokens":-1,"outputTokens":1}),
            json!({"inputTokens":1.5,"outputTokens":1}),
            json!({"inputTokens":MAX_COUNT+1,"outputTokens":1}),
            json!({"inputTokens":1,"outputTokens":1,"reasoningTokens":2}),
            json!({"inputTokens":10,"outputTokens":2,"totalTokens":11}),
            json!({"inputTokens":10,"outputTokens":2,"cacheReadTokens":1,"cacheWriteTokens":1,"totalTokens":15}),
        ] {
            assert!(sample(&invalid).is_none());
        }
        let mut meta = json!({});
        feed(
            &mut meta,
            vec![
                start(),
                begin(1),
                end(1, json!({"inputTokens":3,"outputTokens":4})),
                end(1, json!({"inputTokens":5,"outputTokens":4})),
                finish(),
            ],
        );
        assert_eq!(summary(&meta).unwrap()["invalid"], true);
        assert!(summary(&meta).unwrap()["uncachedInputTokens"].is_null());
        record(&mut meta, &json!({"type":"session","sessionId":"other"})).unwrap();
        assert_eq!(summary(&meta).unwrap()["complete"], false);
    }
    #[test]
    fn caps_steps_and_checks_imported_metadata() {
        let mut meta = json!({});
        record(&mut meta, &start()).unwrap();
        for step in 1..=MAX_STEPS + 1 {
            record(&mut meta, &begin(step as u64)).unwrap();
        }
        assert_eq!(summary(&meta).unwrap()["truncated"], true);
        assert_eq!(summary(&meta).unwrap()["steps"], MAX_STEPS);
        meta["tokenAccounting"]["steps"]["bad"] = json!({"ended":true,"sample":null});
        assert!(summary(&meta).is_err());
    }
}
