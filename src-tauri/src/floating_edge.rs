use crate::{display_awake, storage::AppStorage};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

static ENABLED: AtomicBool = AtomicBool::new(false);
static EXPANDED: AtomicBool = AtomicBool::new(false);
static DISPLAY_AWAKE: std::sync::Mutex<Option<display_awake::Assertion>> =
    std::sync::Mutex::new(None);

fn set_expanded(expanded: bool) -> bool {
    let mut assertion = DISPLAY_AWAKE.lock().unwrap_or_else(|e| e.into_inner());
    let expanded = expanded && ENABLED.load(Ordering::Acquire);
    EXPANDED.store(expanded, Ordering::Release);
    if expanded {
        if assertion.is_none() {
            *assertion = display_awake::Assertion::acquire(c"Guanyan Desk hanging quotes");
        }
    } else {
        *assertion = None;
    }
    expanded
}
const LABEL: &str = "floating-stocks";
const EVENT: &str = "floating-edge-visibility";
pub fn enable() {
    ENABLED.store(true, Ordering::Release);
}
pub fn disable(app: &AppHandle) {
    ENABLED.store(false, Ordering::Release);
    retract(app);
}
pub fn retract(app: &AppHandle) {
    set_expanded(false);
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.emit(EVENT, false);
    }
}
#[tauri::command]
pub fn floating_edge_expanded() -> bool {
    EXPANDED.load(Ordering::Acquire)
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Screen {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    scale: f64,
}
impl Screen {
    fn contains(self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.x + self.width && y >= self.y && y < self.y + self.height
    }
}
#[derive(Debug, PartialEq)]
enum Action {
    None,
    Reveal(Screen),
    Retract,
}
#[derive(Default)]
struct Trigger {
    previous: Option<(f64, f64)>,
    active: Option<Screen>,
}
impl Trigger {
    fn update(&mut self, x: f64, y: f64, screens: &[Screen]) -> Action {
        let previous = self.previous.replace((x, y));
        if let Some(active) = self.active {
            if screens.contains(&active)
                && active.contains(x, y)
                && y <= active.y + 7.0 * active.scale
            {
                return Action::None;
            }
            self.active = None;
            return Action::Retract;
        }
        for screen in screens {
            if screen.contains(x, y)
                && y <= screen.y + 2.0 * screen.scale
                && previous.is_some_and(|(px, py)| screen.contains(px, py) && py > y)
            {
                self.active = Some(*screen);
                return Action::Reveal(*screen);
            }
        }
        Action::None
    }
}
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let mut trigger = Trigger::default();
        let mut hide_at: Option<Instant> = None;
        loop {
            std::thread::sleep(Duration::from_millis(if ENABLED.load(Ordering::Acquire) {
                50
            } else {
                250
            }));
            if !ENABLED.load(Ordering::Acquire) {
                trigger = Trigger::default();
                hide_at = None;
                continue;
            }
            // An earlier open/restore can finish after the last unpin. The DB
            // owns eligibility; never reveal a stale snapshot based on ENABLED alone.
            let has_pins = app
                .try_state::<AppStorage>()
                .and_then(|storage| {
                    storage
                        .with_db(|db| db.pinned_floating_stock_window_count())
                        .ok()
                })
                .is_some_and(|count| count > 0);
            if !has_pins {
                disable(&app);
                if let Some(window) = app.get_webview_window(LABEL) {
                    let _ = window.hide();
                }
                trigger = Trigger::default();
                hide_at = None;
                continue;
            }
            let Some(window) = app.get_webview_window(LABEL) else {
                set_expanded(false);
                trigger = Trigger::default();
                continue;
            };
            let state = app
                .cursor_position()
                .and_then(|cursor| app.available_monitors().map(|monitors| (cursor, monitors)));
            let action = match state {
                Ok((cursor, monitors)) => {
                    let screens: Vec<_> = monitors
                        .iter()
                        .map(|m| Screen {
                            x: m.position().x as f64,
                            y: m.position().y as f64,
                            width: m.size().width as f64,
                            height: m.size().height as f64,
                            scale: m.scale_factor(),
                        })
                        .collect();
                    trigger.update(cursor.x, cursor.y, &screens)
                }
                Err(_) => {
                    trigger = Trigger::default();
                    Action::Retract
                }
            };
            match action {
                Action::Reveal(screen) => {
                    hide_at = None;
                    let width = (screen.width / screen.scale).max(220.0);
                    let height = 340.0_f64.min(screen.height / screen.scale * 0.75);
                    let shown = window
                        .set_size(PhysicalSize::new(
                            (width * screen.scale) as u32,
                            (height * screen.scale) as u32,
                        ))
                        .and_then(|_| {
                            window.set_position(PhysicalPosition::new(
                                screen.x as i32,
                                screen.y as i32,
                            ))
                        })
                        .and_then(|_| window.set_ignore_cursor_events(true))
                        .and_then(|_| window.show());
                    if shown.is_ok() && set_expanded(true) {
                        let _ = window.emit(EVENT, true);
                    } else {
                        set_expanded(false);
                        trigger = Trigger::default();
                        let _ = window.hide();
                    }
                }
                Action::Retract => {
                    if EXPANDED.load(Ordering::Acquire) {
                        set_expanded(false);
                        let _ = window.emit(EVENT, false);
                        hide_at = Some(Instant::now() + Duration::from_millis(320));
                    }
                }
                Action::None => {}
            }
            if hide_at.is_some_and(|deadline| Instant::now() >= deadline) {
                let _ = window.hide();
                hide_at = None;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    const SCREEN: Screen = Screen {
        x: 0.0,
        y: 0.0,
        width: 3000.0,
        height: 1800.0,
        scale: 2.0,
    };
    #[test]
    fn reveals_only_on_upward_touch_and_retracts_after_leaving_edge() {
        let mut trigger = Trigger::default();
        assert_eq!(trigger.update(200.0, 0.0, &[SCREEN]), Action::None);
        assert_eq!(trigger.update(200.0, 100.0, &[SCREEN]), Action::None);
        assert_eq!(
            trigger.update(200.0, 2.0, &[SCREEN]),
            Action::Reveal(SCREEN)
        );
        assert_eq!(trigger.update(500.0, 10.0, &[SCREEN]), Action::None);
        assert_eq!(trigger.update(500.0, 20.0, &[SCREEN]), Action::Retract);
        assert_eq!(
            trigger.update(500.0, 0.0, &[SCREEN]),
            Action::Reveal(SCREEN)
        );
        assert_eq!(trigger.update(500.0, 0.0, &[]), Action::Retract);
    }
    #[test]
    fn handles_negative_monitor_positions_and_ignores_sideways_entry() {
        let screen = Screen {
            x: -1920.0,
            y: -1080.0,
            width: 1920.0,
            height: 1080.0,
            scale: 1.0,
        };
        let mut trigger = Trigger::default();
        trigger.update(-1000.0, -1000.0, &[screen]);
        assert_eq!(
            trigger.update(-1000.0, -1080.0, &[screen]),
            Action::Reveal(screen)
        );
        assert_eq!(trigger.update(10.0, 10.0, &[screen]), Action::Retract);
        trigger.update(-1921.0, -1080.0, &[screen]);
        assert_eq!(trigger.update(-1910.0, -1080.0, &[screen]), Action::None);
    }
}
