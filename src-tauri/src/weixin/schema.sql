-- Device-bound channel state is intentionally excluded from portable backups.
CREATE TABLE IF NOT EXISTS weixin_config(
 id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 0,
 results INTEGER NOT NULL DEFAULT 0,commands INTEGER NOT NULL DEFAULT 0,
 results_since INTEGER NOT NULL DEFAULT 0,cursor TEXT NOT NULL DEFAULT '',error TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO weixin_config(id) VALUES(1);
CREATE TABLE IF NOT EXISTS weixin_inbox(id TEXT PRIMARY KEY,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS weixin_drafts(id TEXT PRIMARY KEY,body TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS weixin_runs(run TEXT PRIMARY KEY,task TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weixin_outbox(
 id TEXT PRIMARY KEY,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created INTEGER NOT NULL,error TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS weixin_outbox_status ON weixin_outbox(status,created);
