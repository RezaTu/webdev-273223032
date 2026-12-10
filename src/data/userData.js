export function findByEmail(database, email) {
  return database.prepare(`
    SELECT id, email, password_hash
    FROM users
    WHERE lower(email) = lower(?)
  `).get(email) ?? null;
}

export function findById(database, id) {
  return database.prepare(`
    SELECT id, email
    FROM users
    WHERE id = ?
  `).get(id) ?? null;
}

export function setPasswordHash(database, email, passwordHash) {
  return database.prepare(`
    UPDATE users
    SET password_hash = ?
    WHERE lower(email) = lower(?) AND password_hash IS NULL
  `).run(passwordHash, email);
}
