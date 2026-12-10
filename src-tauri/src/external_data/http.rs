use std::convert::Infallible;
use std::future::Future;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, RwLock};
use std::task::{Context, Poll};
use std::time::Duration;

use futures_util::stream;
use http_body_util::{combinators::UnsyncBoxBody, BodyExt, Full, StreamBody};
use hyper::{
    body::{Bytes, Frame, Incoming},
    header::{self, HeaderMap},
    server::conn::http1,
    service::service_fn,
    Method, Request, Response, StatusCode,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::sync::{watch, OwnedSemaphorePermit, Semaphore};

use super::auth::Preferences;
use super::contract::*;
use super::projection;
use super::sync::{Access, Store, TTL};

const TCP_CONNECTIONS: usize = 32;
const SSE_CONNECTIONS: usize = 16;
const HEARTBEAT: Duration = Duration::from_secs(15);
const CONNECTION_LIFETIME: Duration = Duration::from_secs(600);
const WRITE_TIMEOUT: Duration = Duration::from_secs(25);
const MIN_PAGE: usize = 1;
const MAX_PAGE: usize = 250;
const DEFAULT_PAGE: usize = 100;

pub type Body = UnsyncBoxBody<Bytes, Infallible>;

#[derive(Clone, Copy)]
pub enum Route {
    Health,
    Capabilities,
    Snapshot,
    Changes,
    Events,
    Reports,
}

impl Route {
    pub const ALL: &[Self] = &[
        Self::Health,
        Self::Capabilities,
        Self::Snapshot,
        Self::Changes,
        Self::Events,
        Self::Reports,
    ];

    pub fn path(self) -> &'static str {
        match self {
            Self::Health => "/health",
            Self::Capabilities => "/capabilities",
            Self::Snapshot => "/snapshot",
            Self::Changes => "/changes",
            Self::Events => "/events",
            Self::Reports => "/reports/{kind}/{id}",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Health => "health",
            Self::Capabilities => "capabilities",
            Self::Snapshot => "snapshot",
            Self::Changes => "changes",
            Self::Events => "events",
            Self::Reports => "report",
        }
    }

    fn recognize(path: &str) -> Option<(Self, &str)> {
        let suffix = path.strip_prefix(BASE)?;
        Self::ALL.iter().find_map(|route| {
            if let Self::Reports = route {
                suffix.strip_prefix("/reports/").map(|key| (*route, key))
            } else {
                (suffix == route.path()).then_some((*route, ""))
            }
        })
    }
}

pub struct Http {
    pub store: Arc<Store>,
    pub preferences: Arc<RwLock<Preferences>>,
    pub db_path: PathBuf,
    sse: Arc<Semaphore>,
    reports: Arc<Semaphore>,
}

impl Http {
    pub fn new(store: Arc<Store>, preferences: Arc<RwLock<Preferences>>, db_path: PathBuf) -> Self {
        Self {
            store,
            preferences,
            db_path,
            sse: Arc::new(Semaphore::new(SSE_CONNECTIONS)),
            reports: Arc::new(Semaphore::new(2)),
        }
    }
}

pub async fn serve(
    socket: std::net::TcpListener,
    service: Arc<Http>,
    mut stop: watch::Receiver<bool>,
) {
    let Ok(listener) = tokio::net::TcpListener::from_std(socket) else {
        return;
    };
    let Ok(address) = listener.local_addr() else {
        return;
    };
    let connections = Arc::new(Semaphore::new(TCP_CONNECTIONS));
    loop {
        let accepted = tokio::select! {
            biased;
            _ = stop.changed() => return,
            accepted = listener.accept() => accepted,
        };
        let Ok((stream, peer)) = accepted else {
            tokio::time::sleep(Duration::from_millis(250)).await;
            continue;
        };
        let peer_allowed = if address.ip().is_loopback() {
            peer.ip().is_loopback()
        } else {
            matches!(peer.ip(), std::net::IpAddr::V4(ip) if ip.is_private())
        };
        if !peer_allowed {
            continue;
        }
        let Ok(permit) = connections.clone().try_acquire_owned() else {
            continue;
        };
        let http = service.clone();
        let mut stopping = stop.clone();
        tokio::spawn(async move {
            let _permit = permit;
            let (session, mut access) = watch::channel(None);
            let recheck = http.clone();
            let mut updated = recheck.store.subscribe();
            let mut builder = http1::Builder::new();
            builder
                .timer(TokioTimer::new())
                .header_read_timeout(Duration::from_secs(5))
                .max_buf_size(16 * 1024)
                .max_headers(40);
            let connection = builder.serve_connection(
                TokioIo::new(TimedSocket {
                    stream,
                    stalled: None,
                }),
                service_fn(move |request| {
                    let http = http.clone();
                    let session = session.clone();
                    async move {
                        let response = match respond(request, http, address, session).await {
                            Ok(response) => response,
                            Err(error) => error_response(error),
                        };
                        Ok::<_, Infallible>(response)
                    }
                }),
            );
            tokio::select! {
                _ = stopping.changed() => {},
                _ = revoked(recheck, &mut access, &mut updated) => {},
                _ = tokio::time::timeout(CONNECTION_LIFETIME, connection) => {},
            }
        });
    }
}

