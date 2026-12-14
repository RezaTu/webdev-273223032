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
