-- Practice writes (answers, finished rounds, goal, prefs) raise their own
-- counter, so another device's practice no longer makes every client read
-- the library index again; accounts.revision stays the library's alone.
ALTER TABLE accounts ADD COLUMN progress INTEGER NOT NULL DEFAULT 0;

-- The starred list reads only starred rows instead of every word.
CREATE INDEX words_starred ON words(uid) WHERE starred=1;

-- Finished practice rounds, newest kept. summary is the list entry as JSON;
-- body holds the cards and what was answered, read one round at a time.
CREATE TABLE rounds (
  uid TEXT NOT NULL,
  id TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY(uid,id)
);
CREATE INDEX rounds_recent ON rounds(uid,ended_at,id);
