use std::sync::Mutex;

use serde::Deserialize;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};

use crate::{floating, storage::AppStorage};

const MAIN_WINDOW_LABEL: &str = "main";
const SETTINGS_WINDOW_LABEL: &str = "settings";
const ANALYSIS_WINDOW_LABEL: &str = "analysis";
const FLOATING_WINDOW_LABEL: &str = "floating-stocks";
const TRAY_ICON_ID: &str = "stock-watch-copilot-pro-tray";
const EVENT_REFRESH_REQUESTED: &str = "tray-refresh-requested";
const EVENT_SETTINGS_UPDATED: &str = "app-settings-updated";
const DARK_ICON_BYTES: &[u8] = include_bytes!("../icons/icon_dark.png");
const LIGHT_ICON_BYTES: &[u8] = include_bytes!("../icons/icon_light.png");

#[derive(Default)]
struct ThemeIconState {
    current_theme: Mutex<Option<String>>,
}

#[derive(Clone)]
pub struct TrayMenuState {
    open_main: MenuItem<tauri::Wry>,
    open_settings: MenuItem<tauri::Wry>,
    open_market: MenuItem<tauri::Wry>,
    open_analysis: MenuItem<tauri::Wry>,
    show_floating: MenuItem<tauri::Wry>,
    refresh: MenuItem<tauri::Wry>,
    auto_refresh: MenuItem<tauri::Wry>,
    notifications: MenuItem<tauri::Wry>,
    near_buy: MenuItem<tauri::Wry>,
    near_sell: MenuItem<tauri::Wry>,
    provider: MenuItem<tauri::Wry>,
    errors: MenuItem<tauri::Wry>,
    updated_at: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TraySummaryPayload {
    pub requested_quote_provider_id: String,
    pub effective_quote_provider_id: String,
    pub auto_refresh_enabled: bool,
    pub notifications_enabled: bool,
    pub near_buy_count: i64,
    pub near_sell_count: i64,
    pub error_count: i64,
    pub last_updated_at: String,
    #[serde(default)]
    pub floating_pinned_count: i64,
    pub language: Option<String>,
}

pub fn setup_tray(app: &App) -> tauri::Result<()> {
    app.manage(ThemeIconState::default());

    let labels = tray_labels(None);
    let open_main = MenuItem::with_id(app, "open_main", labels.open_main, true, None::<&str>)?;
    let open_settings = MenuItem::with_id(
        app,
        "open_settings",
        labels.open_settings,
        true,
        None::<&str>,
    )?;
    let open_analysis = MenuItem::with_id(
        app,
        "open_analysis",
        labels.open_analysis,
        true,
        None::<&str>,
    )?;
    let open_market =
        MenuItem::with_id(app, "open_market", labels.open_market, true, None::<&str>)?;
    let show_floating = MenuItem::with_id(
        app,
        "show_floating",
        labels.show_floating,
        false,
        None::<&str>,
    )?;
    let refresh = MenuItem::with_id(app, "refresh_now", labels.refresh, true, None::<&str>)?;
    let auto_refresh = MenuItem::with_id(
        app,
        "toggle_auto_refresh",
        format!("{}{}", labels.auto_refresh, labels.off),
        true,
        None::<&str>,
    )?;
    let notifications = MenuItem::with_id(
        app,
        "notifications",
        format!("{}{}", labels.notifications, labels.off),
        false,
        None::<&str>,
    )?;
    let near_buy = MenuItem::with_id(
        app,
        "near_buy",
        format!("{}0", labels.near_buy),
        false,
        None::<&str>,
    )?;
    let near_sell = MenuItem::with_id(
        app,
        "near_sell",
        format!("{}0", labels.near_sell),
        false,
        None::<&str>,
    )?;
    let provider = MenuItem::with_id(
        app,
        "provider",
        format!("{}-", labels.provider),
        false,
        None::<&str>,
    )?;
    let errors = MenuItem::with_id(
        app,
        "errors",
        format!("{}0", labels.errors),
        false,
        None::<&str>,
    )?;
    let updated_at = MenuItem::with_id(
        app,
        "updated_at",
        format!("{}-", labels.updated_at),
        false,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", labels.quit, true, None::<&str>)?;
    let separator_a = PredefinedMenuItem::separator(app)?;
    let separator_b = PredefinedMenuItem::separator(app)?;
    let separator_c = PredefinedMenuItem::separator(app)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_main,
            &open_settings,
            &open_market,
            &open_analysis,
            &show_floating,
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
        open_main,
        open_settings,
        open_market,
        open_analysis,
        show_floating,
        refresh,
        auto_refresh,
        notifications,
        near_buy,
        near_sell,
        provider,
        errors,
        updated_at,
        quit,
    });

