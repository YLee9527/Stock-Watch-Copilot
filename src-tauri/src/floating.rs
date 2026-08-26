use tauri::{
    utils::{WindowEffect, WindowEffectState},
    window::EffectsBuilder,
    App, AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

use crate::storage::{
    normalize_floating_window_initial_position, AppStorage, FloatingStockWindowPayload,
    SharedFloatingWindowStatePayload,
};

const FLOATING_WINDOW_LABEL: &str = "floating-stocks";
const DEFAULT_WIDTH: f64 = 260.0;
const MIN_WIDTH: f64 = 220.0;
const MAX_WIDTH: f64 = 250.0;
const MIN_HEIGHT: f64 = 108.0;
const MAX_HEIGHT: f64 = 520.0;
const WINDOW_MARGIN: f64 = 24.0;
const HEADER_HEIGHT: f64 = 34.0;
const ROW_HEIGHT: f64 = 94.0;

#[tauri::command]
pub fn open_floating_stock_window(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
) -> Result<FloatingStockWindowPayload, String> {
    let (config, state) = storage.with_db(|db| {
        let config = db.pin_floating_stock_window(stock_card_id)?;
        let pinned_count = db.pinned_floating_stock_window_count()?;
        let initial_position = db.load_app_settings()?.floating_window_initial_position;
        let state = db
            .load_shared_floating_window_state()?
            .map(|mut state| {
                state.is_visible = true;
                state.updated_at = current_time();
                state
            })
            .unwrap_or_else(|| default_shared_state(&app, pinned_count, &initial_position));
        let state = db.save_shared_floating_window_state(state)?;
        Ok((config, state))
    })?;

    open_or_focus_shared_window(&app, &state)?;
    Ok(config)
}

#[tauri::command]
pub fn close_floating_stock_window(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
) -> Result<FloatingStockWindowPayload, String> {
    let (config, should_hide) = storage.with_db(|db| {
        let config = db.unpin_floating_stock_window(stock_card_id)?;
        let should_hide = db.pinned_floating_stock_window_count()? == 0;
        if should_hide {
            let _ = db.set_shared_floating_window_visibility(false)?;
        }
        Ok((config, should_hide))
    })?;

    if should_hide {
        hide_shared_window(&app);
    }

    Ok(config)
}

#[tauri::command]
pub fn hide_floating_stock_window(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
) -> Result<(), String> {
    storage.with_db(|db| db.set_shared_floating_window_visibility(false).map(|_| ()))?;
    hide_shared_window(&app);
    Ok(())
}

#[tauri::command]
pub fn show_floating_stock_window(
    app: AppHandle,
) -> Result<Vec<FloatingStockWindowPayload>, String> {
    show_shared_floating_window(&app)
}

pub fn show_shared_floating_window(
    app: &AppHandle,
) -> Result<Vec<FloatingStockWindowPayload>, String> {
    let storage = app
        .try_state::<AppStorage>()
        .ok_or_else(|| "storage state is missing".to_string())?;
    let (windows, state) = storage.with_db(|db| {
        let windows = db.load_pinned_floating_stock_windows()?;
        if windows.is_empty() {
            let _ = db.set_shared_floating_window_visibility(false)?;
            return Ok((windows, None));
        }

        let initial_position = db.load_app_settings()?.floating_window_initial_position;
        let state = db
            .load_shared_floating_window_state()?
            .map(|mut state| {
                state.is_visible = true;
                state.updated_at = current_time();
                state
            })
            .unwrap_or_else(|| default_shared_state(&app, windows.len(), &initial_position));
        let state = db.save_shared_floating_window_state(state)?;
        Ok((windows, Some(state)))
    })?;

    if let Some(state) = state {
        open_or_focus_shared_window(&app, &state)?;
    }

    Ok(windows)
}

#[tauri::command]
pub fn restore_floating_stock_windows(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
) -> Result<Vec<FloatingStockWindowPayload>, String> {
    let (windows, state) = storage.with_db(|db| {
        let windows = db.load_pinned_floating_stock_windows()?;
        let state = if windows.is_empty() {
            None
        } else {
            let initial_position = db.load_app_settings()?.floating_window_initial_position;
            db.load_shared_floating_window_state()?
                .filter(|state| state.is_visible)
                .map(|mut state| {
                    place_shared_state(&app, &mut state, &initial_position);
                    state.updated_at = current_time();
                    state
                })
        };
        if let Some(state) = &state {
            let _ = db.save_shared_floating_window_state(state.clone())?;
        }
        Ok((windows, state))
    })?;

    if let Some(state) = state {
        open_or_focus_shared_window(&app, &state)?;
    }

    Ok(windows)
}

pub fn sync_after_data_import(app: &AppHandle) -> Result<(), String> {
    let storage = app
        .try_state::<AppStorage>()
        .ok_or_else(|| "storage state is missing".to_string())?;
    let has_pinned_cards = storage.with_db(|db| {
        let count = db.pinned_floating_stock_window_count()?;
        if count == 0 {
            let _ = db.set_shared_floating_window_visibility(false)?;
        }
        Ok(count > 0)
    })?;
    if !has_pinned_cards {
        hide_shared_window(app);
    }
    Ok(())
}

pub fn close_requested(app: &AppHandle, event: &WindowEvent, label: &str) {
    if label != FLOATING_WINDOW_LABEL {
        return;
    }

    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        if let Some(storage) = app.try_state::<AppStorage>() {
            let _ =
                storage.with_db(|db| db.set_shared_floating_window_visibility(false).map(|_| ()));
        }
        hide_shared_window(app);
    }
}

