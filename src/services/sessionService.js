import { findGroup, findMembership } from '../data/groupData.js';
import {
  deleteSession,
  findSession,
  findSessionsForGroup,
  findUpcomingSessionsForMember,
  insertSession,
  updateSessionTime,
} from '../data/sessionData.js';
import {
  ForbiddenError, NotFoundError, SessionClashError, ValidationError,
} from './errors.js';

const MINUTE = 60 * 1000;

export async function getMyUpcomingSessions(db, userId) {
  return findUpcomingSessionsForMember(db, userId);
}

export async function listGroupSessions(db, userId, groupId) {
  if (!await findGroup(db, groupId)) throw new NotFoundError('Group not found.');
  if (!await findMembership(db, userId, groupId)) {
    throw new ForbiddenError('Only members can see the sessions of this group.');
  }
  return findSessionsForGroup(db, groupId, { upcomingOnly: true });
}

// The business rule of slice 3: two sessions of the same group may not overlap in time.
// [start, start + duration) is the span a session occupies; spans that touch do not clash.
export function findClash(sessions, startsAt, durationMinutes, ignoreSessionId = null) {
  const start = startsAt.getTime();
  const end = start + durationMinutes * MINUTE;
  return sessions.find((session) => {
    if (session.id === ignoreSessionId) return false;
    const otherStart = new Date(session.starts_at).getTime();
    const otherEnd = otherStart + session.duration_minutes * MINUTE;
    return start < otherEnd && otherStart < end;
  }) ?? null;
}

function clashMessage(session) {
  return `This time clashes with "${session.title}" at ${session.starts_at}.`;
}

function parseTiming(input, now) {
  const startsAtText = typeof input?.startsAt === 'string' ? input.startsAt.trim() : '';
  const startsAt = new Date(startsAtText);
  if (!startsAtText || !Number.isFinite(startsAt.getTime())) {
    throw new ValidationError('startsAt must be a valid date and time.');
  }
  if (startsAt.getTime() <= now.getTime()) {
    throw new ValidationError('A session must start in the future.');
  }
  const durationMinutes = input?.durationMinutes === undefined ? 60 : Number(input.durationMinutes);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 480) {
    throw new ValidationError('durationMinutes must be a whole number from 15 to 480.');
  }
  return { startsAt, durationMinutes };
}

function requiredText(value, field) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new ValidationError(`${field} is required.`);
  if (text.length > 200) throw new ValidationError(`${field} must be at most 200 characters.`);
  return text;
}

// Only the group owner schedules. The group row is locked so two owners' tabs cannot
// both pass the clash check and insert overlapping sessions.
export async function scheduleSession(db, userId, groupId, input, { now = new Date() } = {}) {
  const title = requiredText(input?.title, 'title');
  const place = requiredText(input?.place, 'place');
  const { startsAt, durationMinutes } = parseTiming(input, now);
  return db.transaction(async (tx) => {
    const group = await findGroup(tx, groupId, { forUpdate: true });
    if (!group) throw new NotFoundError('Group not found.');
    if (group.owner_id !== userId) {
      throw new ForbiddenError('Only the group owner can schedule sessions.');
    }
    const clash = findClash(await findSessionsForGroup(tx, groupId), startsAt, durationMinutes);
    if (clash) throw new SessionClashError(clashMessage(clash));
    return insertSession(tx, {
      groupId, title, startsAt: startsAt.toISOString(), durationMinutes, place, createdBy: userId,
    });
  });
}

async function requireOwnSession(db, userId, sessionId, action) {
  const session = await findSession(db, sessionId);
  if (!session) throw new NotFoundError('Session not found.');
  if (session.created_by !== userId) {
    throw new ForbiddenError(`Only the creator of this session can ${action} it.`);
  }
  return session;
}

export async function rescheduleSession(db, userId, sessionId, input, { now = new Date() } = {}) {
  const { startsAt, durationMinutes } = parseTiming(input, now);
  return db.transaction(async (tx) => {
    const session = await requireOwnSession(tx, userId, sessionId, 'reschedule');
    await findGroup(tx, session.group_id, { forUpdate: true });
    const others = await findSessionsForGroup(tx, session.group_id);
    const clash = findClash(others, startsAt, durationMinutes, session.id);
    if (clash) throw new SessionClashError(clashMessage(clash));
    return updateSessionTime(tx, session.id, startsAt.toISOString(), durationMinutes);
  });
}

export async function cancelSession(db, userId, sessionId) {
  const session = await requireOwnSession(db, userId, sessionId, 'cancel');
  await deleteSession(db, session.id);
  return { cancelled: true };
}
