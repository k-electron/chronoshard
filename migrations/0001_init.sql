-- CHRONOSHARD initial D1 schema

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  callsign TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('standard', 'daily')),
  daily_date TEXT,
  seed TEXT NOT NULL,
  aspect TEXT NOT NULL,
  ascension INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL,
  act_reached INTEGER NOT NULL,
  floor_reached INTEGER NOT NULL,
  won INTEGER NOT NULL DEFAULT 0,
  deck_json TEXT NOT NULL,
  relics_json TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_runs_mode_score
  ON runs (mode, score DESC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_runs_daily_score
  ON runs (daily_date, score DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS cloud_saves (
  profile_id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
