-- Lets each person choose which topics their usual session covers. Empty means Recall picks. Only adds a column; existing rows keep their data.
ALTER TABLE settings ADD COLUMN topics TEXT NOT NULL DEFAULT '[]';