async fn respond(
    request: Request<Incoming>,
    http: Arc<Http>,
    address: SocketAddr,
    session: watch::Sender<Option<Access>>,
) -> Result<Response<Body>, ErrorCode> {
    let headers = request.headers();
    if request.uri().authority().is_some()
        || !matches_host(headers, address)
        || headers.contains_key(header::ORIGIN)
    {
        return Err(ErrorCode::Forbidden);
    }
    let access = authenticate(headers, &http)?;
    if request.method() != Method::GET {
        return Err(ErrorCode::MethodNotAllowed);
    }
    if headers.contains_key(header::TRANSFER_ENCODING)
        || headers
            .get(header::CONTENT_LENGTH)
            .is_some_and(|value| value != "0")
        || request.uri().path().len() > 512
    {
        return Err(ErrorCode::InvalidRequest);
    }
    let (route, key) = Route::recognize(request.uri().path()).ok_or(ErrorCode::NotFound)?;
    let query = request.uri().query().unwrap_or("");
    if query.len() > 512 {
        return Err(ErrorCode::InvalidRequest);
    }
    match route {
        Route::Health => {
            no_query(query)?;
            let health = http.store.health();
            let status = if health.ready {
                StatusCode::OK
            } else {
                StatusCode::SERVICE_UNAVAILABLE
            };
            json(status, &health)
        }
        Route::Capabilities => {
            no_query(query)?;
            json(
                StatusCode::OK,
                &Capabilities {
                    service_id: SERVICE_ID,
                    protocol_version: 1,
                    contract_version: CONTRACT,
                    scopes: access.scopes.iter().copied().collect(),
                    transports: ["rest", "sse"],
                    replay_seconds: TTL.as_secs(),
                },
            )
        }
        Route::Snapshot => {
            let (page, limit) = pagination(query, "page")?;
            json(StatusCode::OK, &http.store.snapshot(&access, page, limit)?)
        }
        Route::Changes => {
            let (cursor, limit) = pagination(query, "after")?;
            let cursor = cursor.ok_or(ErrorCode::InvalidRequest)?;
            json(StatusCode::OK, &http.store.changes(&access, cursor, limit)?)
        }
        Route::Events => {
            no_query(query)?;
            let cursor = get_header(headers, "last-event-id")
                .filter(|value| !value.is_empty())
                .ok_or(ErrorCode::InvalidRequest)?;
            let response = sse(http, access.clone(), cursor.to_owned())?;
            session.send_replace(Some(access));
            Ok(response)
        }
        Route::Reports => {
            no_query(query)?;
            if !access.allows(Scope::ReportBody) {
                return Err(ErrorCode::Forbidden);
            }
            let (kind, id) = key.split_once('/').ok_or(ErrorCode::NotFound)?;
            let kind = [
                ReportKind::StockAi,
                ReportKind::TechnicalAi,
                ReportKind::Research,
            ]
            .into_iter()
            .find(|value| value.path() == kind)
            .ok_or(ErrorCode::NotFound)?;
            if id.is_empty()
                || id.len() > 160
                || !id
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"-_:.".contains(&byte))
            {
                return Err(ErrorCode::InvalidRequest);
            }
            let permit = http
                .reports
                .clone()
                .try_acquire_owned()
                .map_err(|_| ErrorCode::Capacity)?;
            let path = http.db_path.clone();
            let id = id.to_owned();
            let report = tokio::task::spawn_blocking(move || projection::report(&path, kind, id))
                .await
                .map_err(|_| ErrorCode::Unavailable)??;
            if !http.preferences.read().unwrap().permits(&access) {
                return Err(ErrorCode::Unauthorized);
            }
            let bytes = encode(&report)?;
            let frame = stream::once(async move {
                let _permit = permit;
                Ok::<_, Infallible>(Frame::data(bytes))
            });
            Ok(response(
                StatusCode::OK,
                "application/json",
                StreamBody::new(frame).boxed_unsync(),
            ))
        }
    }
}

