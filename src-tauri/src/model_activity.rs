use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

static ACTIVITY: Mutex<Activity> = Mutex::new(Activity {
    revision: 0,
    requests: Vec::new(),
});

#[derive(Default)]
struct Activity {
    revision: u64,
    requests: Vec<(Model, usize)>,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
struct Model {
    provider: &'static str,
    model: String,
}

impl Activity {
    fn start(&mut self, model: &Model) {
        if let Some((_, count)) = self.requests.iter_mut().find(|(active, _)| active == model) {
            *count += 1;
        } else {
            self.requests.push((model.clone(), 1));
        }
    }

    fn finish(&mut self, model: &Model) {
        if let Some(index) = self.requests.iter().position(|(active, _)| active == model) {
            self.requests[index].1 -= 1;
            if self.requests[index].1 == 0 {
                self.requests.remove(index);
            }
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    revision: u64,
    local_model: Option<&'static str>,
    running: Vec<Model>,
}

fn snapshot(app: &AppHandle, state: &Activity) -> Snapshot {
    Snapshot {
        revision: state.revision,
        local_model: crate::local_ai::enabled(app).then_some(crate::local_ai::MODEL),
        running: state
            .requests
            .iter()
            .map(|(model, _)| model.clone())
            .collect(),
    }
}

#[tauri::command]
pub fn model_activity_snapshot(app: AppHandle) -> Result<Snapshot, String> {
    let state = ACTIVITY.lock().map_err(|error| error.to_string())?;
    Ok(snapshot(&app, &state))
}

fn publish(app: &AppHandle, update: impl FnOnce(&mut Activity)) {
    let event = {
        let Ok(mut state) = ACTIVITY.lock() else {
            return;
        };
        update(&mut state);
        state.revision += 1;
        snapshot(app, &state)
    };
    let _ = app.emit("model-activity-changed", event);
}

pub fn local_configuration_changed(app: &AppHandle) {
    publish(app, |_| {});
}

pub struct Request {
    app: AppHandle,
    model: Model,
}

impl Request {
    fn start(app: &AppHandle, provider: &'static str, model: &str) -> Self {
        let model = Model {
            provider,
            model: model.into(),
        };
        publish(app, |state| state.start(&model));
        Self {
            app: app.clone(),
            model,
        }
    }

    pub fn local(app: &AppHandle) -> Self {
        Self::start(app, "local", crate::local_ai::MODEL)
    }

    pub fn cloud(app: &AppHandle, base: &str, model: &str) -> Self {
        let provider = if base == crate::chatgpt::BASE {
            "chatgpt"
        } else {
            "deepseek"
        };
        Self::start(app, provider, model)
    }
}

impl Drop for Request {
    fn drop(&mut self) {
        publish(&self.app, |state| state.finish(&self.model));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_remains_visible_until_all_requests_for_a_model_end() {
        let mut state = Activity::default();
        let local = Model {
            provider: "local",
            model: "qwen".into(),
        };
        let cloud = Model {
            provider: "deepseek",
            model: "deepseek-flash".into(),
        };
        state.start(&local);
        state.start(&cloud);
        state.start(&local);
        state.finish(&local);
        assert_eq!(state.requests.len(), 2);
        state.finish(&cloud);
        assert_eq!(state.requests[0].0.provider, "local");
        state.finish(&local);
        assert!(state.requests.is_empty());
    }
}
