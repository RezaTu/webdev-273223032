import {
  countMemberships,
  findGroup,
  findMembership,
  insertMembership,
  updateMutedPreference,
  deleteMembership,
  findGroupDetails,
  findOpenGroups,
  findUpcomingSessions,
  updateGroupTitle,
  insertSession,
} from '../data/membershipData.js';

export class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 409;
  }
}

export class ForbiddenError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 403;
  }
}

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 404;
  }
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

export function joinMembership(database, userId, groupId) {
  const group = findGroup(database, groupId);
  if (!group) throw new NotFoundError('Group not found.');

  if (findMembership(database, userId, groupId)) {
    throw new ConflictError('Already a member.');
  }

  if (countMemberships(database, groupId) >= group.capacity) {
    throw new ConflictError('This group is full.');
  }

  return insertMembership(database, userId, groupId);
}

export function updateMembershipPreference(database, userId, groupId, muted) {
  if (muted !== 0 && muted !== 1) {
    throw new ValidationError('muted must be 0 or 1.');
  }

  if (!findGroup(database, groupId)) {
    throw new NotFoundError('Group not found.');
  }

  const membership = findMembership(database, userId, groupId);
  if (!membership) {
    throw new ForbiddenError('Active membership required.');
  }

  updateMutedPreference(database, membership.id, muted);
  return { muted };
}

export function removeGroupMember(database, ownerUserId, groupId, targetUserId) {
  const group = findGroup(database, groupId);
  if (!group) throw new NotFoundError('Group not found.');

  if (group.owner_id !== ownerUserId) {
    throw new ForbiddenError('Only the group owner can remove members.');
  }

  if (targetUserId === ownerUserId) {
    throw new ConflictError('The owner cannot be removed.');
  }

  const membership = findMembership(database, targetUserId, groupId);
  if (!membership) throw new NotFoundError('Membership not found.');

  deleteMembership(database, membership.id);
  return { removed: true };
}

export function getMembershipStatus(database, userId, groupId) {
  const group = findGroup(database, groupId);
  if (!group) {
    throw new NotFoundError('Group not found.');
  }

  const membership = findMembership(database, userId, groupId);
  if (!membership) {
    throw new NotFoundError('Membership not found.');
  }

  return {
    status: 'active',
    muted: membership.muted,
    isOwner: group.owner_id === userId,
  };
}

export function leaveMembership(database, userId, groupId) {
  const group = findGroup(database, groupId);
  if (!group) throw new NotFoundError('Group not found.');

  if (group.owner_id === userId) {
    throw new ConflictError('The owner cannot leave the group.');
  }

  const membership = findMembership(database, userId, groupId);
  if (!membership) throw new NotFoundError('Membership not found.');

  deleteMembership(database, membership.id);
  return { left: true };
}

export function getGroupDetails(database, groupId) {
  const group = findGroupDetails(database, groupId);
  if (!group) throw new NotFoundError('Group not found.');
  return group;
}

export function listOpenGroups(database) {
  return findOpenGroups(database);
}

export function getMyUpcomingSessions(database, userId) {
  return findUpcomingSessions(database, userId);
}

export function editGroup(database, ownerUserId, groupId, title) {
  const group = findGroup(database, groupId);
  if (!group) throw new NotFoundError('Group not found.');
  if (group.owner_id !== ownerUserId) {
    throw new ForbiddenError('Only the group owner can edit the group.');
  }
  if (typeof title !== 'string' || title.trim().length === 0) {
    throw new ValidationError('title is required.');
  }
  updateGroupTitle(database, groupId, title.trim());
  return { title: title.trim() };
}

export function scheduleSession(database, ownerUserId, groupId, input) {
  const group = findGroup(database, groupId);
  if (!group) throw new NotFoundError('Group not found.');
  if (group.owner_id !== ownerUserId) {
    throw new ForbiddenError('Only the group owner can schedule sessions.');
  }
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const startsAt = typeof input?.startsAt === 'string' ? input.startsAt.trim() : '';
  const place = typeof input?.place === 'string' ? input.place.trim() : '';
  if (!title || !startsAt || !place) {
    throw new ValidationError('title, startsAt, and place are required.');
  }
  const parsed = new Date(startsAt);
  if (!Number.isFinite(parsed.getTime())) {
    throw new ValidationError('startsAt must be a valid date.');
  }
  const result = insertSession(database, groupId, title, startsAt, place);
  return { id: Number(result.lastInsertRowid), title, startsAt, place };
}
