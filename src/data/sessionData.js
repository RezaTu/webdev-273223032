// Only this file writes SQL about study sessions. Timestamps leave this layer as ISO strings.

const columns = 's.id, s.group_id, s.title, s.starts_at, s.duration_minutes, s.place, s.created_by';

function toSession(row) {
  return row && { ...row, starts_at: new Date(row.starts_at).toISOString() };
}

export async function findUpcomingSessionsForMember(db, userId) {
  const rows = await db.query(
    `SELECT ${columns}, g.title AS group_name
     FROM memberships m
     JOIN groups g ON g.id = m.group_id
     JOIN sessions s ON s.group_id = g.id
     WHERE m.user_id = $1 AND s.starts_at > now()
     ORDER BY s.starts_at, s.id`,
    [userId],
  );
  return rows.map(toSession);
}

export async function findSessionsForGroup(db, groupId, { upcomingOnly = false } = {}) {
  const rows = await db.query(
    `SELECT ${columns} FROM sessions s
     WHERE s.group_id = $1${upcomingOnly ? ' AND s.starts_at > now()' : ''}
     ORDER BY s.starts_at, s.id`,
    [groupId],
  );
  return rows.map(toSession);
}

export async function findSession(db, sessionId) {
  const [row] = await db.query(`SELECT ${columns} FROM sessions s WHERE s.id = $1`, [sessionId]);
  return toSession(row) ?? null;
}

export async function insertSession(db, { groupId, title, startsAt, durationMinutes, place, createdBy }) {
  const [row] = await db.query(
    `INSERT INTO sessions (group_id, title, starts_at, duration_minutes, place, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, group_id, title, starts_at, duration_minutes, place, created_by`,
    [groupId, title, startsAt, durationMinutes, place, createdBy],
  );
  return toSession(row);
}

export async function updateSessionTime(db, sessionId, startsAt, durationMinutes) {
  const [row] = await db.query(
    `UPDATE sessions SET starts_at = $1, duration_minutes = $2 WHERE id = $3
     RETURNING id, group_id, title, starts_at, duration_minutes, place, created_by`,
    [startsAt, durationMinutes, sessionId],
  );
  return toSession(row);
}

export async function deleteSession(db, sessionId) {
  await db.query('DELETE FROM sessions WHERE id = $1', [sessionId]);
}