    let mut builder = TrayIconBuilder::with_id(TRAY_ICON_ID)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .tooltip("Stock Watch Copilot Pro")
        .icon_as_template(false)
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

    if let Ok(icon) = theme_icon("dark") {
        builder = builder.icon(icon);
    } else if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[tauri::command]
pub fn apply_theme_icon(app: AppHandle, theme: String) -> Result<(), String> {
    let normalized_theme = match theme.as_str() {
        "light" => "light",
        "dark" => "dark",
        _ => return Err(format!("unsupported theme icon: {theme}")),
    };

    let state = app
        .try_state::<ThemeIconState>()
        .ok_or_else(|| "theme icon state is missing".to_string())?;
    {
        let mut current_theme = state
            .current_theme
            .lock()
            .map_err(|_| "theme icon state is unavailable".to_string())?;
        if current_theme.as_deref() == Some(normalized_theme) {
            return Ok(());
        }
        *current_theme = Some(normalized_theme.to_string());
    }

    let icon = theme_icon(normalized_theme)?;
    let result = apply_theme_icon_to_windows(&app, icon);
    if result.is_err() {
        if let Ok(mut current_theme) = state.current_theme.lock() {
            *current_theme = None;
        }
    }

    result
}

fn apply_theme_icon_to_windows(app: &AppHandle, icon: Image<'static>) -> Result<(), String> {
    if let Some(tray) = app.tray_by_id(TRAY_ICON_ID) {
        tray.set_icon(Some(icon.clone()))
            .map_err(|error| format!("failed to update tray icon: {error}"))?;
    }

    for label in [
        MAIN_WINDOW_LABEL,
        SETTINGS_WINDOW_LABEL,
        ANALYSIS_WINDOW_LABEL,
        FLOATING_WINDOW_LABEL,
    ] {
        if let Some(window) = app.get_webview_window(label) {
            window
                .set_icon(icon.clone())
                .map_err(|error| format!("failed to update {label} window icon: {error}"))?;
        }
    }

    Ok(())
}

fn theme_icon(theme: &str) -> Result<Image<'static>, String> {
    let bytes = match theme {
        "light" => LIGHT_ICON_BYTES,
        "dark" => DARK_ICON_BYTES,
        _ => return Err(format!("unsupported theme icon: {theme}")),
    };

    Image::from_bytes(bytes).map_err(|error| format!("failed to load theme icon: {error}"))
}

pub fn apply_tray_summary(app: &AppHandle, summary: &TraySummaryPayload) -> Result<(), String> {
    let state = app
        .try_state::<TrayMenuState>()
        .ok_or_else(|| "tray menu state is missing".to_string())?;

    let source = if summary.requested_quote_provider_id == summary.effective_quote_provider_id {
        provider_label(&summary.requested_quote_provider_id)
    } else {
        format!(
            "{} -> {}",
            provider_label(&summary.requested_quote_provider_id),
            provider_label(&summary.effective_quote_provider_id)
        )
    };
    let labels = tray_labels(summary.language.as_deref());
    state
        .open_main
        .set_text(labels.open_main)
        .map_err(|error| format!("failed to update open-main menu: {error}"))?;
    state
        .open_settings
        .set_text(labels.open_settings)
        .map_err(|error| format!("failed to update open-settings menu: {error}"))?;
    state
        .open_analysis
        .set_text(labels.open_analysis)
        .map_err(|error| format!("failed to update open-analysis menu: {error}"))?;
    state
        .open_market
        .set_text(labels.open_market)
        .map_err(|error| format!("failed to update open-market menu: {error}"))?;
    state
        .show_floating
        .set_text(labels.show_floating)
        .map_err(|error| format!("failed to update show-floating menu: {error}"))?;
    state
        .show_floating
        .set_enabled(summary.floating_pinned_count > 0)
        .map_err(|error| format!("failed to update show-floating enabled state: {error}"))?;
    state
        .refresh
        .set_text(labels.refresh)
        .map_err(|error| format!("failed to update refresh menu: {error}"))?;
    state
        .quit
        .set_text(labels.quit)
        .map_err(|error| format!("failed to update quit menu: {error}"))?;
    state
        .auto_refresh
        .set_text(format!(
            "{}{}",
            labels.auto_refresh,
            if summary.auto_refresh_enabled {
                labels.on
            } else {
                labels.off
            }
        ))
        .map_err(|error| format!("failed to update auto refresh menu: {error}"))?;
    state
        .notifications
        .set_text(format!(
            "{}{}",
            labels.notifications,
            if summary.notifications_enabled {
                labels.on
            } else {
                labels.off
            }
        ))
        .map_err(|error| format!("failed to update notification menu: {error}"))?;
    state
        .near_buy
        .set_text(format!("{}{}", labels.near_buy, summary.near_buy_count))
        .map_err(|error| format!("failed to update near buy menu: {error}"))?;
    state
        .near_sell
        .set_text(format!("{}{}", labels.near_sell, summary.near_sell_count))
        .map_err(|error| format!("failed to update near sell menu: {error}"))?;
    state
        .provider
        .set_text(format!("{}{source}", labels.provider))
        .map_err(|error| format!("failed to update provider menu: {error}"))?;
    state
        .errors
        .set_text(format!("{}{}", labels.errors, summary.error_count))
        .map_err(|error| format!("failed to update error menu: {error}"))?;
    state
        .updated_at
        .set_text(format!(
            "{}{}",
            labels.updated_at,
            if summary.last_updated_at.is_empty() {
                "-"
            } else {
                summary.last_updated_at.as_str()
            }
        ))
        .map_err(|error| format!("failed to update updated-at menu: {error}"))?;

    Ok(())
}

