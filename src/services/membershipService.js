import {
  countMemberships,
  deleteMembership,
  findGroup,
  findGroupsForUser,
  findMembers,
  findMembership,
  insertGroup,
  insertMembership,
  updateGroupTitle,
  updateMutedPreference,
} from '../data/groupData.js';
import {
  ConflictError, ForbiddenError, GroupFullError, NotFoundError, ValidationError,
} from './errors.js';

export const GROUP_FULL_MESSAGE = 'This group is full';

async function requireGroup(db, groupId, options) {
  const group = await findGroup(db, groupId, options);
  if (!group) throw new NotFoundError('Group not found.');
  return group;
}

// Join an open group. The group row is locked for the length of the transaction, so two
// students taking the last place at the same moment cannot both pass the capacity check.
export async function joinMembership(db, userId, groupId) {
  return db.transaction(async (tx) => {
    const group = await requireGroup(tx, groupId, { forUpdate: true });
    if (await findMembership(tx, userId, groupId)) {
      throw new ConflictError('Already a member.');
    }
    if (await countMemberships(tx, groupId) >= group.capacity) {
      throw new GroupFullError(GROUP_FULL_MESSAGE);
    }
    await insertMembership(tx, userId, groupId);
    return { joined: true, groupId };
  });
}

export async function getMembershipStatus(db, userId, groupId) {
  const group = await requireGroup(db, groupId);
  const membership = await findMembership(db, userId, groupId);
  if (!membership) throw new NotFoundError('Membership not found.');
  return { status: 'active', muted: membership.muted, isOwner: group.owner_id === userId };
}

export async function updateMembershipPreference(db, userId, groupId, muted) {
  if (muted !== 0 && muted !== 1) throw new ValidationError('muted must be 0 or 1.');
  await requireGroup(db, groupId);
  const membership = await findMembership(db, userId, groupId);
  if (!membership) throw new ForbiddenError('Active membership required.');
  await updateMutedPreference(db, membership.id, muted);
  return { muted };
}

export async function leaveMembership(db, userId, groupId) {
  const group = await requireGroup(db, groupId);
  if (group.owner_id === userId) throw new ConflictError('The owner cannot leave the group.');
  const membership = await findMembership(db, userId, groupId);
  if (!membership) throw new NotFoundError('Membership not found.');
  await deleteMembership(db, membership.id);
  return { left: true };
}

export async function removeGroupMember(db, ownerUserId, groupId, targetUserId) {
  const group = await requireGroup(db, groupId);
  if (group.owner_id !== ownerUserId) {
    throw new ForbiddenError('Only the group owner can remove members.');
  }
  if (targetUserId === ownerUserId) throw new ConflictError('The owner cannot be removed.');
  const membership = await findMembership(db, targetUserId, groupId);
  if (!membership) throw new NotFoundError('Membership not found.');
  await deleteMembership(db, membership.id);
  return { removed: true };
}

// Anyone can join an open group, so membership alone must not hand out addresses (R1).
// Only the owner, who manages the group, sees every member's e-mail; another member sees
// their own address and only the role of everyone else.
function visibleMembers(members, userId, isOwner) {
  if (isOwner) return members;
  return members.map((m) => ({ ...m, email: m.id === userId ? m.email : null }));
}

// Group details for a signed-in student. The member list is shown to members only.
export async function getGroupDetails(db, userId, groupId) {
  const group = await requireGroup(db, groupId);
  const isMember = Boolean(await findMembership(db, userId, groupId));
  const isOwner = group.owner_id === userId;
  return {
    id: group.id,
    title: group.title,
    course_code: group.course_code,
    description: group.description,
    capacity: group.capacity,
    isOwner,
    isMember,
    members: isMember ? visibleMembers(await findMembers(db, groupId), userId, isOwner) : [],
  };
}

function summarize(group) {
  return {
    id: group.id,
    title: group.title,
    course_code: group.course_code,
    description: group.description,
    member_count: group.member_count,
    remaining_spots: Math.max(group.capacity - group.member_count, 0),
  };
}

// The groups screen: the groups I am in, and the open groups I could join.
export async function listGroupsForStudent(db, userId) {
  const groups = await findGroupsForUser(db, userId);
  return {
    mine: groups.filter((g) => g.is_member)
      .map((g) => ({ ...summarize(g), is_owner: g.owner_id === userId })),
    open: groups.filter((g) => !g.is_member && g.member_count < g.capacity).map(summarize),
  };
}

export async function listOpenGroups(db, userId) {
  return (await listGroupsForStudent(db, userId)).open;
}

function requiredText(value, field, maxLength) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new ValidationError(`${field} is required.`);
  if (text.length > maxLength) {
    throw new ValidationError(`${field} must be at most ${maxLength} characters.`);
  }
  return text;
}

// Whoever creates a group owns it and is its first member.
export async function createGroup(db, ownerUserId, input) {
  const title = requiredText(input?.title, 'title', 120);
  const courseCode = requiredText(input?.courseCode, 'courseCode', 20).toUpperCase();
  const description = typeof input?.description === 'string'
    ? input.description.trim().slice(0, 500)
    : '';
  const capacity = Number(input?.capacity);
  if (!Number.isInteger(capacity) || capacity < 2 || capacity > 50) {
    throw new ValidationError('capacity must be a whole number from 2 to 50.');
  }
  return db.transaction(async (tx) => {
    const group = await insertGroup(tx, {
      ownerId: ownerUserId, title, courseCode, description, capacity,
    });
    await insertMembership(tx, ownerUserId, group.id);
    return { id: group.id, title, course_code: courseCode, description, capacity };
  });
}

export async function editGroup(db, ownerUserId, groupId, title) {
  const group = await requireGroup(db, groupId);
  if (group.owner_id !== ownerUserId) {
    throw new ForbiddenError('Only the group owner can edit the group.');
  }
  const cleanTitle = requiredText(title, 'title', 120);
  await updateGroupTitle(db, groupId, cleanTitle);
  return { title: cleanTitle };
}
