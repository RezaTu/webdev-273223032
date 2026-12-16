-- Exercise 5, R2: sign-out must end the session on the server, not only clear the cookie.
-- A signed session token stays valid until it expires, so sign-out records a hash of it
-- here and every request checks this table. Rows are useless after expires_at and are
-- removed then. Only the SHA-256 hash is stored, never the token itself.
CREATE TABLE revoked_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX revoked_sessions_expires_at_idx ON revoked_sessions (expires_at);
