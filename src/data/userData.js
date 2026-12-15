// Only this file writes SQL about users.

export async function findByEmail(db, email) {
  const [row] = await db.query(
    'SELECT id, email, password_hash FROM users WHERE lower(email) = lower($1)',
    [email],
  );
  return row ?? null;
}

export async function findById(db, id) {
  const [row] = await db.query('SELECT id, email FROM users WHERE id = $1', [id]);
  return row ?? null;
}

export async function setPasswordHashIfMissing(db, email, passwordHash) {
  await db.query(
    'UPDATE users SET password_hash = $1 WHERE lower(email) = lower($2) AND password_hash IS NULL',
    [passwordHash, email],
  );
}

export async function findByGoogleId(db, googleId) {
  const [row] = await db.query('SELECT id, email FROM users WHERE google_id = $1', [googleId]);
  return row ?? null;
}

export async function linkGoogleAccount(db, userId, googleId) {
  await db.query(
    'UPDATE users SET google_id = $1, email_verified = true WHERE id = $2',
    [googleId, userId],
  );
}

export async function insertGoogleUser(db, email, googleId) {
  const [row] = await db.query(
    `INSERT INTO users (email, password_hash, google_id, email_verified)
     VALUES ($1, NULL, $2, true)
     RETURNING id, email`,
    [email, googleId],
  );
  return row;
}
