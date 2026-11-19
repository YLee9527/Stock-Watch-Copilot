//! Text-only iLink wire adapter; protocol reference is documented in docs/reference/weixin-channel.md.
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, Method, Url};
use serde_json::{json, Value};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const ORIGIN: &str = "https://ilinkai.weixin.qq.com";
pub fn origin(value: &str) -> Result<String, String> {
    let u = Url::parse(value).map_err(|_| "Invalid WeChat service address")?;
    let host = u.host_str().unwrap_or("");
    if u.scheme() != "https"
        || !(host == "ilinkai.weixin.qq.com" || host.ends_with(".ilinkai.weixin.qq.com"))
        || !u.username().is_empty()
        || u.password().is_some()
        || u.port().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || u.path() != "/"
    {
        return Err("Untrusted WeChat service address".into());
    }
    Ok(value.trim_end_matches('/').into())
}
pub fn client() -> Result<Client, String> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(38))
        .build()
        .map_err(|_| "Could not initialize WeChat connection".into())
}
pub async fn request(
    client: &Client,
    base: &str,
    endpoint: &str,
    token: Option<&str>,
    body: Option<Value>,
    query: &[(&str, &str)],
) -> Result<Value, String> {
    let base = origin(base)?;
    let uin = (SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos())
    .to_string();
    let mut r = client
        .request(
            if body.is_some() {
                Method::POST
            } else {
                Method::GET
            },
            format!("{base}/ilink/bot/{endpoint}"),
        )
        .query(query)
        .header("iLink-App-Id", "bot")
        .header("iLink-App-ClientVersion", "65536")
        .header("AuthorizationType", "ilink_bot_token")
        .header("X-WECHAT-UIN", STANDARD.encode(uin));
    if let Some(token) = token {
        r = r.bearer_auth(token);
    }
    if let Some(mut body) = body {
        body["base_info"] =
            json!({"channel_version":"1.0.0","bot_agent":"StockWatchCopilot/1.0.0"});
        r = r
            .header("Content-Type", "application/json")
            .body(body.to_string());
    }
    let response = r.send().await.map_err(|e| {
        if e.is_timeout() {
            "WeChat request timed out"
        } else {
            "WeChat connection failed; check the network"
        }
    })?;
    if !response.status().is_success() {
        return Err(format!(
            "WeChat service HTTP {}",
            response.status().as_u16()
        ));
    }
    // Bound both streaming and declared response sizes. Never include raw responses/tokens in errors.
    let mut response = response;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "WeChat response interrupted")?
    {
        if bytes.len() + chunk.len() > 1024 * 1024 {
            return Err("WeChat response exceeded limit".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let v: Value = serde_json::from_slice(&bytes).map_err(|_| "Invalid WeChat response")?;
    check_result(endpoint, &v)?;
    Ok(v)
}

pub(super) const CONVERSATION_REJECTED: &str =
    "WeChat rejected the conversation (-2); send a new private message to the bot";

fn check_result(endpoint: &str, v: &Value) -> Result<(), String> {
    for key in ["errcode", "ret"] {
        if let Some(code) = v[key].as_i64().filter(|n| *n != 0) {
            if endpoint == "sendmessage" && code == -2 {
                return Err(CONVERSATION_REJECTED.into());
            }
            return Err(format!(
                "WeChat service error {code}; reconnect if the session has expired"
            ));
        }
    }
    Ok(())
}
pub fn text_message(owner: &str, context: &str, id: &str, text: &str) -> Value {
    json!({"msg":{"from_user_id":"","to_user_id":owner,"client_id":id,"message_type":2,"message_state":2,
        "context_token":context,"item_list":[{"type":1,"text_item":{"text":text}}]}})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn distinguishes_send_context_rejection_from_poll_and_session_errors() {
        assert_eq!(
            check_result("sendmessage", &json!({"ret":-2})).unwrap_err(),
            CONVERSATION_REJECTED
        );
        assert_ne!(
            check_result("getupdates", &json!({"ret":-2})).unwrap_err(),
            CONVERSATION_REJECTED
        );
        assert!(
            check_result("sendmessage", &json!({"ret":-2,"errcode":-14}))
                .unwrap_err()
                .contains("-14")
        );
    }
    #[test]
    fn rejects_external_hosts_credentials_and_redirect_paths() {
        assert!(origin(ORIGIN).is_ok());
        for u in [
            "http://ilinkai.weixin.qq.com",
            "https://ilinkai.weixin.qq.com.evil.com",
            "https://user@ilinkai.weixin.qq.com",
            "https://ilinkai.weixin.qq.com/redirect",
            "https://ilinkai.weixin.qq.com/?token=x",
        ] {
            assert!(origin(u).is_err(), "{u}");
        }
    }
    #[test]
    fn builds_finished_text_message_with_the_conversation_context() {
        let v = text_message("owner", "context", "stable-id", "report");
        assert_eq!(v["msg"]["context_token"], "context");
        assert_eq!(v["msg"]["client_id"], "stable-id");
        assert_eq!(v["msg"]["item_list"][0]["text_item"]["text"], "report");
    }
}
