use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::{hmac, rand};
use uuid::Uuid;

use super::contract::*;
use super::projection::{self, Rows};

pub const TTL: Duration = Duration::from_secs(300);
const REPLAY_BYTES: usize = 8 * 1024 * 1024;
const REPLAY_COUNT: usize = 2048;
const SNAPSHOT_BYTES: usize = 16 * 1024 * 1024;
const SNAPSHOT_COUNT: usize = 4;
const CURRENT_BYTES: usize = 24 * 1024 * 1024;
const RESPONSE_BYTES: usize = 768 * 1024;
const RECORD_BYTES: usize = RESPONSE_BYTES / 2;

#[derive(Clone)]
pub struct Access {
    pub token: Uuid,
    pub revision: Uuid,
    pub scopes: BTreeSet<Scope>,
}

impl Access {
    pub fn allows(&self, scope: Scope) -> bool {
        self.scopes.contains(&scope)
    }
}

struct Frozen {
    id: Uuid,
    owner: Uuid,
    created: Instant,
    bytes: usize,
    cursor: String,
    generated_at: String,
    records: Vec<Arc<Entry>>,
}

struct Entry {
    bytes: usize,
    record: Arc<Record>,
}

struct Event {
    sequence: u64,
    at: Instant,
    bytes: usize,
    scope: Scope,
    change: Change,
}

struct State {
    epoch: Uuid,
    sequence: u64,
    current: BTreeMap<String, Arc<Entry>>,
    replay: VecDeque<Event>,
    replay_bytes: usize,
    evicted: BTreeMap<Scope, u64>,
    snapshots: VecDeque<Frozen>,
    snapshot_bytes: usize,
    ready: bool,
    current_ok: bool,
}

pub struct Store {
    key: hmac::Key,
    state: Mutex<State>,
    signal: tokio::sync::watch::Sender<u64>,
}

impl Store {
    pub fn new() -> Result<Self, String> {
        let key = hmac::Key::generate(hmac::HMAC_SHA256, &rand::SystemRandom::new())
            .map_err(|_| "random_unavailable".to_string())?;
        Ok(Self {
            key,
            state: Mutex::new(State {
                epoch: Uuid::new_v4(),
                sequence: 0,
                current: BTreeMap::new(),
                replay: VecDeque::new(),
                replay_bytes: 0,
                evicted: BTreeMap::new(),
                snapshots: VecDeque::new(),
                snapshot_bytes: 0,
                ready: false,
                current_ok: false,
            }),
            signal: tokio::sync::watch::channel(0).0,
        })
    }

    pub fn reset(&self) {
        let mut state = self.state.lock().unwrap();
        state.epoch = Uuid::new_v4();
        state.sequence = 0;
        state.current.clear();
        state.replay.clear();
        state.replay_bytes = 0;
        state.evicted.clear();
        state.snapshots.clear();
        state.snapshot_bytes = 0;
        state.ready = false;
        state.current_ok = false;
        self.notify();
    }

    pub fn health(&self) -> Health {
        let state = self.state.lock().unwrap();
        Health {
            alive: true,
            ready: state.ready,
            projection_current: state.current_ok,
        }
    }

    pub fn degraded(&self) {
        self.state.lock().unwrap().current_ok = false;
    }

    pub fn generation(&self) -> Uuid {
        self.state.lock().unwrap().epoch
    }

    pub fn subscribe(&self) -> tokio::sync::watch::Receiver<u64> {
        self.signal.subscribe()
    }

    pub fn invalidate_access(&self) {
        self.notify();
    }

    fn notify(&self) {
        self.signal
            .send_modify(|value| *value = value.wrapping_add(1));
    }

