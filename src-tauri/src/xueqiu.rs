use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use cookie_store::CookieStore;
use elliptic_curve::{ecdh::diffie_hellman, sec1::ToEncodedPoint};
use rand_core::OsRng;
use reqwest::{
    cookie::CookieStore as HttpCookies,
    header::{HeaderValue, ACCEPT, ORIGIN, REFERER},
    Client, StatusCode, Url,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use sm3::{Digest, Sm3};
use sm4::{
    cipher::{block_padding::Pkcs7, BlockDecryptMut, BlockEncryptMut, KeyInit},
    Sm4,
};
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
const VERIFICATION: &str = "verification_required";
const AREA_CODE: &str = "86";
const SEND_COOLDOWN: Duration = Duration::from_secs(60);
const SMS_LIFETIME: Duration = Duration::from_secs(600);
// The public web client's protocol key for the login envelope. The response uses the negotiated key.
const WEB_LOGIN_KEY: [u8; 16] = [
    0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0xfe, 0xdc, 0xba, 0x98, 0x76, 0x54, 0x32, 0x10,
];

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

fn rejected_at(error: &'static str, stage: &'static str) -> &'static str {
    if error == REJECTED {
        stage
    } else {
        error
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

struct Pending {
    session: Session,
    device: DeviceSession,
    phone: String,
    sent: Instant,
    verified: bool,
}

#[derive(Default)]
struct LoginState {
    pending: Option<Pending>,
    last_send: Option<Instant>,
}

#[derive(Default)]
pub(crate) struct XueqiuState(AsyncMutex<LoginState>);

struct DeviceSession {
    id: String,
    key: [u8; 16],
}

#[derive(Deserialize)]
struct DeviceHandshake {
    client_id: String,
    public_key: String,
}

#[derive(Deserialize)]
struct Challenge {
    available: bool,
    #[serde(default)]
    xq_geetest: Option<String>,
}

#[derive(Deserialize)]
struct SmsResult {
    success: bool,
}

#[derive(Deserialize)]
struct SignedIn {
    #[serde(default)]
    has_security_risk: bool,
    #[serde(default)]
    phone_bound_third_party: bool,
}

fn valid_phone(phone: &str) -> bool {
    phone.len() == 11 && phone.starts_with('1') && phone.bytes().all(|b| b.is_ascii_digit())
}

fn valid_code(code: &str) -> bool {
    (4..=8).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_digit())
}

fn challenge_token(challenge: Challenge) -> Result<String, &'static str> {
    if challenge.available {
        return Err(VERIFICATION);
    }
    Ok(challenge.xq_geetest.unwrap_or_default())
}

async fn check_challenge(
    session: &Session,
    phone: &str,
    purpose: &str,
) -> Result<String, &'static str> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| NETWORK)?
        .as_millis()
        .to_string();
    let challenge = json(
        session
            .client
            .get(format!("{SITE}/snb/provider/gee_test/get"))
            .header(REFERER, format!("{SITE}/"))
            .query(&[
                ("t", now.as_str()),
                ("type", purpose),
                ("telephone", phone),
                ("areacode", AREA_CODE),
                ("email", ""),
            ]),
    )
    .await?;
    challenge_token(challenge)
}

fn derive_key(private: &sm2::SecretKey, peer: &sm2::PublicKey) -> [u8; 16] {
    let shared = diffie_hellman(private.to_nonzero_scalar(), peer.as_affine());
    let x = shared.raw_secret_bytes();
    // The web protocol hashes the uppercase hex of the shared point's x coordinate.
    let first = x.iter().position(|byte| *byte != 0).unwrap_or(x.len() - 1);
    // The web implementation uses a signed big-integer encoding and keeps at most 32 bytes.
    let first = if first > 0 && x[first] & 0x80 != 0 {
        first - 1
    } else {
        first
    };
    let hash = Sm3::digest(hex::encode_upper(&x[first..]));
    let mut key = [0; 16];
    key.copy_from_slice(&hash[..16]);
    key
}

