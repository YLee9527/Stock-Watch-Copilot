use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use cookie_store::CookieStore;
use reqwest::{
    cookie::CookieStore as HttpCookies,
    header::{HeaderValue, ACCEPT, REFERER},
    Client, StatusCode, Url,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use tauri::{
    webview::{Cookie, NewWindowResponse},
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex as AsyncMutex;

const SITE: &str = "https://www.xueqiu.com";
const STOCK_API: &str = "https://stock.xueqiu.com";
const KEYRING_ACCOUNT: &str = "xueqiu-session";
const EXPIRED: &str = "session_expired";
const NOT_CONNECTED: &str = "not_connected";
const NETWORK: &str = "network_error";
const BLOCKED: &str = "access_blocked";
const RESPONSE: &str = "unexpected_response";
const REJECTED: &str = "request_rejected";
const KEYRING: &str = "credential_error";
const LOGIN_WINDOW: &str = "xueqiu-login";
const LOGIN_CHECK_INTERVAL: Duration = Duration::from_secs(1);
const LOGIN_WINDOW_ERROR: &str = "login_window_error";
const LOGIN_WINDOW_CLOSED: &str = "login_window_closed";
const LOGIN_INCOMPLETE: &str = "login_incomplete";
const USER_PATH: &str = "/user/show.json";
const GROUPS_PATH: &str = "/v5/stock/portfolio/list.json";
const DISCUSSION_COUNT: usize = 10;

#[derive(Default)]
struct Cookies(Mutex<CookieStore>);

impl HttpCookies for Cookies {
    fn set_cookies(&self, headers: &mut dyn Iterator<Item = &HeaderValue>, url: &Url) {
        let mut store = self.0.lock().expect("Xueqiu cookie lock");
        for header in headers.filter_map(|header| header.to_str().ok()) {
            let _ = store.parse(header, url);
        }
    }

    fn cookies(&self, url: &Url) -> Option<HeaderValue> {
        let store = self.0.lock().expect("Xueqiu cookie lock");
        let pairs = store
            .get_request_values(url)
            .map(|(name, value)| format!("{name}={value}"))
            .collect::<Vec<_>>();
        if pairs.is_empty() {
            return None;
        }
        let mut header = HeaderValue::from_str(&pairs.join("; ")).ok()?;
        header.set_sensitive(true);
        Some(header)
    }
}

struct Session {
    client: Client,
    cookies: Arc<Cookies>,
}

impl Session {
    fn new(cookies: CookieStore) -> Result<Self, &'static str> {
        let cookies = Arc::new(Cookies(Mutex::new(cookies)));
        let client = Client::builder()
            .cookie_provider(cookies.clone())
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(12))
            .user_agent(concat!("GuanyanDesk/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|_| NETWORK)?;
        Ok(Self { client, cookies })
    }

    fn stored() -> Result<Self, &'static str> {
        let raw = entry()?.get_password().map_err(|error| match error {
            keyring::Error::NoEntry => NOT_CONNECTED,
            _ => KEYRING,
        })?;
        let store = cookie_store::serde::json::load(raw.as_bytes()).map_err(|_| KEYRING)?;
        Self::new(store)
    }

    fn save(&self) -> Result<(), &'static str> {
        let mut bytes = Vec::new();
        let cookies = self.cookies.0.lock().expect("Xueqiu cookie lock");
        cookie_store::serde::save_incl_expired_and_nonpersistent(&cookies, &mut bytes, |items| {
            serde_json::to_string(
                &items
                    .iter()
                    .filter(|cookie| !cookie.is_expired())
                    .collect::<Vec<_>>(),
            )
        })
        .map_err(|_| KEYRING)?;
        entry()?
            .set_password(std::str::from_utf8(&bytes).map_err(|_| KEYRING)?)
            .map_err(|_| KEYRING)
    }

    async fn user(&self) -> Result<(), LoginFailure> {
        let value: Value = json(
            self.client
                .get(format!("{SITE}{USER_PATH}"))
                .header(REFERER, format!("{SITE}/")),
        )
        .await?;
        let user = value.get("data").unwrap_or(&value);
        let id = user
            .get("id")
            .or_else(|| user.get("user").and_then(|user| user.get("id")));
        let logged_in = id
            .and_then(|id| id.as_u64().or_else(|| id.as_str()?.parse().ok()))
            .is_some_and(|id| id > 0);
        if logged_in {
            Ok(())
        } else {
            Err(EXPIRED.into())
        }
    }

    async fn portfolio<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<T, LoginFailure> {
        let response: Envelope<T> = json(
            self.client
                .get(format!("{STOCK_API}{path}"))
                .header(REFERER, format!("{SITE}/"))
                .query(query),
        )
        .await?;
        response.data().map_err(Into::into)
    }

    async fn groups(&self) -> Result<Vec<Group>, LoginFailure> {
        let groups: Groups = self.portfolio(GROUPS_PATH, &[("system", "true")]).await?;
        Ok(groups.stocks)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoginFailure {
    code: &'static str,
    stage: Option<&'static str>,
    http_status: Option<u16>,
}

impl From<&'static str> for LoginFailure {
    fn from(code: &'static str) -> Self {
        Self {
            code,
            stage: None,
            http_status: None,
        }
    }
}

impl LoginFailure {
    fn at(mut self, stage: &'static str) -> Self {
        self.stage = Some(stage);
        self
    }
}

async fn json<T: DeserializeOwned>(request: reqwest::RequestBuilder) -> Result<T, LoginFailure> {
    let response = request
        .header(ACCEPT, "application/json, text/plain, */*")
        .send()
        .await
        .map_err(|_| NETWORK)?;
    check_http_status(response.status())?;
    let bytes = response.bytes().await.map_err(|_| NETWORK)?;
    serde_json::from_slice(&bytes).map_err(|_| RESPONSE.into())
}

fn check_http_status(status: StatusCode) -> Result<(), LoginFailure> {
    let code = match status.as_u16() {
        200..=299 => return Ok(()),
        400 => REJECTED,
        401 => EXPIRED,
        403 | 567 => BLOCKED,
        _ => NETWORK,
    };
    Err(LoginFailure {
        http_status: Some(status.as_u16()),
        ..code.into()
    })
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Code {
    Number(i64),
    Text(String),
}

#[derive(Deserialize)]
struct Envelope<T> {
    success: Option<bool>,
    data: Option<T>,
    #[serde(alias = "result_code")]
    error_code: Option<Code>,
}

impl<T> Envelope<T> {
    fn result_code(&self) -> Result<i64, &'static str> {
        match &self.error_code {
            Some(Code::Number(value)) => Ok(*value),
            Some(Code::Text(value)) => value.parse().map_err(|_| RESPONSE),
            None if self.success == Some(true) => Ok(0),
            None => Err(RESPONSE),
        }
    }

    fn data(self) -> Result<T, &'static str> {
        match self.result_code()? {
            0 if self.success != Some(false) => self.data.ok_or(RESPONSE),
            400013 | 400016 => Err(EXPIRED),
            _ => Err(RESPONSE),
        }
    }
}