fn provider_label(provider_id: &str) -> String {
    match provider_id {
        "sina" => "行情源S".to_string(),
        "tencent" => "行情源T".to_string(),
        "mock" => "模拟".to_string(),
        _ => provider_id.to_string(),
    }
}

struct TrayLabels {
    open_main: &'static str,
    open_settings: &'static str,
    open_market: &'static str,
    open_analysis: &'static str,
    show_floating: &'static str,
    refresh: &'static str,
    auto_refresh: &'static str,
    notifications: &'static str,
    near_buy: &'static str,
    near_sell: &'static str,
    provider: &'static str,
    errors: &'static str,
    updated_at: &'static str,
    quit: &'static str,
    on: &'static str,
    off: &'static str,
}

fn tray_labels(language: Option<&str>) -> TrayLabels {
    if language == Some("en-US") {
        return TrayLabels {
            open_main: "Open Stock Watch Copilot",
            open_settings: "Open Settings",
            open_market: "Open A-Share Market Center",
            open_analysis: "Open AI Analysis Center",
            show_floating: "Show Topmost Window",
            refresh: "Refresh Now",
            auto_refresh: "Auto refresh: ",
            notifications: "System notifications: ",
            near_buy: "Near buy: ",
            near_sell: "Near sell: ",
            provider: "Current provider: ",
            errors: "Quote errors: ",
            updated_at: "Last updated: ",
            quit: "Quit",
            on: "On",
            off: "Off",
        };
    }

    TrayLabels {
        open_main: "打开 Stock Watch Copilot",
        open_settings: "打开设置",
        open_market: "打开 A 股市场中心",
        open_analysis: "打开 AI 分析中心",
        show_floating: "显示置顶浮窗",
        refresh: "立即刷新",
        auto_refresh: "自动刷新：",
        notifications: "系统通知：",
        near_buy: "接近买入价：",
        near_sell: "接近卖出价：",
        provider: "当前行情源：",
        errors: "行情错误：",
        updated_at: "上次更新：",
        quit: "退出",
        on: "开启",
        off: "关闭",
    }
}

#[tauri::command]
pub fn open_settings_window(app: AppHandle) -> Result<(), String> {
    open_or_focus_settings_window(&app)
}

#[tauri::command]
pub fn open_analysis_window(app: AppHandle) -> Result<(), String> {
    open_or_focus_analysis_window(&app)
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
        "open_analysis" => {
            let _ = open_or_focus_analysis_window(app);
        }
        "open_market" => {
            let _ = crate::market_intelligence::open_market_center_window(app.clone());
        }
        "show_floating" => {
            let _ = floating::show_shared_floating_window(app);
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

pub fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn open_or_focus_analysis_window(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(ANALYSIS_WINDOW_LABEL) {
        window
            .unminimize()
            .map_err(|error| format!("failed to unminimize analysis window: {error}"))?;
        window
            .show()
            .map_err(|error| format!("failed to show analysis window: {error}"))?;
        window
            .set_focus()
            .map_err(|error| format!("failed to focus analysis window: {error}"))?;
        return Ok(());
    }

    WebviewWindowBuilder::new(
        app,
        ANALYSIS_WINDOW_LABEL,
        WebviewUrl::App("index.html#/analysis".into()),
    )
    .title("AI Analysis Center")
    .inner_size(1040.0, 720.0)
    .min_inner_size(860.0, 560.0)
    .decorations(true)
    .resizable(true)
    .build()
    .map_err(|error| format!("failed to create analysis window: {error}"))?;

    Ok(())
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
