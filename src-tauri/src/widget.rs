use serde::{Deserialize, Serialize};

const WIDGET_SNAPSHOT_VERSION: u32 = 1;
const MAX_WIDGET_STOCKS: usize = 3;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetSnapshotRequest {
    pub generated_at: i64,
    pub stale_after_ms: i64,
    pub stocks: Vec<WidgetStockInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetStockInput {
    pub stock_card_id: String,
    pub name: String,
    pub market: String,
    pub symbol: String,
    pub price: Option<f64>,
    pub change_percent: Option<f64>,
    pub quote_updated_at: Option<i64>,
    pub stale: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetSnapshot {
    pub version: u32,
    pub generated_at: i64,
    pub stocks: Vec<WidgetStockSnapshot>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetStockSnapshot {
    pub stock_card_id: String,
    pub name: String,
    pub market: String,
    pub symbol: String,
    pub price: Option<f64>,
    pub change_percent: Option<f64>,
    pub quote_updated_at: Option<i64>,
    pub stale: bool,
    pub freshness_valid_until: i64,
}

#[tauri::command]
pub fn sync_widget_snapshot(request: WidgetSnapshotRequest) -> Result<WidgetSnapshot, String> {
    let snapshot = build_snapshot(request);
    let bytes = serde_json::to_vec(&snapshot)
        .map_err(|error| format!("failed to serialize widget snapshot: {error}"))?;
    native_bridge::write_snapshot(&bytes)?;
    Ok(snapshot)
}

fn build_snapshot(request: WidgetSnapshotRequest) -> WidgetSnapshot {
    let stale_after_ms = request.stale_after_ms.max(0);
    let stocks = request
        .stocks
        .into_iter()
        .take(MAX_WIDGET_STOCKS)
        .map(|stock| {
            let quote_updated_at = stock.quote_updated_at;
            let freshness_base = quote_updated_at.unwrap_or(request.generated_at);
            let has_quote = quote_updated_at.is_some() && stock.price.is_some();
            WidgetStockSnapshot {
                stock_card_id: stock.stock_card_id,
                name: normalized_name(&stock.name, &stock.market, &stock.symbol),
                market: stock.market,
                symbol: stock.symbol,
                price: stock.price.filter(|value| value.is_finite()),
                change_percent: stock.change_percent.filter(|value| value.is_finite()),
                quote_updated_at,
                stale: stock.stale || !has_quote,
                freshness_valid_until: freshness_base.saturating_add(stale_after_ms),
            }
        })
        .collect();

    WidgetSnapshot {
        version: WIDGET_SNAPSHOT_VERSION,
        generated_at: request.generated_at,
        stocks,
    }
}

fn normalized_name(name: &str, market: &str, symbol: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        format!("{} {}", market.trim(), symbol.trim())
    } else {
        trimmed.to_string()
    }
}

#[cfg(target_os = "macos")]
mod native_bridge {
    use std::{
        env,
        ffi::{c_char, c_int, c_void, CString},
        path::PathBuf,
    };

    const RTLD_NOW: c_int = 0x2;
    const BRIDGE_SYMBOL: &str = "stockwatch_write_widget_snapshot";

    unsafe extern "C" {
        fn dlopen(path: *const c_char, mode: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
        fn dlclose(handle: *mut c_void) -> c_int;
    }

    type WriteSnapshot = unsafe extern "C" fn(*const u8, usize) -> i32;

    pub fn write_snapshot(bytes: &[u8]) -> Result<(), String> {
        let path = bridge_path()?;
        let path_string = CString::new(path.to_string_lossy().as_bytes())
            .map_err(|_| "widget bridge path contains a null byte".to_string())?;
        let symbol = CString::new(BRIDGE_SYMBOL).expect("bridge symbol is static");

        unsafe {
            let handle = dlopen(path_string.as_ptr(), RTLD_NOW);
            if handle.is_null() {
                return Err(format!(
                    "widget bridge is unavailable at {}",
                    path.display()
                ));
            }
            let function = dlsym(handle, symbol.as_ptr());
            if function.is_null() {
                let _ = dlclose(handle);
                return Err("widget bridge entry point is unavailable".to_string());
            }
            let write: WriteSnapshot = std::mem::transmute(function);
            let status = write(bytes.as_ptr(), bytes.len());
            let _ = dlclose(handle);
            match status {
                0 => Ok(()),
                1 => Err("widget App Group container is unavailable".to_string()),
                2 => Err("widget snapshot atomic write failed".to_string()),
                _ => Err(format!("widget bridge failed with status {status}")),
            }
        }
    }

    fn bridge_path() -> Result<PathBuf, String> {
        if let Some(path) = env::var_os("STOCKWATCH_WIDGET_BRIDGE_PATH") {
            return Ok(PathBuf::from(path));
        }
        let executable = env::current_exe()
            .map_err(|error| format!("failed to locate the app executable: {error}"))?;
        let contents = executable
            .parent()
            .and_then(|directory| directory.parent())
            .ok_or_else(|| "failed to locate the app bundle Contents directory".to_string())?;
        Ok(contents
            .join("Frameworks")
            .join("StockWatchWidgetBridge.framework")
            .join("StockWatchWidgetBridge"))
    }
}

#[cfg(not(target_os = "macos"))]
mod native_bridge {
    pub fn write_snapshot(_bytes: &[u8]) -> Result<(), String> {
        Err("macOS widgets are unsupported on this platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stock(id: &str, quote_updated_at: Option<i64>, stale: bool) -> WidgetStockInput {
        WidgetStockInput {
            stock_card_id: id.to_string(),
            name: format!("Stock {id}"),
            market: "SH".to_string(),
            symbol: id.to_string(),
            price: quote_updated_at.map(|_| 10.0),
            change_percent: Some(1.5),
            quote_updated_at,
            stale,
        }
    }

    #[test]
    fn builds_version_one_and_limits_stocks_to_three() {
        let snapshot = build_snapshot(WidgetSnapshotRequest {
            generated_at: 1_000,
            stale_after_ms: 15_000,
            stocks: vec![
                stock("1", Some(900), false),
                stock("2", Some(900), false),
                stock("3", Some(900), false),
                stock("4", Some(900), false),
            ],
        });

        assert_eq!(snapshot.version, 1);
        assert_eq!(snapshot.stocks.len(), 3);
        assert_eq!(snapshot.stocks[0].freshness_valid_until, 15_900);
    }

    #[test]
    fn missing_quote_is_stale_and_uses_generation_time_for_freshness() {
        let snapshot = build_snapshot(WidgetSnapshotRequest {
            generated_at: 5_000,
            stale_after_ms: 10_000,
            stocks: vec![stock("1", None, false)],
        });

        assert!(snapshot.stocks[0].stale);
        assert_eq!(snapshot.stocks[0].freshness_valid_until, 15_000);
    }

    #[test]
    fn serializes_stable_camel_case_protocol() {
        let snapshot = build_snapshot(WidgetSnapshotRequest {
            generated_at: 5_000,
            stale_after_ms: 10_000,
            stocks: vec![stock("1", Some(4_000), false)],
        });
        let json = serde_json::to_value(snapshot).unwrap();

        assert_eq!(json["version"], 1);
        assert_eq!(json["stocks"][0]["freshnessValidUntil"], 14_000);
        assert!(json["stocks"][0].get("quoteUpdatedAt").is_some());
    }
}
