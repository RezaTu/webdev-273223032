import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  cancelSession,
  findClash,
  getMyUpcomingSessions,
  listGroupSessions,
  rescheduleSession,
  scheduleSession,
} from '../src/services/sessionService.js';
import {
  ForbiddenError, NotFoundError, SessionClashError, ValidationError,
} from '../src/services/errors.js';
import { STUDENT, STUDENT2, closeTemplate, count, inDays, withApp, withDb } from './helpers.js';

after(closeTemplate);

const session = (overrides = {}) => ({
  title: 'Mock exam', startsAt: inDays(10, 10), durationMinutes: 90, place: 'Room 101', ...overrides,
});

// ---- The rule itself ---------------------------------------------------------------

test('AC-17 the clash rule: overlapping spans clash, touching spans do not', () => {
  const existing = [{ id: 1, title: 'A', starts_at: '2030-01-01T10:00:00.000Z', duration_minutes: 60 }];
  const at = (iso) => new Date(iso);
  assert.equal(findClash(existing, at('2030-01-01T10:30:00Z'), 60)?.id, 1, 'starts inside');
  assert.equal(findClash(existing, at('2030-01-01T09:30:00Z'), 60)?.id, 1, 'ends inside');
  assert.equal(findClash(existing, at('2030-01-01T09:00:00Z'), 180)?.id, 1, 'covers it');
  assert.equal(findClash(existing, at('2030-01-01T11:00:00Z'), 60), null, 'starts when it ends');
  assert.equal(findClash(existing, at('2030-01-01T09:00:00Z'), 60), null, 'ends when it starts');
  assert.equal(findClash(existing, at('2030-01-01T10:00:00Z'), 60, 1), null, 'a session never clashes with itself');
});

// ---- Scheduling (AC-16, AC-17, AC-18) --------------------------------------------------

test('AC-16 the owner schedules a session: 201, a new row, and it appears on /api/sessions', async () => {
  await withApp(async ({ app, db }) => {
    const res = await app.request('/api/groups/1/sessions', { method: 'POST', as: STUDENT, body: session() });
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.title, 'Mock exam');
    assert.equal(created.created_by, STUDENT);
    assert.equal(await count(db, "sessions WHERE title = 'Mock exam'"), 1);
    const listed = await (await app.request('/api/sessions', { as: STUDENT2 })).json();
    assert.ok(listed.sessions.some((s) => s.id === created.id), 'members see it on their list');
    const groupList = await (await app.request('/api/groups/1/sessions', { as: STUDENT2 })).json();
    assert.ok(groupList.sessions.some((s) => s.id === created.id));
  });
});

test('AC-17 a session that clashes with another session of the group is refused with 409 and no row', async () => {
  await withDb(async (db) => {
    await scheduleSession(db, STUDENT, 1, session());
    const before = await count(db, 'sessions');
    await assert.rejects(
      scheduleSession(db, STUDENT, 1, session({ title: 'Overlap', startsAt: inDays(10, 11) })),
      (error) => error instanceof SessionClashError && error.statusCode === 409,
    );
    assert.equal(await count(db, 'sessions'), before);
    // Another group may meet at the same time, and the same group right after.
    await scheduleSession(db, STUDENT, 2, session({ startsAt: inDays(10, 11) }));
    const later = new Date(inDays(10, 10));
    later.setUTCMinutes(90);
    await scheduleSession(db, STUDENT, 1, session({ title: 'Right after', startsAt: later.toISOString() }));
  });
});

test('AC-17 the clash API answers 409 with a readable message', async () => {
  await withApp(async ({ app, db }) => {
    await app.request('/api/groups/1/sessions', { method: 'POST', as: STUDENT, body: session() });
    const res = await app.request('/api/groups/1/sessions', {
      method: 'POST', as: STUDENT, body: session({ title: 'Overlap', startsAt: inDays(10, 11) }),
    });
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /clashes with "Mock exam"/);
    assert.equal(await count(db, "sessions WHERE title = 'Overlap'"), 0);
  });
});

test('AC-18 a member who is not the owner gets 403, and a signed-out request 401, with no row', async () => {
  await withApp(async ({ app, db }) => {
    const before = await count(db, 'sessions');
    const member = await app.request('/api/groups/1/sessions', { method: 'POST', as: STUDENT2, body: session() });
    assert.equal(member.status, 403);
    const anonymous = await app.request('/api/groups/1/sessions', { method: 'POST', body: session() });
    assert.equal(anonymous.status, 401);
    assert.equal(await count(db, 'sessions'), before);
  });
});