async fn revoked(
    http: Arc<Http>,
    session: &mut watch::Receiver<Option<Access>>,
    updates: &mut watch::Receiver<u64>,
) {
    loop {
        if session
            .borrow()
            .as_ref()
            .is_some_and(|access| !http.preferences.read().unwrap().permits(access))
        {
            return;
        }
        tokio::select! {
            _ = updates.changed() => {},
            result = session.changed() => if result.is_err() { return },
        }
    }
}

struct TimedSocket {
    stream: tokio::net::TcpStream,
    stalled: Option<Pin<Box<tokio::time::Sleep>>>,
}

impl AsyncRead for TimedSocket {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        into: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.stream).poll_read(cx, into)
    }
}

impl AsyncWrite for TimedSocket {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        bytes: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        match Pin::new(&mut self.stream).poll_write(cx, bytes) {
            Poll::Ready(result) => {
                self.stalled = None;
                Poll::Ready(result)
            }
            Poll::Pending => {
                let deadline = self
                    .stalled
                    .get_or_insert_with(|| Box::pin(tokio::time::sleep(WRITE_TIMEOUT)));
                if deadline.as_mut().poll(cx).is_ready() {
                    Poll::Ready(Err(std::io::ErrorKind::TimedOut.into()))
                } else {
                    Poll::Pending
                }
            }
        }
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.stream).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.stream).poll_shutdown(cx)
    }
}

fn get_header<T: hyper::header::AsHeaderName>(headers: &HeaderMap, key: T) -> Option<&str> {
    let entries = headers.get_all(key);
    let mut iter = entries.iter();
    let value = iter.next()?.to_str().ok()?;
    iter.next().is_none().then_some(value)
}

fn matches_host(headers: &HeaderMap, address: SocketAddr) -> bool {
    let Some(value) = get_header(headers, header::HOST) else {
        return false;
    };
    if let Ok(host) = value.parse::<SocketAddr>() {
        return host == address;
    }
    address.port() == 80 && value == address.ip().to_string()
}

fn authenticate(headers: &HeaderMap, http: &Http) -> Result<Access, ErrorCode> {
    let (scheme, value) = get_header(headers, header::AUTHORIZATION)
        .and_then(|header| header.split_once(' '))
        .ok_or(ErrorCode::Unauthorized)?;
    if !scheme.eq_ignore_ascii_case("bearer") || value.len() > 100 {
        return Err(ErrorCode::Unauthorized);
    }
    http.preferences
        .read()
        .unwrap()
        .authenticate(value)
        .ok_or(ErrorCode::Unauthorized)
}

fn no_query(query: &str) -> Result<(), ErrorCode> {
    if query.is_empty() {
        Ok(())
    } else {
        Err(ErrorCode::InvalidRequest)
    }
}

fn pagination<'a>(query: &'a str, key: &str) -> Result<(Option<&'a str>, usize), ErrorCode> {
    let mut cursor = None;
    let mut limit = None;
    for pair in query.split('&').filter(|pair| !pair.is_empty()) {
        let (name, value) = pair.split_once('=').ok_or(ErrorCode::InvalidRequest)?;
        match name {
            "limit" if limit.is_none() => {
                let parsed = value
                    .parse::<usize>()
                    .map_err(|_| ErrorCode::InvalidRequest)?;
                if !(MIN_PAGE..=MAX_PAGE).contains(&parsed) {
                    return Err(ErrorCode::InvalidRequest);
                }
                limit = Some(parsed);
            }
            name if name == key && cursor.is_none() && !value.is_empty() => cursor = Some(value),
            _ => return Err(ErrorCode::InvalidRequest),
        }
    }
    Ok((cursor, limit.unwrap_or(DEFAULT_PAGE)))
}

