use tauri_plugin_sql::{Migration, MigrationKind};

mod sina;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![Migration {
        version: 1,
        description: "create_mvp_tables",
        sql: include_str!("../migrations/001_mvp_schema.sql"),
        kind: MigrationKind::Up,
    }];

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:stock-watch-copilot.db", migrations)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            greet,
            sina::sina_fetch_quotes,
            sina::sina_fetch_klines,
            sina::sina_fetch_system_time,
            sina::sina_fetch_intraday_page_summary,
            sina::sina_fetch_transaction_html_summary,
            sina::sina_fetch_large_bill_summary,
            sina::sina_fetch_large_bill_count,
            sina::sina_fetch_price_distribution,
            sina::sina_fetch_basic_variables
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
