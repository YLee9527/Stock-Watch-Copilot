use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use cookie_store::CookieStore;
use reqwest::{
    cookie::CookieStore as HttpCookies,
    header::{HeaderValue, ACCEPT, CONTENT_LENGTH, ORIGIN, REFERER},
    Client, StatusCode, Url,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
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
const QR_REJECTED: &str = "qr_rejected";
const QR_UNAVAILABLE: &str = "qr_unavailable";
const KEYRING: &str = "credential_error";
const QR_LIFETIME: Duration = Duration::from_secs(120);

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

    async fn user(&self) -> Result<(), &'static str> {
        let value: Value = json(self.client.get(format!("{SITE}/user/show.json"))).await?;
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
            Err(EXPIRED)
        }
    }

    async fn portfolio<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<T, &'static str> {
        let response: Envelope<T> = json(
            self.client
                .get(format!("{STOCK_API}{path}"))
                .header(REFERER, format!("{SITE}/"))
                .query(query),
        )
        .await?;
        response.data()
    }
}

async fn json<T: DeserializeOwned>(request: reqwest::RequestBuilder) -> Result<T, &'static str> {
    let response = request
        .header(ACCEPT, "application/json, text/plain, */*")
        .send()
        .await
        .map_err(|_| NETWORK)?;
    check_http_status(response.status())?;
    let bytes = response.bytes().await.map_err(|_| NETWORK)?;
    serde_json::from_slice(&bytes).map_err(|_| RESPONSE)
}

fn check_http_status(status: StatusCode) -> Result<(), &'static str> {
    match status.as_u16() {
        200..=299 => Ok(()),
        400 => Err(REJECTED),
        401 => Err(EXPIRED),
        403 | 567 => Err(BLOCKED),
        _ => Err(NETWORK),
    }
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
    fn data(self) -> Result<T, &'static str> {
        let code = match self.error_code {
            Some(Code::Number(value)) => value,
            Some(Code::Text(value)) => value.parse().map_err(|_| RESPONSE)?,
            None => 0,
        };
        match code {
            0 if self.success != Some(false) => self.data.ok_or(RESPONSE),
            400013 | 400016 => Err(EXPIRED),
            _ => Err(RESPONSE),
        }
    }
}

fn entry() -> Result<keyring::Entry, &'static str> {
    keyring::Entry::new("Stock Watch Copilot Pro", KEYRING_ACCOUNT).map_err(|_| KEYRING)
}

struct Pending {
    session: Session,
    code: String,
    started: Instant,
}

#[derive(Default)]
pub(crate) struct XueqiuState(AsyncMutex<Option<Pending>>);

#[derive(Deserialize)]
struct Qr {
    qr_code: String,
}

#[derive(Deserialize)]
struct QrStatus {
    status: u8,
    is_bind_tel: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum LoginStatus {
    Waiting,
    Scanned,
    Connected,
    Cancelled,
    Expired,
    BindPhone,
}

fn qr_code(payload: &str) -> Result<String, &'static str> {
    let qr = Url::parse(payload).map_err(|_| RESPONSE)?;
    let supported = qr.scheme() == "xueqiu"
        || (qr.scheme() == "https"
            && qr
                .host_str()
                .is_some_and(|host| host == "xueqiu.com" || host.ends_with(".xueqiu.com")));
    if !supported {
        return Err(RESPONSE);
    }
    qr.query_pairs()
        .find_map(|(key, value)| (key == "code" && !value.is_empty()).then(|| value.into_owned()))
        .ok_or(RESPONSE)
}