    pub fn replace(
        &self,
        rows: Rows,
        generation: Uuid,
        projection_current: bool,
    ) -> Result<(), ErrorCode> {
        let mut state = self.state.lock().unwrap();
        if state.epoch != generation {
            return Err(ErrorCode::ResyncRequired);
        }
        state.expire();
        let mut bytes = 0;
        let mut current = BTreeMap::new();
        for (key, record) in rows {
            let previous = state.current.get(&key);
            let entry = if let Some(entry) = previous
                .filter(|entry| Arc::ptr_eq(&entry.record, &record) || entry.record == record)
            {
                entry.clone()
            } else {
                let size = serde_json::to_vec(&record)
                    .map_err(|_| ErrorCode::Unavailable)?
                    .len();
                if size > RECORD_BYTES {
                    return Err(ErrorCode::ResponseTooLarge);
                }
                Arc::new(Entry {
                    bytes: size,
                    record,
                })
            };
            bytes += entry.bytes;
            if bytes > CURRENT_BYTES {
                return Err(ErrorCode::Capacity);
            }
            current.insert(key, entry);
        }

        let old = std::mem::replace(&mut state.current, current);
        if state.ready {
            let changes: Vec<_> = old
                .iter()
                .filter(|(key, _)| !state.current.contains_key(*key))
                .map(|(key, entry)| {
                    (
                        entry.record.record.scope(),
                        key.len() + 128,
                        Change::Delete { key: key.clone() },
                    )
                })
                .chain(
                    state
                        .current
                        .iter()
                        .filter(|(key, entry)| {
                            old.get(*key).is_none_or(|prior| !Arc::ptr_eq(prior, entry))
                        })
                        .map(|(_, entry)| {
                            (
                                entry.record.record.scope(),
                                entry.bytes + 128,
                                Change::Upsert {
                                    record: entry.record.clone(),
                                },
                            )
                        }),
                )
                .collect();
            if !changes.is_empty() {
                for (scope, bytes, change) in changes {
                    state.push(scope, bytes, change);
                }
                self.notify();
            }
        }
        state.ready = true;
        state.current_ok = projection_current;
        Ok(())
    }

    pub fn snapshot(
        &self,
        access: &Access,
        page: Option<&str>,
        limit: usize,
    ) -> Result<Snapshot, ErrorCode> {
        let mut state = self.state.lock().unwrap();
        state.expire();
        if let Some(token) = page {
            let (id, start) = self.decode('p', access, token)?;
            let frozen = state
                .snapshots
                .iter()
                .find(|snapshot| snapshot.id == id && snapshot.owner == access.revision)
                .ok_or(ErrorCode::ResyncRequired)?;
            self.sequence(&state, access, &frozen.cursor)?;
            return self.page(access, frozen, start as usize, limit);
        }
        if !state.ready {
            return Err(ErrorCode::Unavailable);
        }
        let records: Vec<_> = state
            .current
            .values()
            .filter(|entry| access.allows(entry.record.record.scope()))
            .cloned()
            .collect();
        let bytes = records.iter().map(|entry| entry.bytes).sum();
        let frozen = Frozen {
            id: Uuid::new_v4(),
            owner: access.revision,
            created: Instant::now(),
            bytes,
            cursor: self.encode('c', access, state.epoch, state.sequence),
            generated_at: projection::now(),
            records,
        };
        let result = self.page(access, &frozen, 0, limit)?;
        if result.next_page.is_some() {
            if bytes > SNAPSHOT_BYTES {
                return Err(ErrorCode::Capacity);
            }
            while state.snapshots.len() >= SNAPSHOT_COUNT
                || state.snapshot_bytes + bytes > SNAPSHOT_BYTES
            {
                state.remove_snapshot();
            }
            state.snapshot_bytes += bytes;
            state.snapshots.push_back(frozen);
        }
        Ok(result)
    }

    fn page(
        &self,
        access: &Access,
        frozen: &Frozen,
        start: usize,
        limit: usize,
    ) -> Result<Snapshot, ErrorCode> {
        let mut bytes = 0;
        let records = frozen
            .records
            .get(start..)
            .ok_or(ErrorCode::InvalidRequest)?
            .iter()
            .take(limit)
            .take_while(|entry| {
                bytes += entry.bytes + 1;
                bytes <= RESPONSE_BYTES
            })
            .map(|entry| entry.record.clone())
            .collect::<Vec<_>>();
        let next = start + records.len();
        Ok(Snapshot {
            cursor: frozen.cursor.clone(),
            generated_at: frozen.generated_at.clone(),
            next_page: (next < frozen.records.len())
                .then(|| self.encode('p', access, frozen.id, next as u64)),
            records,
        })
    }

