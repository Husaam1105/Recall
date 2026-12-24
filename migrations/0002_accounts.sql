-- Gives every person their own data. Child tables are rebuilt before their parents are dropped, so nothing cascades away.
CREATE TABLE user (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE,
  password TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE user_settings (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  onboarded INTEGER NOT NULL DEFAULT 0,
  current_topic TEXT NOT NULL DEFAULT 'Arrays & Hashing',
  site TEXT NOT NULL DEFAULT 'neetcode' CHECK (site IN ('neetcode','leetcode')),
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  reminder_minutes INTEGER NOT NULL DEFAULT 660 CHECK (reminder_minutes BETWEEN 0 AND 1439),
  reminders_paused INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE user_problem (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  problem_id TEXT NOT NULL,
  knowledge TEXT NOT NULL CHECK (knowledge IN ('never','attempted','confident')),
  queued_at INTEGER,
  PRIMARY KEY (user_id, problem_id)
);
CREATE TABLE user_session (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  seq INTEGER,
  mode TEXT NOT NULL CHECK (mode IN ('normal','low')),
  status TEXT NOT NULL CHECK (status IN ('active','completed','closed')),
  created_at INTEGER NOT NULL,
  last_activity_at INTEGER,
  ended_at INTEGER,
  reminded_at INTEGER,
  nudged_at INTEGER,
  snoozed_until INTEGER,
  UNIQUE (user_id, seq)
);
CREATE TABLE item (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES user_session(id) ON DELETE CASCADE,
  problem_id TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('A','B','C')),
  position INTEGER NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending','rated','skipped','not_seen','released','returned')),
  prev_knowledge TEXT,
  UNIQUE (session_id, problem_id)
);
CREATE TABLE rating (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL UNIQUE REFERENCES item(id) ON DELETE CASCADE,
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
CREATE TABLE user_push (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Everything recorded so far belongs to the owner, who claims it by signing up with the original access key.
INSERT INTO user (id, created_at) VALUES ('owner', 0);
INSERT INTO user_settings (user_id, onboarded, current_topic, site, theme, reminder_minutes, reminders_paused)
  SELECT 'owner', onboarded, CASE WHEN onboarded = 1 THEN current_topic ELSE 'Arrays & Hashing' END, site, theme, reminder_minutes, reminders_paused FROM settings;
INSERT INTO user_problem SELECT 'owner', problem_id, knowledge, queued_at FROM problem_state;
INSERT INTO user_session SELECT id, 'owner', seq, mode, status, created_at, last_activity_at, ended_at, reminded_at, nudged_at, snoozed_until FROM practice_session ORDER BY rowid;
INSERT INTO item SELECT id, session_id, problem_id, slot, position, outcome, prev_knowledge FROM session_item;
INSERT INTO rating SELECT id, item_id, problem_id, rating, original_rating, mode, note, seconds, revealed, created_at, edited_at FROM attempt;
INSERT INTO user_push SELECT endpoint, 'owner', p256dh, auth, created_at FROM push_subscription;

DROP TABLE attempt;
DROP TABLE session_item;
DROP TABLE practice_session;
DROP TABLE problem_state;
DROP TABLE push_subscription;
DROP TABLE settings;

ALTER TABLE user_problem RENAME TO problem_state;
ALTER TABLE user_session RENAME TO practice_session;
ALTER TABLE item RENAME TO session_item;
ALTER TABLE rating RENAME TO attempt;
ALTER TABLE user_push RENAME TO push_subscription;
ALTER TABLE user_settings RENAME TO settings;

-- The database itself guarantees each person has at most one active session.
CREATE UNIQUE INDEX one_active_session ON practice_session (user_id) WHERE status = 'active';
CREATE INDEX push_by_user ON push_subscription (user_id);
