-- Lets each person choose a problem list, and pause a problem they do not want to be asked.
ALTER TABLE settings ADD COLUMN list TEXT NOT NULL DEFAULT 'neetcode150';
ALTER TABLE problem_state ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
