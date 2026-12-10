use std::time::Duration;

use encoding_rs::GB18030;
use serde::{Deserialize, Serialize};
use tauri::{Manager, WindowEvent};

mod analysis;
mod chatgpt;
mod display_awake;
#[path = "research/evidence_text.rs"]
mod document_text;
mod external_data;
mod floating;
mod floating_edge;
mod information_marks;
mod intraday_cache;
mod local_ai;
mod market_intelligence;
mod model_activity;
mod models;
mod prompts;
mod research;
mod research_plugins;
mod research_runtime;
mod selection;
mod storage;
mod technical_alerts;
mod trading;
mod tray;
mod weixin;
mod widget;
mod xueqiu;
mod zen;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MarketTextRequest {
    url: String,
    headers: Vec<MarketTextHeader>,
    timeout_ms: u64,
}

#[derive(Debug, Deserialize)]
struct MarketTextHeader {
    name: String,
    value: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MarketTextResponse {
    text: String,
    status_code: u16,
}

#[tauri::command]
async fn fetch_market_text(request: MarketTextRequest) -> Result<MarketTextResponse, String> {
    let timeout_ms = request.timeout_ms.clamp(1000, 30000);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .build()
        .map_err(|error| format!("failed to create HTTP client: {error}"))?;

    let mut builder = client.get(&request.url);
    for header in request.headers {
        builder = builder.header(header.name, header.value);
    }

    let response = builder
        .send()
        .await
        .map_err(|error| format!("market request failed: {error}"))?;
    let status_code = response.status().as_u16();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("failed to read market response: {error}"))?;
    let text = decode_market_text(bytes.as_ref());

    Ok(MarketTextResponse { text, status_code })
}

fn decode_market_text(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => {
            let (text, _, _) = GB18030.decode(bytes);
            text.into_owned()
        }
    }
}

#[tauri::command]
fn desktop_update_enabled(app: tauri::AppHandle) -> bool {
    has_desktop_update_config(app.config())
}

