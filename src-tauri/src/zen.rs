use std::sync::Mutex;

use tauri::{Emitter, Window};

use crate::display_awake::Assertion;

static SESSION: Mutex<Option<Session>> = Mutex::new(None);

struct Session {
    _awake: Assertion,
    restore_windowed: bool,
}

#[tauri::command]
pub fn set_zen_mode(window: Window, enabled: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Zen mode belongs to the main window".into());
    }
    let mut session = SESSION.lock().map_err(|err| err.to_string())?;
    match (enabled, session.as_ref()) {
        (true, None) => {
            let awake = Assertion::acquire(c"Guanyan Desk Zen watchboard")
                .ok_or("Could not keep the display awake")?;
            let restore_windowed = !window.is_fullscreen().map_err(|err| err.to_string())?;
            if restore_windowed {
                window
                    .set_simple_fullscreen(true)
                    .map_err(|err| err.to_string())?;
            }
            *session = Some(Session {
                _awake: awake,
                restore_windowed,
            });
        }
        (false, Some(current)) => {
            if current.restore_windowed {
                window
                    .set_simple_fullscreen(false)
                    .map_err(|err| err.to_string())?;
            }
            session.take();
        }
        _ => {}
    }
    Ok(())
}

pub fn close(window: &Window) {
    if set_zen_mode(window.clone(), false).is_ok() {
        let _ = window.emit("zen-mode-ended", ());
    }
}

pub fn shutdown() {
    if let Ok(mut session) = SESSION.lock() {
        session.take();
    }
}
