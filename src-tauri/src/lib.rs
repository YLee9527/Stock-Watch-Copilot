use std::time::Duration;

use encoding_rs::GB18030;
use serde::{Deserialize, Serialize};
use tauri::Manager;

mod storage;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            let db_path = app_data_dir.join("stock-watch-copilot-pro.sqlite3");
            let storage = storage::AppStorage::new(&db_path)
                .map_err(|error| std::io::Error::new(std::io::ErrorKind::Other, error))?;
            app.manage(storage);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fetch_market_text,
            storage::load_business_state,
            storage::save_business_state,
            storage::load_quote_cache,
            storage::save_quote_cache
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