pub fn hide_main_when_background_launch(app: &App) {
    if !std::env::args().any(|arg| arg == "--background") {
        return;
    }

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

fn open_or_focus_shared_window(
    app: &AppHandle,
    state: &SharedFloatingWindowStatePayload,
) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(FLOATING_WINDOW_LABEL) {
        window
            .show()
            .map_err(|error| format!("failed to show floating window: {error}"))?;
        apply_floating_window_effects(&window);
        let _ = window.set_always_on_top(true);
        let _ = window.set_visible_on_all_workspaces(true);
        let _ = window.set_shadow(false);
        let _ = window.set_focus();
        return Ok(());
    }

    let window = WebviewWindowBuilder::new(
        app,
        FLOATING_WINDOW_LABEL,
        WebviewUrl::App("index.html#/floating".into()),
    )
    .title("Stock Watch Floating Quotes")
    .inner_size(
        state.width.clamp(MIN_WIDTH, MAX_WIDTH),
        state.height.clamp(MIN_HEIGHT, MAX_HEIGHT),
    )
    .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
    .max_inner_size(MAX_WIDTH, MAX_HEIGHT)
    .position(state.x, state.y)
    .decorations(false)
    .resizable(true)
    .transparent(true)
    .always_on_top(true)
    .visible_on_all_workspaces(true)
    .skip_taskbar(true)
    .shadow(false)
    .build()
    .map_err(|error| format!("failed to create floating window: {error}"))?;
    apply_floating_window_effects(&window);

    Ok(())
}

fn apply_floating_window_effects(window: &WebviewWindow) {
    let _ = window.set_effects(
        EffectsBuilder::new()
            .effect(WindowEffect::HudWindow)
            .state(WindowEffectState::Active)
            .radius(14.0)
            .build(),
    );
}

fn hide_shared_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(FLOATING_WINDOW_LABEL) {
        let _ = window.hide();
    }
}

fn default_shared_state(
    app: &AppHandle,
    pinned_count: usize,
    initial_position: &str,
) -> SharedFloatingWindowStatePayload {
    let width = DEFAULT_WIDTH;
    let height = shared_window_height(pinned_count);
    let mut state = SharedFloatingWindowStatePayload {
        is_visible: true,
        x: 80.0,
        y: 80.0,
        width,
        height,
        updated_at: current_time(),
    };
    place_shared_state(app, &mut state, initial_position);
    state
}

fn place_shared_state(
    app: &AppHandle,
    state: &mut SharedFloatingWindowStatePayload,
    initial_position: &str,
) {
    let Some((x, y)) = app.primary_monitor().ok().flatten().map(|monitor| {
        let position = monitor.position();
        let size = monitor.size();
        let left = position.x as f64 + WINDOW_MARGIN;
        let right = position.x as f64 + size.width as f64 - state.width - WINDOW_MARGIN;
        let top = position.y as f64 + WINDOW_MARGIN;
        let bottom = position.y as f64 + size.height as f64 - state.height - WINDOW_MARGIN;

        match normalize_floating_window_initial_position(initial_position).as_str() {
            "topLeft" => (left, top),
            "bottomLeft" => (left, bottom),
            "bottomRight" => (right, bottom),
            _ => (right, top),
        }
    }) else {
        return;
    };

    state.x = x;
    state.y = y;
}

fn shared_window_height(pinned_count: usize) -> f64 {
    (HEADER_HEIGHT + ROW_HEIGHT * pinned_count.max(1) as f64).clamp(MIN_HEIGHT, MAX_HEIGHT)
}

fn current_time() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};

    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default();
    millis.to_string()
}
