// Only this file writes SQL about revoked (signed-out) session tokens.

export async function insertRevokedSession(db, tokenHash, expiresAtSeconds) {
  await db.query('DELETE FROM revoked_sessions WHERE expires_at <= now()');
  await db.query(
    `INSERT INTO revoked_sessions (token_hash, expires_at)
     VALUES ($1, to_timestamp($2))
     ON CONFLICT (token_hash) DO NOTHING`,
    [tokenHash, expiresAtSeconds],
  );
}

export async function isSessionRevoked(db, tokenHash) {
  const [row] = await db.query('SELECT 1 AS revoked FROM revoked_sessions WHERE token_hash = $1', [tokenHash]);
  return Boolean(row);
}