async fn open_device_session(session: &Session) -> Result<DeviceSession, &'static str> {
    let private = sm2::SecretKey::random(&mut OsRng);
    let public = hex::encode(private.public_key().to_encoded_point(false).as_bytes());
    let response: Envelope<DeviceHandshake> = json(
        session
            .client
            .get(format!("{SITE}/snb/provider/public_key"))
            .header(REFERER, format!("{SITE}/"))
            .query(&[("publicKey", public.as_str()), ("ee2e_did", "")]),
    )
    .await?;
    let device = response.data()?;
    let point = hex::decode(device.public_key).map_err(|_| RESPONSE)?;
    let peer = sm2::PublicKey::from_sec1_bytes(&point).map_err(|_| RESPONSE)?;
    if device.client_id.is_empty() {
        return Err(RESPONSE);
    }
    Ok(DeviceSession {
        id: device.client_id,
        key: derive_key(&private, &peer),
    })
}

fn encrypt_login(
    phone: &str,
    code: &str,
    challenge: &str,
    device: &DeviceSession,
) -> Result<String, &'static str> {
    let payload = serde_json::to_vec(&serde_json::json!({
        "areacode": AREA_CODE,
        "telephone": phone,
        "code": code,
        "remember_me": true,
        "xq_geetest": challenge,
        "secret": hex::encode(device.key),
        "ee2eDid": device.id,
    }))
    .map_err(|_| RESPONSE)?;
    let bytes =
        ecb::Encryptor::<Sm4>::new(&WEB_LOGIN_KEY.into()).encrypt_padded_vec_mut::<Pkcs7>(&payload);
    Ok(hex::encode(bytes))
}

fn decrypt_login(ciphertext: &str, key: &[u8; 16]) -> Result<SignedIn, &'static str> {
    let bytes = hex::decode(ciphertext).map_err(|_| RESPONSE)?;
    let plaintext = ecb::Decryptor::<Sm4>::new(&(*key).into())
        .decrypt_padded_vec_mut::<Pkcs7>(&bytes)
        .map_err(|_| RESPONSE)?;
    serde_json::from_slice(&plaintext).map_err(|_| RESPONSE)
}

#[tauri::command]
pub(crate) async fn xueqiu_send_sms(
    state: tauri::State<'_, XueqiuState>,
    phone: String,
) -> Result<(), &'static str> {
    let phone = phone.trim();
    if !valid_phone(phone) {
        return Err("invalid_phone");
    }
    let mut login = state.0.lock().await;
    if login
        .last_send
        .is_some_and(|last| last.elapsed() < SEND_COOLDOWN)
    {
        return Err("sms_cooldown");
    }
    login.pending = None;
    let session = Session::new(CookieStore::default())?;
    let home = session
        .client
        .get(format!("{SITE}/"))
        .send()
        .await
        .map_err(|_| NETWORK)?;
    check_http_status(home.status()).map_err(|error| rejected_at(error, "home_rejected"))?;
    let device = open_device_session(&session)
        .await
        .map_err(|error| rejected_at(error, "device_rejected"))?;
    let token = check_challenge(&session, phone, "uc_login_web_vcode_action")
        .await
        .map_err(|error| rejected_at(error, "challenge_rejected"))?;
    login.last_send = Some(Instant::now());
    let result: SmsResult = json(
        session
            .client
            .post(format!("{SITE}/account/sms/send_verification_code.json"))
            .header(ORIGIN, SITE)
            .header(REFERER, format!("{SITE}/"))
            .form(&[
                ("areacode", AREA_CODE),
                ("telephone", phone),
                ("source", "0"),
                ("xq_geetest", token.as_str()),
            ]),
    )
    .await
    .map_err(|error| rejected_at(error, "sms_send_rejected"))?;
    if !result.success {
        return Err("sms_not_sent");
    }
    login.pending = Some(Pending {
        session,
        device,
        phone: phone.into(),
        sent: Instant::now(),
        verified: false,
    });
    Ok(())
}