    pub fn changes(
        &self,
        access: &Access,
        cursor: &str,
        limit: usize,
    ) -> Result<Changes, ErrorCode> {
        let mut state = self.state.lock().unwrap();
        state.expire();
        let after = self.sequence(&state, access, cursor)?;
        let mut bytes = 0;
        let mut next = after;
        let mut has_more = false;
        let mut events = Vec::new();
        for event in state.replay.iter().filter(|event| event.sequence > after) {
            if access.allows(event.scope) {
                if events.len() == limit || bytes + event.bytes > RESPONSE_BYTES {
                    has_more = true;
                    break;
                }
                bytes += event.bytes;
                events.push(Delta {
                    cursor: self.encode('c', access, state.epoch, event.sequence),
                    change: event.change.clone(),
                });
            }
            next = event.sequence;
        }
        Ok(Changes {
            cursor: self.encode('c', access, state.epoch, next),
            has_more,
            events,
        })
    }

    fn sequence(&self, state: &State, access: &Access, cursor: &str) -> Result<u64, ErrorCode> {
        let (epoch, sequence) = self.decode('c', access, cursor)?;
        if epoch != state.epoch
            || sequence > state.sequence
            || access.scopes.iter().any(|scope| {
                state
                    .evicted
                    .get(scope)
                    .is_some_and(|evicted| *evicted > sequence)
            })
        {
            return Err(ErrorCode::ResyncRequired);
        }
        Ok(sequence)
    }

    fn encode(&self, kind: char, access: &Access, id: Uuid, sequence: u64) -> String {
        let text = format!("{kind}.{id}.{sequence}");
        let signature = hmac::sign(&self.key, format!("{}.{text}", access.revision).as_bytes());
        format!("{text}.{}", URL_SAFE_NO_PAD.encode(signature.as_ref()))
    }

    fn decode(&self, kind: char, access: &Access, cursor: &str) -> Result<(Uuid, u64), ErrorCode> {
        if cursor.len() > 160 {
            return Err(ErrorCode::InvalidRequest);
        }
        let (data, signature) = cursor.rsplit_once('.').ok_or(ErrorCode::InvalidRequest)?;
        let signature = URL_SAFE_NO_PAD
            .decode(signature)
            .map_err(|_| ErrorCode::InvalidRequest)?;
        hmac::verify(
            &self.key,
            format!("{}.{data}", access.revision).as_bytes(),
            &signature,
        )
        .map_err(|_| ErrorCode::ResyncRequired)?;
        let (prefix, rest) = data.split_once('.').ok_or(ErrorCode::InvalidRequest)?;
        let (id, sequence) = rest.split_once('.').ok_or(ErrorCode::InvalidRequest)?;
        if !prefix.starts_with(kind) {
            return Err(ErrorCode::InvalidRequest);
        }
        Ok((
            id.parse().map_err(|_| ErrorCode::InvalidRequest)?,
            sequence.parse().map_err(|_| ErrorCode::InvalidRequest)?,
        ))
    }
}

impl State {
    fn push(&mut self, scope: Scope, bytes: usize, change: Change) {
        self.sequence += 1;
        self.replay_bytes += bytes;
        self.replay.push_back(Event {
            sequence: self.sequence,
            scope,
            at: Instant::now(),
            bytes,
            change,
        });
        while self.replay.len() > REPLAY_COUNT || self.replay_bytes > REPLAY_BYTES {
            self.remove_event();
        }
    }

    fn expire(&mut self) {
        while self
            .replay
            .front()
            .is_some_and(|event| event.at.elapsed() >= TTL)
        {
            self.remove_event();
        }
        while self
            .snapshots
            .front()
            .is_some_and(|snapshot| snapshot.created.elapsed() >= TTL)
        {
            self.remove_snapshot();
        }
    }

    fn remove_event(&mut self) {
        if let Some(event) = self.replay.pop_front() {
            self.replay_bytes -= event.bytes;
            self.evicted.insert(event.scope, event.sequence);
        }
    }

    fn remove_snapshot(&mut self) {
        if let Some(snapshot) = self.snapshots.pop_front() {
            self.snapshot_bytes -= snapshot.bytes;
        }
    }
}
