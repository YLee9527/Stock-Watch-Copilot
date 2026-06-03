use tauri::{App, AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::storage::{AppStorage, FloatingStockWindowPayload};

const FLOATING_WINDOW_PREFIX: &str = "floating-";
const MIN_WIDTH: f64 = 180.0;
const MIN_HEIGHT: f64 = 86.0;

#[tauri::command]
pub fn open_floating_stock_window(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
) -> Result<FloatingStockWindowPayload, String> {
    let config = storage.with_db(|db| db.pin_floating_stock_window(stock_card_id))?;
    open_or_focus_floating_window(&app, &config)?;
    Ok(config)
}

#[tauri::command]
pub fn close_floating_stock_window(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
) -> Result<FloatingStockWindowPayload, String> {
    let config = storage.with_db(|db| db.unpin_floating_stock_window(stock_card_id.clone()))?;
    close_window_if_present(&app, &stock_card_id);
    Ok(config)
}

#[tauri::command]
pub fn restore_floating_stock_windows(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
) -> Result<Vec<FloatingStockWindowPayload>, String> {
    let windows = storage.with_db(|db| db.load_pinned_floating_stock_windows())?;
    for window in &windows {
        open_or_focus_floating_window(&app, window)?;
    }
    Ok(windows)
}

pub fn close_requested(app: &AppHandle, event: &WindowEvent, label: &str) {
    if let Some(stock_card_id) = stock_card_id_from_label(label) {
        if let WindowEvent::CloseRequested { .. } = event {
            if let Some(storage) = app.try_state::<AppStorage>() {
                let _ = storage.with_db(|db| db.unpin_floating_stock_window(stock_card_id));
            }
        }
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

fn open_or_focus_floating_window(app: &AppHandle, config: &FloatingStockWindowPayload) -> Result<(), String> {
    let label = floating_window_label(&config.stock_card_id);
    if let Some(window) = app.get_webview_window(&label) {
        window
            .show()
            .map_err(|error| format!("failed to show floating window: {error}"))?;
        let _ = window.set_always_on_top(true);
        let _ = window.set_visible_on_all_workspaces(true);
        let _ = window.set_shadow(false);
        return Ok(());
    }

    WebviewWindowBuilder::new(
        app,
        &label,
        WebviewUrl::App(format!("index.html#/floating/{}", config.stock_card_id).into()),
    )
    .title("Stock Watch Floating Quote")
    .inner_size(config.width.max(MIN_WIDTH), config.height.max(MIN_HEIGHT))
    .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
    .position(config.x, config.y)
    .decorations(false)
    .resizable(true)
    .transparent(true)
    .always_on_top(true)
    .visible_on_all_workspaces(true)
    .skip_taskbar(true)
    .shadow(false)
    .build()
    .map_err(|error| format!("failed to create floating window: {error}"))?;

    Ok(())
}

fn close_window_if_present(app: &AppHandle, stock_card_id: &str) {
    if let Some(window) = app.get_webview_window(&floating_window_label(stock_card_id)) {
        let _ = window.destroy();
    }
}

fn floating_window_label(stock_card_id: &str) -> String {
    format!("{FLOATING_WINDOW_PREFIX}{stock_card_id}")
}

fn stock_card_id_from_label(label: &str) -> Option<String> {
    label.strip_prefix(FLOATING_WINDOW_PREFIX).map(ToOwned::to_owned)
}
