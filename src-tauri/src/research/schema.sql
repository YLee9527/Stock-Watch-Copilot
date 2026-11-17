CREATE TABLE IF NOT EXISTS research_tasks(
 id TEXT PRIMARY KEY, instrument TEXT NOT NULL, stock_name TEXT NOT NULL,
 card TEXT NOT NULL,scope TEXT NOT NULL, goal TEXT NOT NULL, created INTEGER NOT NULL, next_due INTEGER,
 cadence_hours INTEGER NOT NULL DEFAULT 0, language TEXT NOT NULL,
 schedule_json TEXT, schedule_enabled INTEGER NOT NULL DEFAULT 0, schedule_error TEXT NOT NULL DEFAULT '',
 selection_run_id TEXT,selection_context TEXT,target_json TEXT,delivery_json TEXT,task_mode TEXT NOT NULL DEFAULT 'research'
);
CREATE TABLE IF NOT EXISTS research_runs(
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES research_tasks(id),
 question TEXT NOT NULL, created INTEGER NOT NULL, status TEXT NOT NULL,
 report TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '',
 judgment TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL DEFAULT '',sources TEXT NOT NULL DEFAULT '[]',seen INTEGER NOT NULL DEFAULT 0,started INTEGER, snapshot TEXT NOT NULL DEFAULT '{}',model TEXT NOT NULL DEFAULT '', automatic INTEGER NOT NULL DEFAULT 0, notify_on_finish INTEGER NOT NULL DEFAULT 0, selection_review TEXT,delivery_json TEXT,task_mode TEXT NOT NULL DEFAULT 'research',delivery_decision INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS research_one_open_run ON research_runs(task_id)
 WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS research_run_history ON research_runs(task_id,created);

CREATE TABLE IF NOT EXISTS research_tool_events(
 run_id TEXT NOT NULL REFERENCES research_runs(id),call_id TEXT NOT NULL,
 tool TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(run_id,call_id)
);