fn has_desktop_update_config(config: &tauri::utils::config::Config) -> bool {
    config.plugins.0.get("updater").is_some_and(|config| {
        config["pubkey"].as_str().is_some_and(|key| !key.is_empty())
            && config["endpoints"]
                .as_array()
                .is_some_and(|urls| !urls.is_empty())
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let mut builder = tauri::Builder::default();
    if has_desktop_update_config(context.config()) {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }
    // Reuse the installed login item's name while refreshing its executable path.
    let autostart_name = if context.config().identifier == "com.stockwatch.copilot.pro" {
        "Stock Watch Copilot Pro".to_owned()
    } else {
        context
            .config()
            .product_name
            .clone()
            .unwrap_or_else(|| "Guanyan Desk".into())
    };
    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--background"])
                .app_name(autostart_name)
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            let db_path = app_data_dir.join("stock-watch-copilot-pro.sqlite3");
            let storage = storage::AppStorage::new(&db_path).map_err(std::io::Error::other)?;
            app.manage(storage);
            external_data::init(app.handle(), &db_path);
            app.manage(xueqiu::XueqiuState::default());
            app.manage(trading::TradingWindowState::default());
            app.manage(market_intelligence::MarketSyncCoordinator::default());
            tray::setup_tray(app)?;
            research_runtime::recover_startup(app.handle());
            research::start(app.handle().clone());
            weixin::start(app.handle().clone());
            floating_edge::start(app.handle().clone());
            floating::hide_main_when_background_launch(app);
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    zen::close(window);
                    let _ = window.hide();
                }
            } else {
                floating::close_requested(window.app_handle(), event, window.label());
                trading::close_requested(window.app_handle(), event, window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            desktop_update_enabled,
            external_data::external_data_status,
            external_data::external_data_configure,
            external_data::external_data_edit_token,
            external_data::external_data_probe,
            external_data::external_data_heartbeat,
            external_data::external_data_frame,
            external_data::kit::external_data_guide,
            external_data::kit::external_data_export,
            zen::set_zen_mode,
            xueqiu::xueqiu_start_login,
            xueqiu::xueqiu_check_login,
            xueqiu::xueqiu_cancel,
            xueqiu::xueqiu_disconnect,
            xueqiu::xueqiu_groups,
            xueqiu::xueqiu_stocks,
            xueqiu::xueqiu_hot_stocks,
            xueqiu::xueqiu_discussions,
            xueqiu::xueqiu_post,
            model_activity::model_activity_snapshot,
            local_ai::local_ai_status,
            local_ai::local_ai_download,
            local_ai::local_ai_cancel,
            local_ai::local_ai_configure,
            local_ai::local_ai_delete,
            selection::selection_catalogue,
            selection::studies::selection_study_create,
            selection::studies::selection_study_seal,
            selection::studies::selection_study_list,
            selection::studies::selection_study_inputs,
            selection::studies::selection_study_delete,
            selection::financials::selection_financial_validate,
            selection::batches::selection_review_plan,
            selection::batches::selection_review_start,
            selection::batches::selection_review_get,
            selection::batches::selection_review_history,
            selection::batches::selection_review_latest,
            selection::batches::selection_review_cancel,
            selection::batches::selection_review_retry,
            selection::drafts::selection_draft_start,
            selection::drafts::selection_draft_get,
            selection::drafts::selection_draft_history,
            selection::drafts::selection_draft_cancel,
            selection::drafts::selection_draft_delete,
            selection::handoff::selection_research_create,
            selection::handoff::selection_open_research,
            selection::handoff::selection_delete_impact,
            selection::watchboard::selection_board_targets,
            selection::watchboard::selection_add_to_board,
            selection::watchboard::selection_locate_card,
            selection::selection_company_leads_latest,
            selection::selection_company_leads_save,
            selection::selection_readiness,
            selection::selection_defaults,
            selection::selection_save_defaults,
            selection::selection_run,
            selection::selection_history,
            selection::selection_load,
            selection::selection_rename,
            selection::selection_delete,
            fetch_market_text,
            floating_edge::floating_edge_expanded,
            intraday_cache::load_card_intraday_cache,
            intraday_cache::save_card_intraday_cache,
            weixin::weixin_status,
            weixin::notifications::weixin_notification_settings,
            weixin::notifications::weixin_notification_save,
            weixin::notifications::weixin_price_commit,
            weixin::weixin_login_start,
            weixin::weixin_login_poll,
            weixin::weixin_configure,
            weixin::weixin_disconnect,
            weixin::weixin_test,
            research::research_create,
            research::title::research_generate_title,
            prompts::model_prompts,
            prompts::model_save_prompt,
            prompts::model_set_feature_source,
            research::archive::research_archives,
            research::archive::research_restore_archive,
            research::research_ask,
            research::research_retry,
            research::research_cancel,
            research::research_changes,
            research::research_mark_seen,
            research::research_list,
            research::research_delete_task,
            research::research_history,
            research::schedules::research_schedule_save,
            research::schedules::research_schedule_action,
            research::schedules::research_schedules,
            research::schedules::research_schedule_draft,
            storage::load_business_state,
            storage::save_stock_lanes,
            storage::save_stock_cards,
            storage::load_app_settings,
            storage::save_app_settings,
            storage::load_quote_cache,
            storage::save_quote_cache,
            storage::load_alert_states,
            storage::save_alert_states,
            storage::append_alert_events,
            storage::load_latest_stock_analysis_report,
            storage::load_stock_analysis_reports,
            storage::load_analyzed_stocks,
            storage::load_latest_technical_ai_report,
            storage::load_technical_ai_reports,
            technical_alerts::load_technical_alert_subscriptions,
            technical_alerts::load_technical_alert_revisions,
            technical_alerts::switch_technical_alert_revision,
            technical_alerts::apply_technical_alert_evaluation,
            technical_alerts::record_technical_alert_evaluation_failure,
            technical_alerts::set_technical_alert_enabled,
            technical_alerts::delete_technical_alert_subscription,
            technical_alerts::delete_stock_entities,
            technical_alerts::update_technical_alert_notification,
            technical_alerts::claim_due_technical_notifications,
            technical_alerts::update_stock_plan_prices,
            technical_alerts::save_stock_review_note,
            technical_alerts::delete_stock_review_note,
            technical_alerts::load_stock_timeline,
            technical_alerts::load_chart_display_preferences,
            technical_alerts::save_chart_display_preferences,
            storage::load_floating_stock_windows,
            storage::save_floating_stock_window_geometry,
            storage::load_storage_overview,
            storage::export_backup,
            storage::inspect_backup,
            storage::import_backup,
            floating::open_floating_stock_window,
            floating::close_floating_stock_window,
            floating::hide_floating_stock_window,
            floating::show_floating_stock_window,
            floating::restore_floating_stock_windows,
            research_runtime::get_research_runtime_status,
            research_runtime::check_research_runtime_update,
            research_runtime::install_research_runtime,
            research_runtime::cancel_research_runtime_download,
            research_plugins::research_plugins_status,
            research_plugins::research_plugin_action,
            research_plugins::research_mcp_save,
            analysis::check_ai_provider_status,
            models::list_model_profiles,
            models::list_model_assignments,
            models::list_effective_models,
            models::check_model_availability,
            models::set_model_assignment,
            models::save_model_profile,
            models::activate_model_profile,
            models::delete_model_profile,
            chatgpt::chatgpt_connect,
            chatgpt::chatgpt_submit_callback,
            chatgpt::chatgpt_disconnect,
            chatgpt::chatgpt_connection,
            chatgpt::chatgpt_models,
            chatgpt::chatgpt_test,
            analysis::save_openai_compatible_api_key,
            analysis::clear_openai_compatible_api_key,
            analysis::is_openai_compatible_api_key_configured,
            analysis::load_ai_prompt_defaults,
            analysis::run_stock_analysis,
            analysis::run_technical_ai_analysis,
            analysis::financial::run_financial_ai_analysis,
            analysis::mark_company_information,
            information_marks::sync_company_information_marks,
            tray::apply_theme_icon,
            tray::open_settings_window,
            tray::update_tray_summary,
            trading::open_stock_trading_window,
            trading::load_stock_trading_context,
            trading::load_stock_position_summaries,
            trading::create_stock_trade,
            trading::update_stock_trade,
            trading::delete_stock_trade,
            trading::delete_stock_trading_data,
            trading::set_stock_trading_window_dirty,
            trading::force_close_stock_trading_window,
            market_intelligence::open_market_center_window,
            market_intelligence::load_market_universe,
            market_intelligence::load_market_nodes,
            market_intelligence::load_market_page,
            market_intelligence::refresh_market_snapshot,
            market_intelligence::cancel_market_snapshot_refresh,
            market_intelligence::get_market_sync_status,
            market_intelligence::query_market_snapshot,
            market_intelligence::add_market_stock_to_lane,
            widget::sync_widget_snapshot
        ])
        .build(context)
        .expect("error while building Tauri application")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                external_data::shutdown(app);
                zen::shutdown();
                local_ai::shutdown();
                research::shutdown(app);
            }
            #[cfg(target_os = "macos")]
            if matches!(event, tauri::RunEvent::Reopen { .. }) {
                tray::focus_main_window(app);
            }
        });
}
