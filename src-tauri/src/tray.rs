use serde::Deserialize;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};

use crate::storage::AppStorage;

const MAIN_WINDOW_LABEL: &str = "main";
const SETTINGS_WINDOW_LABEL: &str = "settings";
const EVENT_REFRESH_REQUESTED: &str = "tray-refresh-requested";
const EVENT_SETTINGS_UPDATED: &str = "app-settings-updated";

#[derive(Clone)]
pub struct TrayMenuState {
    auto_refresh: MenuItem<tauri::Wry>,
    notifications: MenuItem<tauri::Wry>,
    near_buy: MenuItem<tauri::Wry>,
    near_sell: MenuItem<tauri::Wry>,
    provider: MenuItem<tauri::Wry>,
    errors: MenuItem<tauri::Wry>,
    updated_at: MenuItem<tauri::Wry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TraySummaryPayload {
    pub active_provider_id: String,
    pub effective_provider_id: String,
    pub auto_refresh_enabled: bool,
    pub notifications_enabled: bool,
    pub near_buy_count: i64,
    pub near_sell_count: i64,
    pub error_count: i64,
    pub last_updated_at: String,
}

pub fn setup_tray(app: &App) -> tauri::Result<()> {
    let open_main = MenuItem::with_id(app, "open_main", "打开 Stock Watch Copilot", true, None::<&str>)?;
    let open_settings = MenuItem::with_id(app, "open_settings", "打开设置", true, None::<&str>)?;
    let refresh = MenuItem::with_id(app, "refresh_now", "立即刷新", true, None::<&str>)?;
    let auto_refresh = MenuItem::with_id(app, "toggle_auto_refresh", "自动刷新：关闭", true, None::<&str>)?;
    let notifications = MenuItem::with_id(app, "notifications", "系统通知：关闭", false, None::<&str>)?;
    let near_buy = MenuItem::with_id(app, "near_buy", "接近买入价：0", false, None::<&str>)?;
    let near_sell = MenuItem::with_id(app, "near_sell", "接近卖出价：0", false, None::<&str>)?;
    let provider = MenuItem::with_id(app, "provider", "当前行情源：-", false, None::<&str>)?;
    let errors = MenuItem::with_id(app, "errors", "行情错误：0", false, None::<&str>)?;
    let updated_at = MenuItem::with_id(app, "updated_at", "上次更新：-", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let separator_a = PredefinedMenuItem::separator(app)?;
    let separator_b = PredefinedMenuItem::separator(app)?;
    let separator_c = PredefinedMenuItem::separator(app)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_main,
            &open_settings,
            &separator_a,
            &refresh,
            &auto_refresh,
            &notifications,
            &separator_b,
            &near_buy,
            &near_sell,
            &provider,
            &errors,
            &updated_at,
            &separator_c,
            &quit,
        ],
    )?;

    app.manage(TrayMenuState {
        auto_refresh,
        notifications,
        near_buy,
        near_sell,
        provider,
        errors,
        updated_at,
    });

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .show_menu_on_left_click(true)
        .tooltip("Stock Watch Copilot Pro")
        .icon_as_template(true)
        .on_menu_event(handle_menu_event)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                focus_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

pub fn apply_tray_summary(app: &AppHandle, summary: &TraySummaryPayload) -> Result<(), String> {
    let state = app
        .try_state::<TrayMenuState>()
        .ok_or_else(|| "tray menu state is missing".to_string())?;

    let source = if summary.active_provider_id == summary.effective_provider_id {
        summary.active_provider_id.clone()
    } else {
        format!("{} -> {}", summary.active_provider_id, summary.effective_provider_id)
    };
    state
        .auto_refresh
        .set_text(format!(
            "自动刷新：{}",
            if summary.auto_refresh_enabled { "开启" } else { "关闭" }
        ))
        .map_err(|error| format!("failed to update auto refresh menu: {error}"))?;
    state
        .notifications
        .set_text(format!(
            "系统通知：{}",
            if summary.notifications_enabled { "开启" } else { "关闭" }
        ))
        .map_err(|error| format!("failed to update notification menu: {error}"))?;
    state
        .near_buy
        .set_text(format!("接近买入价：{}", summary.near_buy_count))
        .map_err(|error| format!("failed to update near buy menu: {error}"))?;
    state
        .near_sell
        .set_text(format!("接近卖出价：{}", summary.near_sell_count))
        .map_err(|error| format!("failed to update near sell menu: {error}"))?;
    state
        .provider
        .set_text(format!("当前行情源：{source}"))
        .map_err(|error| format!("failed to update provider menu: {error}"))?;
    state
        .errors
        .set_text(format!("行情错误：{}", summary.error_count))
        .map_err(|error| format!("failed to update error menu: {error}"))?;
    state
        .updated_at
        .set_text(format!(
            "上次更新：{}",
            if summary.last_updated_at.is_empty() {
                "-"
            } else {
                summary.last_updated_at.as_str()
            }
        ))
        .map_err(|error| format!("failed to update updated-at menu: {error}"))?;

    Ok(())
}

#[tauri::command]
pub fn open_settings_window(app: AppHandle) -> Result<(), String> {
    open_or_focus_settings_window(&app)
}

#[tauri::command]
pub fn update_tray_summary(app: AppHandle, summary: TraySummaryPayload) -> Result<(), String> {
    apply_tray_summary(&app, &summary)
}

fn handle_menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    match event.id().as_ref() {
        "open_main" => focus_main_window(app),
        "open_settings" => {
            let _ = open_or_focus_settings_window(app);
        }
        "refresh_now" => {
            let _ = app.emit(EVENT_REFRESH_REQUESTED, ());
        }
        "toggle_auto_refresh" => {
            if let Ok(settings) = app
                .state::<AppStorage>()
                .with_db(|db| db.toggle_auto_refresh_enabled())
            {
                let _ = app.emit(EVENT_SETTINGS_UPDATED, &settings);
            }
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn open_or_focus_settings_window(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
        window
            .unminimize()
            .map_err(|error| format!("failed to unminimize settings window: {error}"))?;
        window
            .show()
            .map_err(|error| format!("failed to show settings window: {error}"))?;
        window
            .set_focus()
            .map_err(|error| format!("failed to focus settings window: {error}"))?;
        return Ok(());
    }

    WebviewWindowBuilder::new(
        app,
        SETTINGS_WINDOW_LABEL,
        WebviewUrl::App("index.html#/settings".into()),
    )
    .title("Stock Watch Copilot Settings")
    .inner_size(820.0, 600.0)
    .min_inner_size(720.0, 520.0)
    .decorations(true)
    .resizable(true)
    .build()
    .map_err(|error| format!("failed to create settings window: {error}"))?;

    Ok(())
}
