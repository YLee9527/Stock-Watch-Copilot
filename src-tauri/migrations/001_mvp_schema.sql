CREATE TABLE IF NOT EXISTS watch_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watchlist_items (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  group_id TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (group_id) REFERENCES watch_groups(id)
);

CREATE TABLE IF NOT EXISTS holdings (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity REAL NOT NULL,
  cost_price REAL NOT NULL,
  risk_line REAL,
  target_price REAL,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trade_plans (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  title TEXT NOT NULL,
  thesis TEXT NOT NULL,
  observe_zone TEXT,
  risk_zone TEXT,
  pressure_zone TEXT,
  stop_condition TEXT,
  target_condition TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_conditions (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  condition_type TEXT NOT NULL,
  operator TEXT NOT NULL,
  threshold REAL NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES trade_plans(id)
);

CREATE TABLE IF NOT EXISTS quote_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  open REAL NOT NULL,
  prev_close REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  bid REAL,
  ask REAL,
  volume_shares REAL NOT NULL,
  amount REAL NOT NULL,
  change_value REAL NOT NULL,
  change_percent REAL NOT NULL,
  trade_date TEXT NOT NULL,
  trade_time TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quote_snapshots_symbol_received_at
  ON quote_snapshots(symbol, received_at);

CREATE TABLE IF NOT EXISTS watch_events (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  quote_snapshot_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_watch_events_symbol_occurred_at
  ON watch_events(symbol, occurred_at);

CREATE TABLE IF NOT EXISTS ai_interpretations (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  severity TEXT NOT NULL,
  reasons_json TEXT NOT NULL,
  risks_json TEXT NOT NULL,
  watch_points_json TEXT NOT NULL,
  disclaimer TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS klines (
  symbol TEXT NOT NULL,
  scale_minutes INTEGER NOT NULL,
  time TEXT NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume REAL NOT NULL,
  provider_id TEXT NOT NULL,
  PRIMARY KEY (symbol, scale_minutes, time)
);

CREATE TABLE IF NOT EXISTS provider_settings (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS zone_analysis (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  current_price REAL NOT NULL,
  observe_zone TEXT NOT NULL,
  pressure_zone TEXT NOT NULL,
  risk_zone TEXT NOT NULL,
  no_advantage_zone TEXT NOT NULL,
  reasons_json TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  disclaimer TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_reviews (
  id TEXT PRIMARY KEY,
  trade_date TEXT NOT NULL,
  summary TEXT NOT NULL,
  strongest_symbol TEXT,
  largest_risk_symbol TEXT,
  watch_points_json TEXT NOT NULL,
  markdown TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_feedback (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  feedback_type TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