#[tauri::command]
pub(crate) async fn xueqiu_login_sms(
    state: tauri::State<'_, XueqiuState>,
    code: String,
) -> Result<(), &'static str> {
    let code = code.trim();
    if !valid_code(code) {
        return Err("invalid_code");
    }
    let mut login = state.0.lock().await;
    let Some(pending) = login
        .pending
        .as_mut()
        .filter(|p| p.sent.elapsed() < SMS_LIFETIME)
    else {
        login.pending = None;
        return Err("sms_expired");
    };
    if !pending.verified {
        let token = check_challenge(&pending.session, &pending.phone, "tel_auto_login")
            .await
            .map_err(|error| rejected_at(error, "challenge_rejected"))?;
        let encrypted = encrypt_login(&pending.phone, code, &token, &pending.device)?;
        let response: Envelope<String> = json(
            pending
                .session
                .client
                .post(format!("{SITE}/snb/provider/login"))
                .header(ORIGIN, SITE)
                .header(REFERER, format!("{SITE}/"))
                .form(&[("encryptData", encrypted)]),
        )
        .await
        .map_err(|error| rejected_at(error, "sms_submit_rejected"))?;
        match response.result_code()? {
            0 => {}
            20091 | 20092 | 20094 => return Err(VERIFICATION),
            20099 => return Err("registration_required"),
            900001 | 900002 => {
                login.pending = None;
                return Err("sms_expired");
            }
            _ => return Err("sms_login_rejected"),
        }
        let result = decrypt_login(&response.data()?, &pending.device.key)?;
        if result.has_security_risk || result.phone_bound_third_party {
            return Err(VERIFICATION);
        }
        pending.verified = true;
    }
    pending
        .session
        .user()
        .await
        .map_err(|error| rejected_at(error, "session_check_rejected"))?;
    pending.session.save()?;
    login.pending = None;
    Ok(())
}

#[tauri::command]
pub(crate) async fn xueqiu_cancel(
    state: tauri::State<'_, XueqiuState>,
) -> Result<(), &'static str> {
    state.0.lock().await.pending = None;
    Ok(())
}

#[tauri::command]
pub(crate) async fn xueqiu_disconnect(
    state: tauri::State<'_, XueqiuState>,
) -> Result<(), &'static str> {
    let mut login = state.0.lock().await;
    login.pending = None;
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
    fn reports_the_rejected_step_without_relabeling_other_errors() {
        assert_eq!(
            rejected_at(
                check_http_status(StatusCode::BAD_REQUEST).unwrap_err(),
                "challenge_rejected"
            ),
            "challenge_rejected",
        );
        assert_eq!(
            rejected_at(VERIFICATION, "challenge_rejected"),
            VERIFICATION
        );
        assert_eq!(rejected_at(NETWORK, "sms_submit_rejected"), NETWORK);
    }

    #[test]
    fn refuses_to_proceed_when_a_human_challenge_is_required() {
        let challenge = Challenge {
            available: true,
            xq_geetest: Some("fixture".into()),
        };
        assert_eq!(challenge_token(challenge), Err(VERIFICATION));
        let result: Challenge =
            serde_json::from_str(r#"{"available":false,"xq_geetest":"fixture"}"#).unwrap();
        assert_eq!(challenge_token(result), Ok("fixture".into()));
        assert!(serde_json::from_str::<Challenge>("{}").is_err());
    }

    #[test]
    fn login_envelope_encrypts_and_decrypts_provider_payloads() {
        let private = sm2::SecretKey::from_slice(&[1; 32]).unwrap();
        let peer = sm2::SecretKey::from_slice(&[2; 32]).unwrap();
        let key = derive_key(&private, &peer.public_key());
        assert_eq!(key, derive_key(&peer, &private.public_key()));
        let device = DeviceSession {
            id: "fixture".into(),
            key,
        };
        let cipher = encrypt_login("10000000000", "123456", "challenge", &device).unwrap();
        let bytes = hex::decode(cipher).unwrap();
        let plaintext = ecb::Decryptor::<Sm4>::new(&WEB_LOGIN_KEY.into())
            .decrypt_padded_vec_mut::<Pkcs7>(&bytes)
            .unwrap();
        let form: Value = serde_json::from_slice(&plaintext).unwrap();
        assert_eq!(form["code"], "123456");
        assert_eq!(form["xq_geetest"], "challenge");
        assert_eq!(form["ee2eDid"], "fixture");

        let result = ecb::Encryptor::<Sm4>::new(&key.into())
            .encrypt_padded_vec_mut::<Pkcs7>(br#"{"has_security_risk":true}"#);
        assert!(
            decrypt_login(&hex::encode(result), &key)
                .unwrap()
                .has_security_risk
        );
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