test('AC-16 scheduling validates its input with 422 and an unknown group with 404', async () => {
  await withDb(async (db) => {
    const now = new Date();
    for (const input of [
      session({ title: '' }), session({ place: 7 }), session({ title: 'x'.repeat(201) }),
      session({ startsAt: 'tomorrow-ish' }), session({ startsAt: '' }), session({ startsAt: 5 }),
      session({ startsAt: '2001-01-01T10:00:00Z' }),
      session({ durationMinutes: 10 }), session({ durationMinutes: 500 }), session({ durationMinutes: 'long' }),
      null,
    ]) {
      await assert.rejects(scheduleSession(db, STUDENT, 1, input, { now }), ValidationError);
    }
    await assert.rejects(scheduleSession(db, STUDENT, 999, session()), NotFoundError);
    const defaulted = await scheduleSession(db, STUDENT, 1, session({ durationMinutes: undefined }));
    assert.equal(defaulted.duration_minutes, 60);
  });
});

// ---- Only its creator reschedules or cancels (AC-19, AC-20) ------------------------------

test('AC-19 cancelling: the creator gets 204, another user 403, signed out 401', async () => {
  await withApp(async ({ app, db }) => {
    const created = await (await app.request('/api/groups/1/sessions', {
      method: 'POST', as: STUDENT, body: session(),
    })).json();
    const other = await app.request(`/api/sessions/${created.id}`, { method: 'DELETE', as: STUDENT2 });
    assert.equal(other.status, 403);
    const anonymous = await app.request(`/api/sessions/${created.id}`, { method: 'DELETE' });
    assert.equal(anonymous.status, 401);
    assert.equal(await count(db, 'sessions WHERE id = $1', [created.id]), 1);
    const own = await app.request(`/api/sessions/${created.id}`, { method: 'DELETE', as: STUDENT });
    assert.equal(own.status, 204);
    assert.equal(await count(db, 'sessions WHERE id = $1', [created.id]), 0);
    const gone = await app.request(`/api/sessions/${created.id}`, { method: 'DELETE', as: STUDENT });
    assert.equal(gone.status, 404);
  });
});

test('AC-19 rescheduling: the creator moves the session, another user gets 403', async () => {
  await withApp(async ({ app, db }) => {
    const created = await (await app.request('/api/groups/1/sessions', {
      method: 'POST', as: STUDENT, body: session(),
    })).json();
    const other = await app.request(`/api/sessions/${created.id}`, {
      method: 'PATCH', as: STUDENT2, body: { startsAt: inDays(11, 10) },
    });
    assert.equal(other.status, 403);
    const own = await app.request(`/api/sessions/${created.id}`, {
      method: 'PATCH', as: STUDENT, body: { startsAt: inDays(11, 10), durationMinutes: 30 },
    });
    assert.equal(own.status, 200);
    const [row] = await db.query('SELECT starts_at, duration_minutes FROM sessions WHERE id = $1', [created.id]);
    assert.equal(new Date(row.starts_at).toISOString(), inDays(11, 10));
    assert.equal(row.duration_minutes, 30);
  });
});

test('AC-20 rescheduling into another session of the group is refused with 409', async () => {
  await withDb(async (db) => {
    const first = await scheduleSession(db, STUDENT, 1, session());
    const second = await scheduleSession(db, STUDENT, 1, session({ title: 'Later', startsAt: inDays(12, 10) }));
    await assert.rejects(rescheduleSession(db, STUDENT, second.id, { startsAt: inDays(10, 10) }), SessionClashError);
    // Moving a session by half an hour overlaps only itself, which is allowed.
    const moved = await rescheduleSession(db, STUDENT, first.id, { startsAt: inDays(10, 11), durationMinutes: 60 });
    assert.equal(moved.starts_at, inDays(10, 11));
    await assert.rejects(rescheduleSession(db, STUDENT, 999, { startsAt: inDays(10, 11) }), NotFoundError);
    await assert.rejects(rescheduleSession(db, STUDENT, first.id, { startsAt: 'x' }), ValidationError);
  });
});

test.skip('AC-19 cancelSession and listGroupSessions enforce who may act', async () => {
  await withDb(async (db) => {
    const created = await scheduleSession(db, STUDENT, 1, session());
    await assert.rejects(cancelSession(db, STUDENT2, created.id), ForbiddenError);
    await assert.rejects(cancelSession(db, STUDENT, 999), NotFoundError);
    assert.deepEqual(await cancelSession(db, STUDENT, created.id), { cancelled: true });
    await assert.rejects(listGroupSessions(db, STUDENT, 3), ForbiddenError);
    await assert.rejects(listGroupSessions(db, STUDENT, 999), NotFoundError);
    assert.equal((await getMyUpcomingSessions(db, STUDENT)).length, 3);
  });
});