struct Subscription {
    http: Arc<Http>,
    access: Access,
    cursor: String,
    changed: watch::Receiver<u64>,
    _permit: OwnedSemaphorePermit,
    done: bool,
    initial: bool,
}

fn sse(http: Arc<Http>, access: Access, cursor: String) -> Result<Response<Body>, ErrorCode> {
    let changed = http.store.subscribe();
    http.store.changes(&access, &cursor, 1)?;
    let permit = http
        .sse
        .clone()
        .try_acquire_owned()
        .map_err(|_| ErrorCode::Capacity)?;
    let subscription = Subscription {
        http,
        access,
        cursor,
        changed,
        _permit: permit,
        done: false,
        initial: true,
    };
    let events = stream::unfold(subscription, |mut state| async move {
        if state.done {
            return None;
        }
        if state.initial {
            state.initial = false;
            return Some((
                Ok::<_, Infallible>(Frame::data(Bytes::from_static(b": connected\n\n"))),
                state,
            ));
        }
        loop {
            if !state
                .http
                .preferences
                .read()
                .unwrap()
                .permits(&state.access)
            {
                return None;
            }
            let event = match state.http.store.changes(&state.access, &state.cursor, 1) {
                Ok(mut changes) => {
                    state.cursor = changes.cursor;
                    if let Some(delta) = changes.events.pop() {
                        let Ok(body) = serde_json::to_string(&delta) else {
                            return None;
                        };
                        format!("id: {}\nevent: change\ndata: {body}\n\n", delta.cursor)
                    } else {
                        match tokio::time::timeout(HEARTBEAT, state.changed.changed()).await {
                            Ok(Ok(())) => continue,
                            Ok(Err(_)) => return None,
                            Err(_) => ": heartbeat\n\n".into(),
                        }
                    }
                }
                Err(code) => {
                    state.done = true;
                    let body = serde_json::to_string(&StreamReset { code }).ok()?;
                    format!("event: reset\ndata: {body}\n\n")
                }
            };
            return Some((Ok(Frame::data(Bytes::from(event))), state));
        }
    });
    let mut result = response(
        StatusCode::OK,
        "text/event-stream",
        StreamBody::new(events).boxed_unsync(),
    );
    result
        .headers_mut()
        .insert("x-accel-buffering", header::HeaderValue::from_static("no"));
    Ok(result)
}

fn encode(value: &impl serde::Serialize) -> Result<Bytes, ErrorCode> {
    serde_json::to_vec(value)
        .map(Bytes::from)
        .map_err(|_| ErrorCode::Unavailable)
}

fn json(status: StatusCode, value: &impl serde::Serialize) -> Result<Response<Body>, ErrorCode> {
    Ok(response(
        status,
        "application/json",
        Full::new(encode(value)?).boxed_unsync(),
    ))
}

fn response(status: StatusCode, media: &'static str, body: Body) -> Response<Body> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, media)
        .header(header::CACHE_CONTROL, "no-store")
        .header("x-content-type-options", "nosniff")
        .body(body)
        .unwrap()
}

pub fn error_response(code: ErrorCode) -> Response<Body> {
    let status = match code {
        ErrorCode::Unauthorized => StatusCode::UNAUTHORIZED,
        ErrorCode::Forbidden => StatusCode::FORBIDDEN,
        ErrorCode::InvalidRequest => StatusCode::BAD_REQUEST,
        ErrorCode::NotFound => StatusCode::NOT_FOUND,
        ErrorCode::MethodNotAllowed => StatusCode::METHOD_NOT_ALLOWED,
        ErrorCode::ResyncRequired => StatusCode::CONFLICT,
        ErrorCode::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
        ErrorCode::Capacity => StatusCode::TOO_MANY_REQUESTS,
        ErrorCode::ResponseTooLarge => StatusCode::PAYLOAD_TOO_LARGE,
    };
    let mut result = json(status, &ErrorBody { code }).unwrap();
    if status == StatusCode::UNAUTHORIZED {
        result.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            header::HeaderValue::from_static("Bearer"),
        );
    }
    if status == StatusCode::METHOD_NOT_ALLOWED {
        result
            .headers_mut()
            .insert(header::ALLOW, header::HeaderValue::from_static("GET"));
    }
    result
}