fn entry() -> Result<keyring::Entry, &'static str> {
    keyring::Entry::new("Stock Watch Copilot Pro", KEYRING_ACCOUNT).map_err(|_| KEYRING)
}

#[derive(Default)]
pub(crate) struct XueqiuState(AsyncMutex<u64>);

fn require_main(window: &WebviewWindow) -> Result<(), &'static str> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err(LOGIN_WINDOW_ERROR)
    }
}

fn official_site(url: &Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && matches!(url.host_str(), Some("www.xueqiu.com" | "xueqiu.com"))
}

fn login_navigation(url: &Url) -> bool {
    official_site(url)
        || (url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && url.port().is_none()
            && matches!(
                url.host_str(),
                Some("api.geetest.com" | "static.geetest.com" | "api.geevisit.com")
            ))
}

fn session_cookies(browser_cookies: Vec<Cookie<'static>>) -> CookieStore {
    let mut store = CookieStore::default();
    let site = Url::parse(SITE).expect("valid Xueqiu site URL");
    let stock = Url::parse(STOCK_API).expect("valid Xueqiu stock API URL");
    for mut cookie in browser_cookies {
        if !matches!(
            cookie.name(),
            "xq_a_token" | "xqat" | "xq_id_token" | "xq_is_login" | "u"
        ) {
            continue;
        }

        let source = match cookie.domain() {
            Some("xueqiu.com") => &site,
            Some("www.xueqiu.com") => {
                cookie.unset_domain();
                &site
            }
            Some("stock.xueqiu.com") => {
                cookie.unset_domain();
                &stock
            }
            _ => continue,
        };
        let _ = store.insert_raw(&cookie, source);
    }
    store
}

