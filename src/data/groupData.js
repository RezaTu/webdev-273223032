// Only this file writes SQL about groups and memberships.

export async function findGroup(db, groupId, { forUpdate = false } = {}) {
  const [row] = await db.query(
    `SELECT id, title, course_code, description, capacity, owner_id
     FROM groups WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [groupId],
  );
  return row ?? null;
}

export async function insertGroup(db, { ownerId, title, courseCode, description, capacity }) {
  const [row] = await db.query(
    `INSERT INTO groups (title, course_code, description, capacity, owner_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, title, course_code, description, capacity, owner_id`,
    [title, courseCode, description, capacity, ownerId],
  );
  return row;
}

export async function updateGroupTitle(db, groupId, title) {
  await db.query('UPDATE groups SET title = $1 WHERE id = $2', [title, groupId]);
}

export async function findMembership(db, userId, groupId) {
  const [row] = await db.query(
    'SELECT id, muted FROM memberships WHERE user_id = $1 AND group_id = $2',
    [userId, groupId],
  );
  return row ?? null;
}

export async function countMemberships(db, groupId) {
  const [row] = await db.query(
    'SELECT COUNT(*)::int AS count FROM memberships WHERE group_id = $1',
    [groupId],
  );
  return row.count;
}

export async function insertMembership(db, userId, groupId) {
  const [row] = await db.query(
    'INSERT INTO memberships (user_id, group_id, muted) VALUES ($1, $2, 0) RETURNING id, muted',
    [userId, groupId],
  );
  return row;
}

export async function updateMutedPreference(db, membershipId, muted) {
  await db.query('UPDATE memberships SET muted = $1 WHERE id = $2', [muted, membershipId]);
}

export async function deleteMembership(db, membershipId) {
  await db.query('DELETE FROM memberships WHERE id = $1', [membershipId]);
}

export async function findMembers(db, groupId) {
  return db.query(
    `SELECT u.id, u.email, (g.owner_id = u.id) AS is_owner
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN groups g ON g.id = m.group_id
     WHERE m.group_id = $1
     ORDER BY is_owner DESC, u.email`,
    [groupId],
  );
}

// Every group with its member count, and whether the given user is in it.
export async function findGroupsForUser(db, userId) {
  return db.query(
    `SELECT g.id, g.title, g.course_code, g.description, g.capacity, g.owner_id,
            COUNT(m.id)::int AS member_count,
            COALESCE(BOOL_OR(m.user_id = $1), false) AS is_member
     FROM groups g
     LEFT JOIN memberships m ON m.group_id = g.id
     GROUP BY g.id
     ORDER BY g.course_code, g.title`,
    [userId],
  );
}
