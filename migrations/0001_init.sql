CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  onboarded INTEGER NOT NULL DEFAULT 0,
  current_topic TEXT NOT NULL DEFAULT 'Dynamic Programming',
  site TEXT NOT NULL DEFAULT 'neetcode' CHECK (site IN ('neetcode','leetcode')),
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')),
  reminder_minutes INTEGER NOT NULL DEFAULT 660 CHECK (reminder_minutes BETWEEN 0 AND 1439),
  reminders_paused INTEGER NOT NULL DEFAULT 0
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE problem_state (
  problem_id TEXT PRIMARY KEY,
  knowledge TEXT NOT NULL CHECK (knowledge IN ('never','attempted','confident')),
  queued_at INTEGER
);

CREATE TABLE practice_session (
  id TEXT PRIMARY KEY,
  seq INTEGER UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('normal','low')),
  status TEXT NOT NULL CHECK (status IN ('active','completed','closed')),
  created_at INTEGER NOT NULL,
  last_activity_at INTEGER,
  ended_at INTEGER,
  reminded_at INTEGER,
  nudged_at INTEGER,
  snoozed_until INTEGER
);
-- The database itself guarantees there is never more than one active session.
CREATE UNIQUE INDEX one_active_session ON practice_session (status) WHERE status = 'active';

CREATE TABLE session_item (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES practice_session(id) ON DELETE CASCADE,
  problem_id TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('A','B','C')),
  position INTEGER NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending','rated','skipped','not_seen','released','returned')),
  prev_knowledge TEXT,
  UNIQUE (session_id, problem_id)
);

CREATE TABLE attempt (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL UNIQUE REFERENCES session_item(id) ON DELETE CASCADE,
  problem_id TEXT NOT NULL,
  rating TEXT NOT NULL CHECK (rating IN ('green','yellow','red')),
  original_rating TEXT NOT NULL CHECK (original_rating IN ('green','yellow','red')),
  mode TEXT NOT NULL CHECK (mode IN ('normal','low')),
  note TEXT NOT NULL DEFAULT '',
  seconds INTEGER,
  revealed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  edited_at INTEGER
);

CREATE TABLE push_subscription (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