fn close_login_window(app: &AppHandle) -> Result<(), &'static str> {
    if let Some(window) = app.get_webview_window(LOGIN_WINDOW) {
        window.destroy().map_err(|_| LOGIN_WINDOW_ERROR)?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn xueqiu_start_login(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, XueqiuState>,
) -> Result<(), &'static str> {
    require_main(&window)?;
    let mut attempt = state.0.lock().await;
    if let Some(login) = app.get_webview_window(LOGIN_WINDOW) {
        login.show().map_err(|_| LOGIN_WINDOW_ERROR)?;
        login.set_focus().map_err(|_| LOGIN_WINDOW_ERROR)?;
    } else {
        open_login_window(&app, &window)?;
    }
    *attempt = attempt.wrapping_add(1);
    tauri::async_runtime::spawn(watch_login(app, window, *attempt));
    Ok(())
}

fn open_login_window(app: &AppHandle, main: &WebviewWindow) -> Result<(), &'static str> {
    let opener = app.clone();
    let login = WebviewWindowBuilder::new(
        app,
        LOGIN_WINDOW,
        WebviewUrl::External(Url::parse(SITE).expect("valid Xueqiu site URL")),
    )
    .title("雪球官网登录 · xueqiu.com")
    .inner_size(640.0, 640.0)
    .min_inner_size(520.0, 520.0)
    .incognito(true)
    .initialization_script(include_str!("xueqiu_login_layout.js"))
    .devtools(false)
    .on_navigation(login_navigation)
    .on_new_window(move |url, _| {
        if official_site(&url) && matches!(url.path(), "/about/terms" | "/law/privacy") {
            let _ = opener.opener().open_url(url.to_string(), None::<&str>);
        }
        NewWindowResponse::Deny
    })
    .on_download(|_, _| false)
    .build()
    .map_err(|_| LOGIN_WINDOW_ERROR)?;
    let login_window = login.clone();
    let main = main.clone();
    login.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            // Keep the temporary session until the settings page can verify it.
            api.prevent_close();
            let _ = login_window.hide();
            let _ = main.set_focus();
        }
    });
    Ok(())
}

