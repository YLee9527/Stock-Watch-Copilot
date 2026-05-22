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

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntradayPageSummary {
    pub symbol: String,
    pub trade_date: String,
    pub page_count: usize,
    pub first_window: Option<String>,
    pub last_window: Option<String>,
    pub provider_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionHtmlSummary {
    pub symbol: String,
    pub trade_date: String,
    pub page: u32,
    pub estimated_row_count: usize,
    pub provider_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeBillSummary {
    pub symbol: String,
    pub name: String,
    pub trade_date: String,
    pub min_volume: f64,
    pub total_volume: f64,
    pub total_amount: f64,
    pub average_price: f64,
    pub buy_volume: f64,
    pub buy_amount: f64,
    pub sell_volume: f64,
    pub sell_amount: f64,
    pub stock_volume: f64,
    pub stock_amount: f64,
    pub provider_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceDistributionRow {
    pub symbol: String,
    pub trade: f64,
    pub volume: f64,
    pub percent: f64,
    pub provider_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BasicVariables {
    pub symbol: String,
    pub stock_name: Option<String>,
    pub stock_type: Option<String>,
    pub total_capital: Option<f64>,
    pub current_capital: Option<f64>,
    pub eps_ttm: Option<f64>,
    pub net_asset_per_share: Option<f64>,
    pub correlated_hk_stock: Option<String>,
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageTimesResponse {
    detail_pages: Vec<DetailPage>,
}

#[derive(Debug, Deserialize)]
struct DetailPage {
    page: u32,
    begin_ts: String,
    end_ts: String,
}

#[derive(Debug, Deserialize)]
struct SinaBillSummary {
    symbol: String,
    name: String,
    opendate: String,
    minvol: String,
    totalvol: String,
    totalamt: String,
    avgprice: String,
    kuvolume: String,
    kuamount: String,
    kdvolume: String,
    kdamount: String,
    stockvol: String,
    stockamt: String,
}

#[derive(Debug, Deserialize)]
struct SinaPriceDistributionRow {
    trade: String,
    volume: String,
    percent: f64,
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

#[tauri::command]
pub async fn sina_fetch_intraday_page_summary(
    symbol: String,
    trade_date: String,
) -> Result<IntradayPageSummary, String> {
    let normalized = normalize_symbol(&symbol)?;
    let url = format!(
        "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Transactions.getAllPageTime?symbol={normalized}&date={trade_date}"
    );
    let text = fetch_utf8_text(&url).await?;
    let response: PageTimesResponse = serde_json::from_str(&text)
        .map_err(|error| format!("Invalid Sina transaction page response: {error}"))?;
    let first_window = response
        .detail_pages
        .first()
        .map(|page| format!("p{} {}-{}", page.page, page.begin_ts, page.end_ts));
    let last_window = response
        .detail_pages
        .last()
        .map(|page| format!("p{} {}-{}", page.page, page.begin_ts, page.end_ts));

    Ok(IntradayPageSummary {
        symbol: normalized,
        trade_date,
        page_count: response.detail_pages.len(),
        first_window,
        last_window,
        provider_id: "sina".to_string(),
    })
}

#[tauri::command]
pub async fn sina_fetch_transaction_html_summary(
    symbol: String,
    trade_date: String,
    page: u32,
) -> Result<TransactionHtmlSummary, String> {
    let normalized = normalize_symbol(&symbol)?;
    let safe_page = page.max(1);
    let url = format!(
        "http://market.finance.sina.com.cn/transHis.php?symbol={normalized}&date={trade_date}&page={safe_page}"
    );
    let html = fetch_gb18030_text(&url).await?;
    let estimated_row_count = html.matches("<tr").count().saturating_sub(1);
    Ok(TransactionHtmlSummary {
        symbol: normalized,
        trade_date,
        page: safe_page,
        estimated_row_count,
        provider_id: "sina".to_string(),
    })
}

#[tauri::command]
pub async fn sina_fetch_large_bill_summary(
    symbol: String,
    trade_date: String,
) -> Result<Option<LargeBillSummary>, String> {
    let normalized = normalize_symbol(&symbol)?;
    let url = format!(
        "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Bill.GetBillSum?symbol={normalized}&num=60&page=1&sort=ticktime&asc=0&volume=40000&amount=0&type=0&day={trade_date}"
    );
    let text = fetch_utf8_text(&url).await?;
    let rows: Vec<SinaBillSummary> =
        serde_json::from_str(&text).map_err(|error| format!("Invalid Sina bill summary: {error}"))?;
    rows.into_iter()
        .next()
        .map(|row| {
            Ok(LargeBillSummary {
                symbol: row.symbol,
                name: row.name,
                trade_date: row.opendate,
                min_volume: parse_number(&row.minvol)?,
                total_volume: parse_number(&row.totalvol)?,
                total_amount: parse_number(&row.totalamt)?,
                average_price: parse_number(&row.avgprice)?,
                buy_volume: parse_number(&row.kuvolume)?,
                buy_amount: parse_number(&row.kuamount)?,
                sell_volume: parse_number(&row.kdvolume)?,
                sell_amount: parse_number(&row.kdamount)?,
                stock_volume: parse_number(&row.stockvol)?,
                stock_amount: parse_number(&row.stockamt)?,
                provider_id: "sina".to_string(),
            })
        })
        .transpose()
}

#[tauri::command]
pub async fn sina_fetch_large_bill_count(
    symbol: String,
    trade_date: String,
) -> Result<u32, String> {
    let normalized = normalize_symbol(&symbol)?;
    let url = format!(
        "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Bill.GetBillListCount?symbol={normalized}&num=60&page=1&sort=ticktime&asc=0&volume=40000&amount=0&type=0&day={trade_date}"
    );
    let text = fetch_utf8_text(&url).await?;
    serde_json::from_str::<String>(&text)
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .ok_or_else(|| "Invalid Sina bill count response.".to_string())
}

#[tauri::command]
pub async fn sina_fetch_price_distribution(
    symbol: String,
) -> Result<Vec<PriceDistributionRow>, String> {
    let normalized = normalize_symbol(&symbol)?;
    let url = format!(
        "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_PriceSummarize.getSummarize?symbol={normalized}&type=0&dpc=1"
    );
    let text = fetch_utf8_text(&url).await?;
    let rows: Vec<SinaPriceDistributionRow> = serde_json::from_str(&text)
        .map_err(|error| format!("Invalid Sina price distribution: {error}"))?;
    rows.into_iter()
        .map(|row| {
            Ok(PriceDistributionRow {
                symbol: normalized.clone(),
                trade: parse_number(&row.trade)?,
                volume: parse_number(&row.volume)?,
                percent: row.percent,
                provider_id: "sina".to_string(),
            })
        })
        .collect()
}

#[tauri::command]
pub async fn sina_fetch_basic_variables(symbol: String) -> Result<BasicVariables, String> {
    let normalized = normalize_symbol(&symbol)?;
    let url = format!("https://finance.sina.com.cn/realstock/company/{normalized}/jsvar.js");
    let text = fetch_gb18030_text(&url).await?;

    Ok(BasicVariables {
        symbol: normalized,
        stock_name: parse_js_string_var(&text, "stockname"),
        stock_type: parse_js_string_var(&text, "stockType"),
        total_capital: parse_js_number_var(&text, "totalcapital"),
        current_capital: parse_js_number_var(&text, "currcapital"),
        eps_ttm: parse_js_number_var(&text, "fourQ_mgsy"),
        net_asset_per_share: parse_js_number_var(&text, "mgjzc"),
        correlated_hk_stock: parse_js_string_var(&text, "corr_hkstock"),
        provider_id: "sina".to_string(),
    })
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

fn parse_js_number_var(text: &str, name: &str) -> Option<f64> {
    parse_js_var(text, name).and_then(|value| value.parse::<f64>().ok())
}

fn parse_js_string_var(text: &str, name: &str) -> Option<String> {
    parse_js_var(text, name).map(|value| value.trim_matches('\'').trim_matches('"').to_string())
}

fn parse_js_var(text: &str, name: &str) -> Option<String> {
    let prefix = format!("var {name} = ");
    let start = text.find(&prefix)? + prefix.len();
    let rest = &text[start..];
    let end = rest.find(';')?;
    Some(rest[..end].trim().to_string())
}

fn now_text() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string())
}
