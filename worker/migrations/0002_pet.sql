-- Virtual pets + card album replace the forest feature.
CREATE TABLE IF NOT EXISTS pets (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  updated_at INTEGER NOT NULL,
  -- distinct cards owned, for the ranking
  cards INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);

DROP TABLE IF EXISTS forest;
