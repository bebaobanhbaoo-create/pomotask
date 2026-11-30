-- Long-lived keys that let an AI assistant reach this account over MCP.
-- Only the hash is stored, so a leaked database cannot be used to connect.
CREATE TABLE IF NOT EXISTS connector_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS connector_tokens_user ON connector_tokens(user_id);