#[tauri::command]
pub(crate) async fn xueqiu_start(
    state: tauri::State<'_, XueqiuState>,
) -> Result<String, &'static str> {
    let mut pending = state.0.lock().await;
    *pending = None;
    let session = Session::new(CookieStore::default())?;
    let home = session
        .client
        .get(format!("{SITE}/"))
        .send()
        .await
        .map_err(|_| NETWORK)?;
    check_http_status(home.status())?;
    let qr: Envelope<Qr> = json(
        session
            .client
            .post(format!("{SITE}/snb/provider/generate-qr-code"))
            .header(CONTENT_LENGTH, "0")
            .header(ORIGIN, SITE)
            .header(REFERER, format!("{SITE}/")),
    )
    .await
    .map_err(|error| match error {
        REJECTED => QR_REJECTED,
        RESPONSE => QR_UNAVAILABLE,
        _ => error,
    })?;
    let payload = qr.data().map_err(|_| QR_UNAVAILABLE)?.qr_code;
    let code = qr_code(&payload).map_err(|_| QR_UNAVAILABLE)?;
    *pending = Some(Pending {
        code,
        session,
        started: Instant::now(),
    });
    Ok(payload)
}

#[tauri::command]
pub(crate) async fn xueqiu_poll(
    state: tauri::State<'_, XueqiuState>,
) -> Result<LoginStatus, &'static str> {
    let mut guard = state.0.lock().await;
    let Some(pending) = guard
        .as_ref()
        .filter(|pending| pending.started.elapsed() < QR_LIFETIME)
    else {
        *guard = None;
        return Ok(LoginStatus::Expired);
    };
    let response: Envelope<QrStatus> = json(
        pending
            .session
            .client
            .get(format!("{SITE}/snb/provider/query-qr-code-state"))
            .header(REFERER, format!("{SITE}/"))
            .query(&[("code", &pending.code)]),
    )
    .await?;
    let status = response.data()?;
    let result = match status.status {
        0 => return Ok(LoginStatus::Waiting),
        1 | 5 => return Ok(LoginStatus::Scanned),
        2 if status.is_bind_tel == Some(false) => LoginStatus::BindPhone,
        2 => {
            pending.session.user().await?;
            pending.session.save()?;
            LoginStatus::Connected
        }
        3 => LoginStatus::Cancelled,
        4 => LoginStatus::Expired,
        _ => return Err(RESPONSE),
    };
    *guard = None;
    Ok(result)
}

#[tauri::command]
pub(crate) async fn xueqiu_cancel(
    state: tauri::State<'_, XueqiuState>,
) -> Result<(), &'static str> {
    *state.0.lock().await = None;
    Ok(())
}

#[tauri::command]
pub(crate) async fn xueqiu_disconnect(
    state: tauri::State<'_, XueqiuState>,
) -> Result<(), &'static str> {
    let mut pending = state.0.lock().await;
    *pending = None;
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
pub(crate) async fn xueqiu_groups() -> Result<Vec<Group>, &'static str> {
    let session = Session::stored()?;
    session.user().await?;
    let groups: Groups = session
        .portfolio("/v5/stock/portfolio/list.json", &[("system", "true")])
        .await?;
    Ok(groups.stocks)
}

#[tauri::command]
pub(crate) async fn xueqiu_stocks(group_id: i64) -> Result<Vec<Stock>, &'static str> {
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
        .await?;
    Ok(stocks.stocks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_uses_login_codes_from_xueqiu_payloads() {
        assert_eq!(
            qr_code("xueqiu://login?code=mock%2Bcode"),
            Ok("mock+code".into())
        );
        assert_eq!(
            qr_code("https://www.xueqiu.com/scan?code=mock&other=value"),
            Ok("mock".into())
        );
        assert_eq!(
            qr_code("https://xueqiu.com.example/scan?code=mock"),
            Err(RESPONSE)
        );
        assert_eq!(qr_code("xueqiu://login?code="), Err(RESPONSE));
    }

    #[test]
    fn accepts_the_live_qr_response_shape_and_rejects_failed_payloads() {
        let valid = r#"{"success":true,"result_code":0,"message":"","data":{"qr_code":"https://xueqiu.com/scan?src=web&code=fixture"}}"#;
        let response: Envelope<Qr> = serde_json::from_str(valid).unwrap();
        assert_eq!(
            qr_code(&response.data().unwrap().qr_code),
            Ok("fixture".into())
        );

        let failure = valid.replace("true", "false");
        let response: Envelope<Qr> = serde_json::from_str(&failure).unwrap();
        assert_eq!(response.data().err(), Some(RESPONSE));
        assert_eq!(check_http_status(StatusCode::BAD_REQUEST), Err(REJECTED));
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
