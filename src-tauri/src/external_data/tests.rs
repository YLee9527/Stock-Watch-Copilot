use std::collections::BTreeSet;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

use reqwest::{Client, Response, StatusCode};
use serde_json::Value;
use tokio::sync::watch;

use crate::storage::StorageDb;

use super::auth::{Config, Preferences, TokenAction};
use super::contract::{ErrorCode, Lane, Row, Scope};
use super::projection::{self, Rows};
use super::sync::{Access, Store};
use super::{http, Diagnostic, Source};

struct Sandbox(PathBuf);

impl Sandbox {
    fn new() -> Self {
        let path =
            std::env::temp_dir().join(format!("guanyan-projection-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn database(&self) -> StorageDb {
        let db = StorageDb::open(&self.0.join("fixture.sqlite3")).unwrap();
        db.connection.execute_batch("
            INSERT INTO app_settings(id,active_provider_id,fallback_provider_ids, refresh_interval_ms,
              auto_refresh_enabled,request_timeout_ms,near_price_threshold,updated_at)
              VALUES ('default','sina','[]',5000,1,1000,0.02,'2000-01-01T00:00:00Z');
            INSERT INTO stock_lanes(id,name,sort_order,created_at,updated_at)
              VALUES ('lane','Synthetic',0,'2000-01-01T00:00:00Z','2000-01-01T00:00:00Z');
            INSERT INTO stock_cards(id,lane_id,market,symbol,name,planned_buy_price,planned_sell_price,pinned,sort_order,created_at,updated_at)
              VALUES ('card','lane','SZ','000001','Synthetic',10,20,1,0,'2000-01-01T00:00:00Z','2000-01-01T00:00:00Z');
            INSERT INTO alert_states(stock_card_id, alert_kind,target_price,last_state,updated_at)
              VALUES ('card','near_buy',10,'near','2000-01-01T00:00:00Z'),
                     ('card','near_buy',8,'near','2000-01-01T00:00:00Z');
        ").unwrap();
        db
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn token(
    preferences: &mut Preferences,
    scopes: impl IntoIterator<Item = Scope>,
) -> (String, Access) {
    let secret = preferences
        .edit(TokenAction::Create {
            label: "fixture".into(),
            scopes: scopes.into_iter().collect(),
        })
        .unwrap()
        .unwrap()
        .secret;
    let access = preferences.authenticate(&secret).unwrap();
    (secret, access)
}

fn lane(rows: &mut Rows, key: &str) {
    projection::add(
        rows,
        "lanes",
        key,
        Row::Lanes(Lane {
            id: key.to_string(),
            name: "synthetic".into(),
            sort_order: 0,
            updated_at: "2000-01-01T00:00:00Z".into(),
        }),
    );
}

#[test]
fn lan_needs_its_own_opt_in_and_uses_a_private_literal() {
    let mut config = Config::default();
    assert!(!config.enabled && !config.allow_lan);
    assert!(config.socket().unwrap().ip().is_loopback());
    config.address = "192.168.1.2".parse().unwrap();
    assert!(config.socket().is_err());
    config.allow_lan = true;
    assert!(config.socket().is_ok());
    for address in ["0.0.0.0", "::", "8.8.8.8", "169.254.1.2"] {
        config.address = address.parse().unwrap();
        assert!(config.socket().is_err());
    }
    config.address = "::1".parse().unwrap();
    assert!(config.socket().is_ok());
}

#[test]
fn snapshot_pages_are_frozen_and_cursor_is_scoped() {
    let store = Store::new().unwrap();
    let generation = store.generation();
    let mut prefs = Preferences::default();
    let (_, user) = token(&mut prefs, [Scope::Board]);
    let (_, other) = token(&mut prefs, [Scope::Board]);
    let (_, empty) = token(&mut prefs, []);
    let mut initial = Rows::new();
    lane(&mut initial, "1");
    lane(&mut initial, "2");
    store.replace(initial, generation, true).unwrap();
    let page = store.snapshot(&user, None, 1).unwrap();
    let next = page.next_page.as_deref().unwrap();
    assert!(store.snapshot(&empty, None, 1).unwrap().records.is_empty());
    assert_eq!(
        store.snapshot(&other, Some(next), 1).err(),
        Some(ErrorCode::ResyncRequired)
    );

    let mut latest = Rows::new();
    lane(&mut latest, "3");
    store.replace(latest, generation, true).unwrap();

    let frozen = store.snapshot(&user, Some(next), 1).unwrap();
    assert_eq!(frozen.cursor, page.cursor);
    assert_eq!(frozen.records[0].key, "lanes/2");
    let first = store.changes(&user, &page.cursor, 2).unwrap();
    assert!(first.has_more);
    let last = store.changes(&user, &first.cursor, 2).unwrap();
    assert_eq!(last.events.len(), 1);
    assert!(!last.has_more);
    store.reset();
    assert_eq!(
        store.changes(&user, &last.cursor, 1).err(),
        Some(ErrorCode::ResyncRequired)
    );
    assert_eq!(
        store.replace(Rows::new(), generation, true),
        Err(ErrorCode::ResyncRequired)
    );
}

#[test]
fn replay_and_snapshot_capacity_issue_a_scoped_reset() {
    let store = Store::new().unwrap();
    let generation = store.generation();
    let mut prefs = Preferences::default();
    let (_, board) = token(&mut prefs, [Scope::Board]);
    let (_, quotes) = token(&mut prefs, [Scope::Quotes]);
    let mut rows = Rows::new();
    lane(&mut rows, "1");
    lane(&mut rows, "2");
    store.replace(rows, generation, true).unwrap();
    let first = store.snapshot(&board, None, 1).unwrap();
    let narrower = store.snapshot(&quotes, None, 1).unwrap();
    for _ in 0..4 {
        store.snapshot(&board, None, 1).unwrap();
    }
    assert_eq!(
        store.snapshot(&board, first.next_page.as_deref(), 1).err(),
        Some(ErrorCode::ResyncRequired)
    );

    let mut burst = Rows::new();
    for index in 0..2_100 {
        lane(&mut burst, &index.to_string());
    }
    store.replace(burst, generation, true).unwrap();
    assert_eq!(
        store.changes(&board, &first.cursor, 1).err(),
        Some(ErrorCode::ResyncRequired)
    );
    assert!(store
        .changes(&quotes, &narrower.cursor, 1)
        .unwrap()
        .events
        .is_empty());
}

#[test]
fn revoked_and_rotated_credentials_do_not_remain_valid_or_persist_in_plaintext() {
    let fixture = Sandbox::new();
    let path = fixture.0.join("prefs.json");
    let mut preferences = Preferences::default();
    let (secret, access) = token(&mut preferences, [Scope::Board]);
    preferences.save(&path).unwrap();
    assert!(!std::fs::read_to_string(&path).unwrap().contains(&secret));
    assert!(Preferences::load(&path)
        .unwrap()
        .authenticate(&secret)
        .is_some());
    preferences
        .edit(TokenAction::Update {
            id: access.token,
            label: "updated".into(),
            scopes: BTreeSet::new(),
        })
        .unwrap();
    assert!(!preferences.permits(&access));
    assert!(preferences.authenticate(&secret).unwrap().scopes.is_empty());
    let updated = preferences
        .edit(TokenAction::Rotate { id: access.token })
        .unwrap()
        .unwrap();
    assert!(preferences.authenticate(&secret).is_none());
    assert!(preferences.authenticate(&updated.secret).is_some());
    preferences
        .edit(TokenAction::Revoke { id: access.token })
        .unwrap();
    assert!(preferences.authenticate(&updated.secret).is_none());
}

#[test]
fn projected_rule_condition_cannot_create_an_event_and_legacy_pin_is_ignored() {
    let fixture = Sandbox::new();
    let db = fixture.database();
    let readonly = projection::open(&fixture.0.join("fixture.sqlite3")).unwrap();
    assert!(readonly
        .connection
        .execute("DELETE FROM stock_cards", [])
        .is_err());
    let model = projection::Persisted::load(&readonly, None).unwrap();
    assert!(matches!(&model.rows["cards/card"].record, Row::Cards(card) if !card.is_pinned));
    assert!(
        matches!(&model.rows["price_conditions/card/near_buy/10"].record, Row::PriceConditions(value) if value.last_state == "near")
    );
    assert!(!model.rows.contains_key("price_conditions/card/near_buy/8"));
    assert!(!model
        .rows
        .values()
        .any(|row| matches!(row.record, Row::PriceEvents(_) | Row::TechnicalEvents(_))));
    db.connection.execute_batch("
        INSERT INTO alert_events(id,stock_card_id,market,symbol,alert_kind,target_price,current_price,message,notified_at,created_at)
          VALUES ('saved','card','SZ','000001','near_buy',10,10,'message','2000-01-01T00:00:00Z','2000-01-01T00:00:00Z');
        INSERT INTO floating_stock_windows(stock_card_id,is_pinned,x,y,width,height,created_at,updated_at)
          VALUES ('card',1,0,0,240,240,'2000-01-01T00:00:00Z','2000-01-01T00:00:00Z');
    ").unwrap();
    let model = projection::Persisted::load(&readonly, Some(&model)).unwrap();
    assert!(matches!(&model.rows["cards/card"].record, Row::Cards(card) if card.is_pinned));
    assert!(
        matches!(&model.rows["price_events/saved"].record, Row::PriceEvents(event) if event.notified_at.starts_with("2000"))
    );
}

struct Listener {
    base: String,
    client: Client,
    preferences: Arc<RwLock<Preferences>>,
    store: Arc<Store>,
    stop: watch::Sender<bool>,
    worker: tokio::task::JoinHandle<()>,
}

impl Listener {
    async fn start(path: PathBuf) -> Self {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/api/v1", socket.local_addr().unwrap());
        socket.set_nonblocking(true).unwrap();
        let store = Arc::new(Store::new().unwrap());
        let preferences = Arc::new(RwLock::new(Preferences::default()));
        let (stop, rx) = watch::channel(false);
        tokio::spawn(http::serve(
            socket,
            Arc::new(http::Http::new(
                store.clone(),
                preferences.clone(),
                path.clone(),
            )),
            rx.clone(),
        ));
        let source = Source {
            db_path: path,
            store: store.clone(),
            diagnostics: Arc::new(Mutex::new(std::collections::VecDeque::<Diagnostic>::new())),
            stop: rx,
            producer: Arc::new(Mutex::new(super::Producer::default())),
            restore: Arc::new(std::sync::atomic::AtomicU64::new(0)),
        };
        let worker = tokio::task::spawn_blocking(move || source.run());
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .connect_timeout(Duration::from_secs(2))
            .read_timeout(Duration::from_secs(3))
            .build()
            .unwrap();
        Self {
            base,
            client,
            preferences,
            store,
            stop,
            worker,
        }
    }

    fn issue(&self, scopes: impl IntoIterator<Item = Scope>) -> (String, Access) {
        token(&mut self.preferences.write().unwrap(), scopes)
    }

    fn get(&self, path: &str) -> reqwest::RequestBuilder {
        self.client.get(self.base.clone() + path)
    }

    async fn snapshot(&self, secret: &str) -> Value {
        for _ in 0..50 {
            let response = self
                .get("/snapshot")
                .bearer_auth(secret)
                .send()
                .await
                .unwrap();
            if response.status() == StatusCode::OK {
                return content(response).await;
            }
            assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        panic!("fixture did not become ready");
    }

    async fn shutdown(self) {
        let _ = self.stop.send(true);
        self.worker.await.unwrap();
    }
}

async fn read_event(stream: &mut Response, pending: &mut String) -> Value {
    loop {
        if let Some(end) = pending.find("\n\n") {
            let frame = pending.drain(..end + 2).collect::<String>();
            if let Some(line) = frame.lines().find_map(|line| line.strip_prefix("data: ")) {
                return serde_json::from_str(line).unwrap();
            }
        } else {
            let bytes = stream
                .chunk()
                .await
                .unwrap()
                .expect("stream ended before change");
            pending.push_str(std::str::from_utf8(&bytes).unwrap());
        }
    }
}

async fn content(response: Response) -> Value {
    serde_json::from_slice(&response.bytes().await.unwrap()).unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn http_and_sse_enforce_auth_access_and_read_only_routes() {
    let fixture = Sandbox::new();
    let db = fixture.database();
    let server = Listener::start(fixture.0.join("fixture.sqlite3")).await;
    let (secret, access) = server.issue([Scope::Board]);

    assert_eq!(
        server.get("/health").send().await.unwrap().status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        server
            .get("/health")
            .header("Host", "other.example")
            .bearer_auth(&secret)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        server
            .get("/health")
            .header("Origin", "https://example.net")
            .bearer_auth(&secret)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        server
            .client
            .post(server.base.clone() + "/snapshot")
            .bearer_auth(&secret)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::METHOD_NOT_ALLOWED
    );
    assert_eq!(
        server
            .get("/reports/research/missing")
            .bearer_auth(&secret)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    let snapshot = server.snapshot(&secret).await;
    assert_eq!(snapshot["records"].as_array().unwrap().len(), 2);
    assert!(!snapshot.to_string().contains("plannedBuyPrice"));
    let cursor = snapshot["cursor"].as_str().unwrap();
    let mut stream = server
        .get("/events")
        .header("Last-Event-ID", cursor)
        .bearer_auth(&secret)
        .send()
        .await
        .unwrap();
    assert_eq!(stream.status(), StatusCode::OK);
    let mut pending = String::new();
    db.connection
        .execute("UPDATE stock_lanes SET name='Changed' WHERE id='lane'", [])
        .unwrap();
    let event = read_event(&mut stream, &mut pending).await;
    assert_eq!(
        event["change"]["record"]["record"]["data"]["name"],
        "Changed"
    );

    let changes = content(
        server
            .get(&format!("/changes?after={cursor}"))
            .bearer_auth(&secret)
            .send()
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(changes["events"][0], event);
    drop(stream);
    db.connection
        .execute(
            "UPDATE stock_lanes SET name='While disconnected' WHERE id='lane'",
            [],
        )
        .unwrap();
    let mut stream = server
        .get("/events")
        .header("Last-Event-ID", event["cursor"].as_str().unwrap())
        .bearer_auth(&secret)
        .send()
        .await
        .unwrap();
    let recovered = read_event(&mut stream, &mut String::new()).await;
    assert_eq!(
        recovered["change"]["record"]["record"]["data"]["name"],
        "While disconnected"
    );
    {
        let mut preferences = server.preferences.write().unwrap();
        preferences
            .edit(TokenAction::Update {
                id: access.token,
                label: "fixture".into(),
                scopes: BTreeSet::new(),
            })
            .unwrap();
    }
    server.store.invalidate_access();
    assert!(!matches!(stream.chunk().await, Ok(Some(_))));
    let stale = server
        .get(&format!("/changes?after={cursor}"))
        .bearer_auth(&secret)
        .send()
        .await
        .unwrap();
    assert_eq!(stale.status(), StatusCode::CONFLICT);
    let current = server.snapshot(&secret).await;
    assert!(current["records"].as_array().unwrap().is_empty());
    server.shutdown().await;
}

#[test]
fn business_validity_does_not_extend_with_producer_heartbeat() {
    let clock = chrono::DateTime::parse_from_rfc3339("2026-12-10T01:00:00Z")
        .unwrap()
        .to_utc();
    use super::contract::{QuoteStatus, Validity};
    assert_eq!(
        projection::validity(
            Some(5.0),
            QuoteStatus::Ok,
            "2026-12-10T00:59:54Z",
            15_000,
            clock
        ),
        Validity::Current
    );
    assert_eq!(
        projection::validity(
            Some(5.0),
            QuoteStatus::Ok,
            "2026-12-10T00:59:40Z",
            15_000,
            clock
        ),
        Validity::Stale
    );
    assert_eq!(
        projection::validity(
            Some(5.0),
            QuoteStatus::Error,
            "2026-12-10T00:59:54Z",
            15_000,
            clock
        ),
        Validity::Stale
    );
    assert_eq!(
        projection::validity(
            None,
            QuoteStatus::NotFound,
            "2026-12-10T00:59:54Z",
            15_000,
            clock
        ),
        Validity::Unavailable
    );
    let mut producer = super::Producer::default();
    producer.heartbeat(super::producer::Heartbeat {
        session: uuid::Uuid::new_v4(),
        started_at: 0,
        state: super::contract::ProducerState::Ready,
    });
    assert!(producer.online());
    producer.last = Some(Instant::now() - Duration::from_secs(21));
    assert!(!producer.online());
}

fn p95(values: &mut [Duration]) -> Duration {
    values.sort_unstable();
    values[(values.len() * 95).div_ceil(100) - 1]
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "local loopback performance acceptance with synthetic data"]
async fn m4_synthetic_listener_budget() {
    let fixture = Sandbox::new();
    let db = fixture.database();
    db.connection.execute_batch("
        WITH RECURSIVE n(id) AS (VALUES(1) UNION ALL SELECT id+1 FROM n WHERE id<999)
        INSERT INTO stock_cards(id,lane_id,market,symbol,name,pinned,sort_order,created_at,updated_at)
         SELECT 'card-'||id,'lane','SZ',printf('%06d',id+1),'Synthetic',0,id,'2000-01-01T00:00:00Z','2000-01-01T00:00:00Z' FROM n;
        WITH RECURSIVE n(id) AS (VALUES(1) UNION ALL SELECT id+1 FROM n WHERE id<10000)
        INSERT INTO alert_events(id,stock_card_id,market,symbol,alert_kind,target_price,current_price,message,notified_at,created_at)
         SELECT 'event-'||id,'card','SZ','000001','near_buy',10,10,'synthetic','2000-01-01T00:00:00Z','2000-01-01T00:00:00Z' FROM n;
    ").unwrap();
    let baseline = resources();
    let server = Listener::start(fixture.0.join("fixture.sqlite3")).await;
    let (secret, _) = server.issue([Scope::Board, Scope::AlertEvents]);
    let first = server.snapshot(&secret).await;
    let idle_start = resources();
    tokio::time::sleep(Duration::from_secs(10)).await;
    let idle_end = resources();
    let idle_cpu = (idle_end.1 - idle_start.1) * 10.0;
    let mut readers = Vec::new();
    for _ in 0..8 {
        let response = server
            .get("/events")
            .header("Last-Event-ID", first["cursor"].as_str().unwrap())
            .bearer_auth(&secret)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        readers.push((response, String::new()));
    }
    let mut frames = Vec::new();
    let mut snapshots = Vec::new();
    for index in 0..20 {
        let before = Instant::now();
        let response = server
            .get("/snapshot")
            .bearer_auth(&secret)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let _ = content(response).await;
        snapshots.push(before.elapsed());
        db.connection
            .execute(
                "UPDATE stock_lanes SET name=?1 WHERE id='lane'",
                [format!("Synthetic {index}")],
            )
            .unwrap();
        let committed = Instant::now();
        for (response, pending) in &mut readers {
            let frame = read_event(response, pending).await;
            assert_eq!(frame["change"]["record"]["key"], "lanes/lane");
        }
        frames.push(committed.elapsed());
    }
    let end = resources();
    let memory_mib = end.0.saturating_sub(baseline.0) as f64 / 1024.0;
    let snapshot_p95 = p95(&mut snapshots);
    let sse_p95 = p95(&mut frames);
    eprintln!("snapshot P95={snapshot_p95:?}; SSE P95={sse_p95:?}; idle single-core CPU={idle_cpu:.2}%; incremental RSS={memory_mib:.2} MiB");
    assert!(snapshot_p95 <= Duration::from_millis(500));
    assert!(sse_p95 <= Duration::from_secs(1));
    assert!(idle_cpu <= 1.0);
    assert!(memory_mib <= 64.0);
    server.shutdown().await;
}

fn resources() -> (usize, f64) {
    let output = std::process::Command::new("ps")
        .args(["-p", &std::process::id().to_string(), "-o", "rss=,time="])
        .output()
        .unwrap();
    let output = String::from_utf8(output.stdout).unwrap();
    let mut fields = output.split_whitespace();
    let rss = fields.next().unwrap().parse::<usize>().unwrap();
    let cpu = fields.next().unwrap().split(':').fold(0.0, |total, part| {
        total * 60.0 + part.parse::<f64>().unwrap()
    });
    (rss, cpu)
}