async fn watch_login(app: AppHandle, main: WebviewWindow, attempt: u64) {
    loop {
        tokio::time::sleep(LOGIN_CHECK_INTERVAL).await;
        let state = app.state::<XueqiuState>();
        let current_attempt = state.0.lock().await;
        if *current_attempt != attempt {
            return;
        }
        let Some(login) = app.get_webview_window(LOGIN_WINDOW) else {
            return;
        };
        let Ok(store) = read_login_cookies(&login) else {
            continue;
        };
        if !has_login_marker(&store) {
            continue;
        }

        let _ = login.set_title("雪球官网登录 · 正在确认连接");
        if finish_login(&app, &login, store).await.is_ok() {
            let _ = main.set_focus();
        } else {
            let _ = login.set_title("雪球官网登录 · 返回观研查看连接状态");
        }
        // Background polling only observes a sign-in; failures can be checked
        // from the settings page without repeatedly calling Xueqiu.
        return;
    }
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(crate) enum LoginStatus {
    Pending { failure: Option<LoginFailure> },
    Connected,
}

#[tauri::command]
pub(crate) async fn xueqiu_check_login(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, XueqiuState>,
) -> Result<LoginStatus, LoginFailure> {
    require_main(&window)?;
    let _guard = state.0.lock().await;
    if let Some(login) = app.get_webview_window(LOGIN_WINDOW) {
        let result = match read_login_cookies(&login) {
            Ok(store) => finish_login(&app, &login, store).await,
            Err(error) => Err(error),
        };
        match result {
            Ok(()) => return Ok(LoginStatus::Connected),
            Err(error) if error.code == LOGIN_WINDOW_CLOSED => {}
            Err(error) => {
                let failure = (error.code != LOGIN_INCOMPLETE).then_some(error);
                return Ok(LoginStatus::Pending { failure });
            }
        }
    }
    Session::stored()?
        .user()
        .await
        .map_err(|error| error.at("session_check"))?;
    Ok(LoginStatus::Connected)
}

fn read_login_cookies(login: &WebviewWindow) -> Result<CookieStore, LoginFailure> {
    if !official_site(&login.url().map_err(|_| LOGIN_WINDOW_ERROR)?) {
        return Err(LOGIN_INCOMPLETE.into());
    }
    // On macOS the runtime's per-URL getter omits domain-wide cookies.
    let cookies = login.cookies().map_err(|_| LOGIN_WINDOW_ERROR)?;
    Ok(session_cookies(cookies))
}

fn has_login_marker(store: &CookieStore) -> bool {
    let user_url = Url::parse(&format!("{SITE}{USER_PATH}")).expect("valid Xueqiu user URL");
    store
        .get_request_values(&user_url)
        .any(|(name, value)| name == "xq_is_login" && !matches!(value, "" | "0" | "false"))
}

async fn finish_login(
    app: &AppHandle,
    login: &WebviewWindow,
    store: CookieStore,
) -> Result<(), LoginFailure> {
    let user_url = Url::parse(&format!("{SITE}{USER_PATH}")).expect("valid Xueqiu user URL");
    if !store
        .get_request_values(&user_url)
        .any(|(name, value)| matches!(name, "xq_a_token" | "xqat") && !value.is_empty())
    {
        return Err(LOGIN_INCOMPLETE.into());
    }

    let login_marker = has_login_marker(&store);
    let session = Session::new(store)?;
    session.user().await.map_err(|error| {
        if error.code == EXPIRED || (error.code == REJECTED && !login_marker) {
            LoginFailure::from(LOGIN_INCOMPLETE).at("session_check")
        } else {
            error.at("session_check")
        }
    })?;
    session
        .groups()
        .await
        .map_err(|error| error.at("watchlist_check"))?;
    if app.get_webview_window(LOGIN_WINDOW).is_none() {
        return Err(LOGIN_WINDOW_CLOSED.into());
    }
    session
        .save()
        .map_err(|error| LoginFailure::from(error).at("session_save"))?;
    if close_login_window(app).is_err() {
        let _ = login.hide();
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn xueqiu_cancel(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, XueqiuState>,
) -> Result<(), &'static str> {
    require_main(&window)?;
    let _guard = state.0.lock().await;
    close_login_window(&app)
}

#[tauri::command]
pub(crate) async fn xueqiu_disconnect(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, XueqiuState>,
) -> Result<(), &'static str> {
    require_main(&window)?;
    let _guard = state.0.lock().await;
    close_login_window(&app)?;
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(KEYRING),
    }
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Group {
    id: i64,
    name: String,
}

#[derive(Deserialize)]
struct Groups {
    stocks: Vec<Group>,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Stock {
    symbol: String,
    #[serde(default)]
    name: Option<String>,
}

#[derive(Deserialize)]
struct Stocks {
    stocks: Vec<Stock>,
}

#[tauri::command]
pub(crate) async fn xueqiu_groups(window: WebviewWindow) -> Result<Vec<Group>, LoginFailure> {
    require_main(&window)?;
    let session = Session::stored()?;
    session
        .user()
        .await
        .map_err(|error| error.at("session_check"))?;
    session
        .groups()
        .await
        .map_err(|error| error.at("watchlist_check"))
}

#[tauri::command]
pub(crate) async fn xueqiu_stocks(
    window: WebviewWindow,
    group_id: i64,
) -> Result<Vec<Stock>, LoginFailure> {
    require_main(&window)?;
    let session = Session::stored()?;
    let stocks: Stocks = session
        .portfolio(
            "/v5/stock/portfolio/stock/list.json",
            &[
                ("pid", &group_id.to_string()),
                ("category", "1"),
                ("size", "1000"),
            ],
        )
        .await
        .map_err(|error| error.at("watchlist_check"))?;
    Ok(stocks.stocks)
}

#[derive(Deserialize, Serialize)]
pub(crate) struct HotStock {
    symbol: String,
    name: String,
    percent: Option<f64>,
}

#[derive(Deserialize)]
struct HotStocks {
    items: Vec<HotStock>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommunityPost {
    id: String,
    title: String,
    text: String,
    author: String,
    created_at: Option<i64>,
    needs_full_text: bool,
}

fn post_text(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .and_then(|html| crate::document_text::extract("text/html", html.as_bytes()))
        .map(|text| text.replace('\0', "\n").trim().to_owned())
        .unwrap_or_default()
}

fn normalize_post(raw: &Value) -> Option<CommunityPost> {
    let id = raw.get("id")?;
    let id = id.as_u64().map(|value| value.to_string()).or_else(|| {
        id.as_str()
            .filter(|value| valid_post_id(value))
            .map(str::to_owned)
    })?;
    let title = post_text(raw.get("title"));
    let mut text = post_text(raw.get("text"));
    if text.is_empty() {
        text = post_text(raw.get("description"));
    }
    if title.is_empty() && text.is_empty() {
        return None;
    }
    Some(CommunityPost {
        id,
        title,
        text,
        author: raw
            .pointer("/user/screen_name")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        created_at: raw.get("created_at").and_then(Value::as_i64),
        needs_full_text: false,
    })
}

fn normalize_community_post(raw: &Value) -> Option<CommunityPost> {
    let mut post = normalize_post(raw)?;
    let has_text = raw
        .get("text")
        .and_then(Value::as_str)
        .is_some_and(|text| !text.trim().is_empty());
    let truncated = raw
        .get("truncated")
        .is_some_and(|value| value.as_bool() == Some(true) || value.as_u64() == Some(1));
    post.needs_full_text = !post.title.is_empty()
        || !has_text
        || truncated
        || ["查看全文", "阅读全文", "…", "..."]
            .iter()
            .any(|suffix| post.text.ends_with(suffix));
    Some(post)
}

fn valid_post_id(id: &str) -> bool {
    (1..=20).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_digit())
}

fn valid_community_symbol(symbol: &str) -> bool {
    symbol.len() == 8
        && symbol
            .get(..2)
            .is_some_and(|market| matches!(market, "SH" | "SZ" | "BJ"))
        && symbol.as_bytes()[2..].iter().all(u8::is_ascii_digit)
}

async fn community_json(
    path: &str,
    query: &[(&str, &str)],
    referer: &str,
) -> Result<Value, LoginFailure> {
    let session = Session::stored()?;
    let value: Value = json(
        session
            .client
            .get(format!("{SITE}{path}"))
            .header(REFERER, referer)
            .query(query),
    )
    .await?;
    let code = value.get("error_code").or_else(|| value.get("result_code"));
    match code.and_then(|code| code.as_i64().or_else(|| code.as_str()?.parse().ok())) {
        Some(400013 | 400016) => Err(EXPIRED.into()),
        Some(0) if value.get("success") != Some(&Value::Bool(false)) => Ok(value),
        None if code.is_none() && value.get("success") != Some(&Value::Bool(false)) => Ok(value),
        _ => Err(RESPONSE.into()),
    }
}

#[tauri::command]
pub(crate) async fn xueqiu_hot_stocks(
    window: WebviewWindow,
) -> Result<Vec<HotStock>, LoginFailure> {
    if !matches!(window.label(), "main" | "market-center") {
        return Err(LOGIN_WINDOW_ERROR.into());
    }
    let session = Session::stored()?;
    let list: HotStocks = session
        .portfolio(
            "/v5/stock/hot_stock/list.json",
            &[("size", "20"), ("type", "10"), ("_type", "10")],
        )
        .await?;
    Ok(list.items)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommunityPage {
    posts: Vec<CommunityPost>,
    has_more: bool,
}

fn normalize_community_page(value: &Value, page: u32) -> Result<CommunityPage, &'static str> {
    let raw = value.get("data").unwrap_or(value);
    let list = raw.get("list").and_then(Value::as_array).ok_or(RESPONSE)?;
    let posts: Vec<_> = list
        .iter()
        .take(DISCUSSION_COUNT)
        .filter_map(normalize_community_post)
        .collect();
    if !list.is_empty() && posts.is_empty() {
        return Err(RESPONSE);
    }
    let last_page = raw.get("maxPage").and_then(Value::as_u64);
    let has_more = !list.is_empty()
        && last_page.map_or(list.len() >= DISCUSSION_COUNT, |last| {
            u64::from(page) < last
        });
    Ok(CommunityPage { posts, has_more })
}

#[tauri::command]
pub(crate) async fn xueqiu_discussions(
    window: WebviewWindow,
    symbol: String,
    page: u32,
) -> Result<CommunityPage, LoginFailure> {
    require_main(&window)?;
    if !valid_community_symbol(&symbol) {
        return Err("invalid_symbol".into());
    }
    if page == 0 {
        return Err("invalid_page".into());
    }
    let value = community_json(
        "/query/v1/symbol/search/status.json",
        &[
            ("symbol", &symbol),
            ("q", ""),
            ("count", &DISCUSSION_COUNT.to_string()),
            ("page", &page.to_string()),
            ("sort", "time"),
            ("source", "user"),
            ("hl", "0"),
            ("comment", "0"),
            ("type", "11"),
        ],
        &format!("{SITE}/S/{symbol}/hots"),
    )
    .await?;
    normalize_community_page(&value, page).map_err(Into::into)
}
#[tauri::command]
pub(crate) async fn xueqiu_post(
    window: WebviewWindow,
    id: String,
) -> Result<CommunityPost, LoginFailure> {
    require_main(&window)?;
    if !valid_post_id(&id) {
        return Err("invalid_post".into());
    }
    let value = community_json("/statuses/show.json", &[("id", &id)], &format!("{SITE}/")).await?;
    let raw = value.get("data").unwrap_or(&value);
    let raw = raw.get("status").unwrap_or(raw);
    normalize_post(raw)
        .filter(|post| post.id == id)
        .ok_or(RESPONSE.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_community_posts_as_plain_text_without_losing_large_ids() {
        let raw = serde_json::json!({
            "id": "9007199254740993", "title": "A &amp; B", "text": null,
            "description": "<p>正文</p><script>unsafe()</script>",
            "user": {"screen_name": "Fixture"}, "created_at": 1_700_000_000_000i64,
        });
        let post = normalize_post(&raw).unwrap();
        assert_eq!(post.id, "9007199254740993");
        assert_eq!(post.title, "A & B");
        assert_eq!(post.text, "正文");
        assert!(valid_community_symbol("SZ300017"));
        assert!(!valid_community_symbol("SZ3/0017"));
        assert!(!valid_post_id("42?x=1"));
    }

    #[test]
    fn keeps_markdown_lines_and_detects_the_end_of_community_pages() {
        let post = serde_json::json!({"id": 1, "text": "## 观点\n\n- **业绩**\n- 指引"});
        let page = normalize_community_page(
            &serde_json::json!({"data": {"list": [post.clone()], "maxPage": 3}}),
            2,
        )
        .unwrap();
        assert!(page.has_more);
        assert_eq!(page.posts[0].text, "## 观点\n\n- **业绩**\n- 指引");
        assert!(!page.posts[0].needs_full_text);
        assert!(
            !normalize_community_page(&serde_json::json!({"list":[post.clone()]}), 1)
                .unwrap()
                .has_more
        );
        let full = vec![post; DISCUSSION_COUNT];
        assert!(
            normalize_community_page(&serde_json::json!({"list":full}), 1)
                .unwrap()
                .has_more
        );
        assert!(
            !normalize_community_page(&serde_json::json!({"list":full, "maxPage":2}), 2)
                .unwrap()
                .has_more
        );
        assert!(
            !normalize_community_page(&serde_json::json!({"list":[], "maxPage":3}), 2)
                .unwrap()
                .has_more
        );
    }

    #[test]
    fn flags_community_previews_and_preserves_long_post_endings() {
        let posts = serde_json::json!({ "list": [
            {"id": 1, "title": "文章", "text": "开头"},
            {"id": 2, "text": "摘要", "truncated": true},
            {"id": 3, "text": "", "description": "列表摘要"},
            {"id": 4, "text": "普通短评"},
            {"id": 5, "text": "<p>开头<a>查看全文</a></p>"}
        ] });
        let page = normalize_community_page(&posts, 1).unwrap();
        let flags: Vec<_> = page.posts.iter().map(|post| post.needs_full_text).collect();
        assert_eq!(flags, [true, true, true, false, true]);
        assert_eq!(page.posts[2].text, "列表摘要");

        let body = format!("{}。文章结尾", "正文".repeat(12_001));
        let post = normalize_post(&serde_json::json!({"id": 1, "text": body})).unwrap();
        assert!(post.text.ends_with("文章结尾"));
    }

    #[test]
    fn reports_the_stage_and_http_status_without_exposing_response_data() {
        let error = check_http_status(StatusCode::TOO_MANY_REQUESTS)
            .unwrap_err()
            .at("watchlist_check");
        assert_eq!(
            serde_json::to_value(error).unwrap(),
            serde_json::json!({
                "code": NETWORK, "stage": "watchlist_check", "httpStatus": 429,
            })
        );
    }

    #[test]
    fn imports_only_session_cookies_and_preserves_host_scope() {
        let cookies = [
            "xq_a_token=fixture; Domain=.xueqiu.com; Path=/; Secure; HttpOnly",
            "xqat=fixture; Domain=www.xueqiu.com; Path=/; Secure",
            "xq_r_token=ignored; Domain=.xueqiu.com; Path=/; Secure",
            "xq_id_token=ignored; Domain=geetest.com; Path=/",
        ]
        .map(|raw| Cookie::parse(raw).unwrap());
        let store = session_cookies(cookies.to_vec());
        let user = Url::parse("https://www.xueqiu.com/user/show.json").unwrap();
        let stock = Url::parse("https://stock.xueqiu.com/v5/stock/portfolio/list.json").unwrap();
        assert_eq!(store.get_request_values(&user).count(), 2);
        assert_eq!(
            store.get_request_values(&stock).collect::<Vec<_>>(),
            [("xq_a_token", "fixture")]
        );
    }

    #[test]
    fn automatic_completion_waits_for_a_signed_in_session_marker() {
        let anonymous = Cookie::parse("xq_a_token=anonymous; Domain=xueqiu.com; Path=/").unwrap();
        let marker = |value| {
            Cookie::parse(format!("xq_is_login={value}; Domain=xueqiu.com; Path=/")).unwrap()
        };
        assert!(!has_login_marker(&session_cookies(vec![anonymous.clone()])));
        assert!(!has_login_marker(&session_cookies(vec![
            anonymous.clone(),
            marker("0")
        ])));
        assert!(has_login_marker(&session_cookies(vec![
            anonymous,
            marker("1")
        ])));
    }

    #[test]
    fn login_navigation_only_accepts_known_https_origins() {
        for allowed in [
            "https://www.xueqiu.com/",
            "https://xueqiu.com/",
            "https://api.geetest.com/gettype.php",
        ] {
            assert!(login_navigation(&Url::parse(allowed).unwrap()));
        }
        for denied in [
            "http://xueqiu.com/",
            "https://www.xueqiu.com.example/",
            "https://example@xueqiu.com/",
            "https://xueqiu.com:8443/",
            "https://stock.xueqiu.com/",
        ] {
            assert!(!login_navigation(&Url::parse(denied).unwrap()));
        }
    }

    #[test]
    fn session_cookie_is_scoped_to_its_host_and_path() {
        let jar = Cookies::default();
        let login = Url::parse("https://www.xueqiu.com/snowman/provider/login").unwrap();
        let account_cookie =
            HeaderValue::from_static("account=fixture; Domain=xueqiu.com; Path=/; Secure");
        let host_cookie = HeaderValue::from_static("local=fixture; Path=/snowman; Secure");
        jar.set_cookies(&mut [&account_cookie, &host_cookie].into_iter(), &login);
        let stock = Url::parse("https://stock.xueqiu.com/v5/stock/portfolio/list.json").unwrap();
        let header = jar.cookies(&stock).unwrap();
        assert_eq!(header, "account=fixture");
        assert!(header.is_sensitive());
        let other = Url::parse("https://xueqiu.com.example/v5/stock/portfolio/list.json").unwrap();
        assert!(jar.cookies(&other).is_none());
    }

    #[test]
    fn response_requires_data_and_distinguishes_an_expired_session() {
        let groups: Envelope<Groups> = serde_json::from_str(
            r#"{"error_code":0,"data":{"stocks":[{"id":-1,"name":"Fixture"}]}}"#,
        )
        .unwrap();
        assert_eq!(groups.data().unwrap().stocks[0].id, -1);
        for (json, error) in [
            (r#"{"error_code":"400016"}"#, EXPIRED),
            (r#"{"result_code":20099,"data":{"stocks":[]}}"#, RESPONSE),
            (r#"{"error_code":0}"#, RESPONSE),
        ] {
            let response: Envelope<Groups> = serde_json::from_str(json).unwrap();
            assert_eq!(response.data().err(), Some(error));
        }
    }
}
