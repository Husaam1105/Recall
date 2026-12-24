-- Lets each person choose how many problems a session has and how hard they are. Only adds columns; existing rows keep their data.
ALTER TABLE settings ADD COLUMN session_size INTEGER NOT NULL DEFAULT 3;
ALTER TABLE settings ADD COLUMN difficulties TEXT NOT NULL DEFAULT '[]';
-- What was asked for, and the sets of questions shown so far, so a swap can be taken back.
ALTER TABLE practice_session ADD COLUMN plan TEXT NOT NULL DEFAULT '{"size":0,"difficulties":[],"sets":[],"at":0}';
