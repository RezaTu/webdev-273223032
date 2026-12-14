export function findGroup(database, groupId) {
  return database.prepare(`
    SELECT id, capacity, owner_id
    FROM groups
    WHERE id = ?
  `).get(groupId) ?? null;
}

export function findGroupDetails(database, groupId) {
  return database.prepare(`
    SELECT id, title, course_code, description, capacity
    FROM groups
    WHERE id = ?
  `).get(groupId) ?? null;
}

export function findMembership(database, userId, groupId) {
  return database.prepare(`
    SELECT id, muted
    FROM memberships
    WHERE user_id = ? AND group_id = ?
  `).get(userId, groupId) ?? null;
}

export function countMemberships(database, groupId) {
  return database.prepare(`
    SELECT COUNT(*) AS count
    FROM memberships
    WHERE group_id = ?
  `).get(groupId).count;
}

export function insertMembership(database, userId, groupId) {
  return database.prepare(`
    INSERT INTO memberships (user_id, group_id, muted)
    VALUES (?, ?, 0)
  `).run(userId, groupId);
}

export function updateMutedPreference(database, membershipId, muted) {
  return database.prepare(`
    UPDATE memberships
    SET muted = ?
    WHERE id = ?
  `).run(muted, membershipId);
}

export function deleteMembership(database, membershipId) {
  return database.prepare(`
    DELETE FROM memberships
    WHERE id = ?
  `).run(membershipId);
}

export function findOpenGroups(database) {
  return database.prepare(`
    SELECT
      g.id,
      g.title,
      g.course_code,
      g.description,
      g.capacity,
      COUNT(m.id) AS member_count
    FROM groups g
    LEFT JOIN memberships m ON m.group_id = g.id
    GROUP BY g.id, g.title, g.course_code, g.description, g.capacity
    HAVING COUNT(m.id) < g.capacity
    ORDER BY g.course_code, g.title
  `).all().map((group) => ({
    id: group.id,
    title: group.title,
    course_code: group.course_code,
    description: group.description,
    member_count: group.member_count,
    remaining_spots: group.capacity - group.member_count,
  }));
}

export function findUpcomingSessions(database, userId) {
  return database.prepare(`
    SELECT
      s.id,
      s.title,
      s.starts_at,
      s.place,
      g.title AS group_name
    FROM memberships m
    JOIN groups g ON g.id = m.group_id
    JOIN sessions s ON s.group_id = g.id
    WHERE m.user_id = ?
      AND julianday(s.starts_at) > julianday('now')
    ORDER BY julianday(s.starts_at), s.id
  `).all(userId);
}

export function updateGroupTitle(database, groupId, title) {
  return database.prepare(`
    UPDATE groups
    SET title = ?
    WHERE id = ?
  `).run(title, groupId);
}

export function insertSession(database, groupId, title, startsAt, place) {
  return database.prepare(`
    INSERT INTO sessions (group_id, title, starts_at, place)
    VALUES (?, ?, ?, ?)
  `).run(groupId, title, startsAt, place);
}
