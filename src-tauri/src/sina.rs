use encoding_rs::GB18030;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const SINA_REFERER: &str = "https://finance.sina.com.cn/";
const USER_AGENT: &str = "Mozilla/5.0";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedQuote {
    pub symbol: String,
    pub name: String,
    pub price: f64,
    pub open: f64,
    pub prev_close: f64,
    pub high: f64,
    pub low: f64,
    pub bid: f64,
    pub ask: f64,
    pub volume_shares: f64,
    pub amount: f64,
    pub change: f64,
    pub change_percent: f64,
    pub trade_date: String,
    pub trade_time: String,
    pub provider_id: String,
    pub received_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedKLine {
    pub symbol: String,
    pub scale_minutes: u32,
    pub time: String,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
    pub provider_id: String,
}

#[derive(Debug, Deserialize)]
struct SinaKLine {
    day: String,
    open: String,
    high: String,
    low: String,
    close: String,
    volume: String,
}

#[tauri::command]
pub async fn sina_fetch_quotes(symbols: Vec<String>) -> Result<Vec<NormalizedQuote>, String> {
    let normalized: Vec<String> = symbols
        .iter()
        .map(|symbol| normalize_symbol(symbol))
        .collect::<Result<Vec<_>, _>>()?;

    if normalized.is_empty() {
        return Ok(Vec::new());
    }

    let url = format!("https://hq.sinajs.cn/list={}", normalized.join(","));
    let text = fetch_gb18030_text(&url).await?;
    let received_at = now_text();
    normalized
        .iter()
        .map(|symbol| parse_quote(symbol, &text, &received_at))
        .collect()
}

#[tauri::command]
pub async fn sina_fetch_klines(
    symbol: String,
    scale_minutes: u32,
    limit: u32,
) -> Result<Vec<NormalizedKLine>, String> {
    let normalized = normalize_symbol(&symbol)?;
    let scale = match scale_minutes {
        5 | 15 | 30 | 60 | 240 => scale_minutes,
        _ => return Err("Unsupported Sina K line scale.".to_string()),
    };
    let safe_limit = limit.clamp(1, 300);
    let url = format!(
        "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={normalized}&scale={scale}&ma=no&datalen={safe_limit}"
    );
    let text = fetch_utf8_text(&url).await?;
    let rows: Vec<SinaKLine> = serde_json::from_str(&text)
        .map_err(|error| format!("Invalid Sina K line response: {error}"))?;

    rows.into_iter()
        .map(|row| {
            Ok(NormalizedKLine {
                symbol: normalized.clone(),
                scale_minutes: scale,
                time: row.day,
                open: parse_number(&row.open)?,
                high: parse_number(&row.high)?,
                low: parse_number(&row.low)?,
                close: parse_number(&row.close)?,
                volume: parse_number(&row.volume)?,
                provider_id: "sina".to_string(),
            })
        })
        .collect()
}

#[tauri::command]
pub async fn sina_fetch_system_time() -> Result<u64, String> {
    let text = fetch_gb18030_text("https://hq.sinajs.cn/?format=json&list=sys_time").await?;
    text.split('=')
        .nth(1)
        .and_then(|value| value.trim().trim_end_matches(';').parse::<u64>().ok())
        .ok_or_else(|| "Invalid Sina system time response.".to_string())
}

fn parse_quote(symbol: &str, text: &str, received_at: &str) -> Result<NormalizedQuote, String> {
    let prefix = format!("var hq_str_{symbol}=\"");
    let start = text
        .find(&prefix)
        .ok_or_else(|| format!("Missing Sina quote for {symbol}"))?
        + prefix.len();
    let rest = &text[start..];
    let end = rest
        .find("\";")
        .ok_or_else(|| format!("Invalid Sina quote terminator for {symbol}"))?;
    let fields: Vec<&str> = rest[..end].split(',').collect();
    if fields.len() < 32 || fields[0].is_empty() {
        return Err(format!("Invalid Sina quote field count for {symbol}"));
    }

    let open = parse_number(fields[1])?;
    let prev_close = parse_number(fields[2])?;
    let price = parse_number(fields[3])?;

    Ok(NormalizedQuote {
        symbol: symbol.to_string(),
        name: fields[0].to_string(),
        price,
        open,
        prev_close,
        high: parse_number(fields[4])?,
        low: parse_number(fields[5])?,
        bid: parse_number(fields[6])?,
        ask: parse_number(fields[7])?,
        volume_shares: parse_number(fields[8])?,
        amount: parse_number(fields[9])?,
        change: price - prev_close,
        change_percent: if prev_close == 0.0 {
            0.0
        } else {
            (price - prev_close) / prev_close * 100.0
        },
        trade_date: fields[30].to_string(),
        trade_time: fields[31].to_string(),
        provider_id: "sina".to_string(),
        received_at: received_at.to_string(),
    })
}

fn normalize_symbol(input: &str) -> Result<String, String> {
    let trimmed = input.trim().to_lowercase();
    if trimmed.len() == 8 && (trimmed.starts_with("sh") || trimmed.starts_with("sz")) {
        let code = &trimmed[2..];
        if code.chars().all(|char| char.is_ascii_digit()) {
            return Ok(trimmed);
        }
    }
    if trimmed.len() == 6 && trimmed.chars().all(|char| char.is_ascii_digit()) {
        let prefix = if trimmed.starts_with('6') || trimmed.starts_with('9') {
            "sh"
        } else {
            "sz"
        };
        return Ok(format!("{prefix}{trimmed}"));
    }
    Err(format!("Unsupported A-share symbol: {input}"))
}

async fn fetch_utf8_text(url: &str) -> Result<String, String> {
    let bytes = fetch_bytes(url).await?;
    String::from_utf8(bytes).map_err(|error| format!("Invalid UTF-8 response: {error}"))
}

async fn fetch_gb18030_text(url: &str) -> Result<String, String> {
    let bytes = fetch_bytes(url).await?;
    let (decoded, _, _) = GB18030.decode(&bytes);
    Ok(decoded.into_owned())
}

async fn fetch_bytes(url: &str) -> Result<Vec<u8>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|error| format!("Failed to create HTTP client: {error}"))?;
    let response = client
        .get(url)
        .header("Referer", SINA_REFERER)
        .header("User-Agent", USER_AGENT)
        .send()
        .await
        .map_err(|error| format!("Sina request failed: {error}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("Sina request returned HTTP {status}"));
    }
    response
        .bytes()
        .await
        .map(|bytes| bytes.to_vec())
        .map_err(|error| format!("Failed to read Sina response: {error}"))
}

fn parse_number(value: &str) -> Result<f64, String> {
    value
        .trim()
        .parse::<f64>()
        .map_err(|_| format!("Invalid number from Sina response: {value}"))
}

fn now_text() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string())
}
