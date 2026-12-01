-- Viduli schema v1 (section 6). All timestamps: Unix epoch ms (UTC). Energy in Wh.
-- Money is never stored: it is derived from energy x the tariff version in force.

CREATE TABLE purposes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  color       TEXT    NOT NULL,
  icon        TEXT    NOT NULL,
  is_default  INTEGER NOT NULL DEFAULT 0,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  archived    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE devices (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT    NOT NULL,
  icon               TEXT    NOT NULL,
  category           TEXT    NOT NULL,
  default_purpose_id INTEGER REFERENCES purposes(id),
  room               TEXT,
  rated_w            REAL    NOT NULL,
  standby_w          REAL    NOT NULL DEFAULT 0,
  duty_cycle         REAL    NOT NULL DEFAULT 1.0,
  source             TEXT    NOT NULL DEFAULT 'rated' CHECK (source IN ('rated','this_pc','smart_plug')),
  plug_config_json   TEXT,
  max_session_hours  REAL    NOT NULL DEFAULT 12,
  archived           INTEGER NOT NULL DEFAULT 0,
  created_at         INTEGER NOT NULL
);

CREATE TABLE sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id   INTEGER NOT NULL REFERENCES devices(id),
  purpose_id  INTEGER NOT NULL REFERENCES purposes(id),
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  avg_w       REAL,
  energy_wh   REAL,
  source      TEXT    NOT NULL CHECK (source IN ('timer','manual','schedule','pc_monitor','plug')),
  measured    INTEGER NOT NULL DEFAULT 0,
  note        TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_sessions_started_at ON sessions(started_at);
CREATE INDEX idx_sessions_device_id  ON sessions(device_id);

CREATE TABLE schedules (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id    INTEGER NOT NULL REFERENCES devices(id),
  purpose_id   INTEGER NOT NULL REFERENCES purposes(id),
  rrule        TEXT    NOT NULL,
  start_time   TEXT    NOT NULL,
  duration_min INTEGER NOT NULL,
  duty_cycle   REAL,
  active       INTEGER NOT NULL DEFAULT 1
);

-- Days a schedule was skipped or edited (local Asia/Colombo date).
CREATE TABLE schedule_exceptions (
  schedule_id  INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  local_date   TEXT    NOT NULL,
  replacement_session_id INTEGER REFERENCES sessions(id),
  PRIMARY KEY (schedule_id, local_date)
);

CREATE TABLE pc_minutes (
  minute_ts    INTEGER PRIMARY KEY,
  energy_wh    REAL    NOT NULL,
  avg_w        REAL    NOT NULL,
  source       TEXT    NOT NULL CHECK (source IN ('battery','estimated')),
  on_battery   INTEGER NOT NULL,
  process_name TEXT,
  purpose_id   INTEGER REFERENCES purposes(id)
);

CREATE TABLE app_rules (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  process_name TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  purpose_id   INTEGER NOT NULL REFERENCES purposes(id)
);

CREATE TABLE meter_readings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  read_at     INTEGER NOT NULL,
  reading_kwh REAL    NOT NULL,
  note        TEXT
);

CREATE TABLE tariff_versions (
  id             TEXT PRIMARY KEY,
  category       TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to   TEXT,
  json           TEXT NOT NULL,
  source_url     TEXT,
  fetched_at     INTEGER NOT NULL
);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

-- Default purposes (section 3.2). Icons are lucide names.
INSERT INTO purposes (name, color, icon, is_default, sort_order) VALUES
  ('Work',          '#22D3EE', 'briefcase',        1,  1),
  ('Study',         '#818CF8', 'book-open',        1,  2),
  ('Entertainment', '#F472B6', 'tv',               1,  3),
  ('Gaming',        '#A78BFA', 'gamepad-2',        1,  4),
  ('Browsing',      '#60A5FA', 'globe',            1,  5),
  ('Cooking',       '#FB923C', 'cooking-pot',      1,  6),
  ('Cooling',       '#2DD4BF', 'fan',              1,  7),
  ('Lighting',      '#FDE047', 'lightbulb',        1,  8),
  ('Laundry',       '#93C5FD', 'shirt',            1,  9),
  ('Water heating', '#F87171', 'shower-head',      1, 10),
  ('Charging',      '#34D399', 'battery-charging', 1, 11),
  ('Idle',          '#94A3B8', 'moon',             1, 12),
  ('Other',         '#CBD5E1', 'circle-dot',       1, 13);
