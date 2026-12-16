import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  createGroup,
  editGroup,
  getGroupDetails,
  getMembershipStatus,
  joinMembership,
  leaveMembership,
  listGroupsForStudent,
  listOpenGroups,
  removeGroupMember,
  updateMembershipPreference,
} from '../src/services/membershipService.js';
import {
  ConflictError, ForbiddenError, GroupFullError, NotFoundError, ValidationError,
} from '../src/services/errors.js';
import { STUDENT, STUDENT2, closeTemplate, count, withApp, withDb } from './helpers.js';

after(closeTemplate);

async function addUser(db, email) {
  const [row] = await db.query('INSERT INTO users (email) VALUES ($1) RETURNING id', [email]);
  return row.id;
}

// ---- Joining (AC-2, AC-3, AC-12, AC-13) -----------------------------------------------

test('AC-2 and AC-12 joining an open group adds one membership row with default preferences', async () => {
  await withDb(async (db) => {
    assert.deepEqual(await joinMembership(db, STUDENT, 3), { joined: true, groupId: 3 });
    const rows = await db.query('SELECT muted FROM memberships WHERE user_id = $1 AND group_id = 3', [STUDENT]);
    assert.deepEqual(rows, [{ muted: 0 }]);
    assert.deepEqual(await getMembershipStatus(db, STUDENT, 3), { status: 'active', muted: 0, isOwner: false });
  });
});

test('AC-2 joining a full group is refused with "This group is full" and adds no row', async () => {
  await withDb(async (db) => {
    const extra = await addUser(db, 'third@example.com');
    await joinMembership(db, STUDENT, 3); // group 3 has 2 places: now full
    const before = await count(db, 'memberships WHERE group_id = 3');
    await assert.rejects(joinMembership(db, extra, 3), (error) => {
      assert.ok(error instanceof GroupFullError);
      assert.equal(error.statusCode, 409);
      assert.equal(error.message, 'This group is full');
      return true;
    });
    assert.equal(await count(db, 'memberships WHERE group_id = 3'), before);
  });
});

test('AC-3 and AC-13 a duplicate join is refused with 409 and leaves one row', async () => {
  await withDb(async (db) => {
    await assert.rejects(joinMembership(db, STUDENT, 1), ConflictError);
    assert.equal(await count(db, 'memberships WHERE user_id = $1 AND group_id = 1', [STUDENT]), 1);
    await assert.rejects(joinMembership(db, STUDENT, 999), NotFoundError);
  });
});

test('AC-3 the join API answers 201, then 409 for the duplicate, then 409 "This group is full"', async () => {
  await withApp(async ({ app, db }) => {
    const first = await app.request('/api/groups/3/membership', { method: 'POST', as: STUDENT });
    assert.equal(first.status, 201);
    const again = await app.request('/api/groups/3/membership', { method: 'POST', as: STUDENT });
    assert.equal(again.status, 409);
    assert.deepEqual(await again.json(), { error: 'Already a member.' });
    const extra = await addUser(db, 'third@example.com');
    const full = await app.request('/api/groups/3/membership', { method: 'POST', as: extra });
    assert.equal(full.status, 409);
    assert.deepEqual(await full.json(), { error: 'This group is full' });
    assert.equal(await count(db, 'memberships WHERE group_id = 3'), 2);
  });
});

// ---- Preferences and status (AC-13, AC-14) ---------------------------------------------

test('AC-13 updating the preference changes the row without adding one', async () => {
  await withDb(async (db) => {
    assert.deepEqual(await updateMembershipPreference(db, STUDENT, 1, 1), { muted: 1 });
    assert.deepEqual(await db.query('SELECT muted FROM memberships WHERE user_id = 1 AND group_id = 1'), [{ muted: 1 }]);
    assert.equal(await count(db, 'memberships WHERE user_id = 1 AND group_id = 1'), 1);
    await assert.rejects(updateMembershipPreference(db, STUDENT, 1, 2), ValidationError);
    await assert.rejects(updateMembershipPreference(db, STUDENT, 999, 1), NotFoundError);
  });
});

test('AC-14 membership endpoints answer 401 when signed out and 403 for a non-member', async () => {
  await withApp(async ({ app, db }) => {
    for (const [method, path, body] of [
      ['GET', '/api/groups/1/membership'],
      ['PATCH', '/api/groups/1/membership/preferences', { muted: 1 }],
      ['DELETE', '/api/groups/1/members/2'],
    ]) {
      const res = await app.request(path, { method, body });
      assert.equal(res.status, 401, `${method} ${path}`);
    }
    const outsider = await addUser(db, 'outsider@example.com');
    const pref = await app.request('/api/groups/1/membership/preferences', {
      method: 'PATCH', as: outsider, body: { muted: 1 },
    });
    assert.equal(pref.status, 403);
    assert.equal(await count(db, 'memberships WHERE user_id = $1', [outsider]), 0);

    const status = await app.request('/api/groups/1/membership', { as: outsider });
    assert.equal(status.status, 404);
    const ok = await app.request('/api/groups/1/membership/preferences', {
      method: 'PATCH', as: STUDENT2, body: { muted: 1 },
    });
    assert.deepEqual(await ok.json(), { muted: 1 });
    const bad = await app.request('/api/groups/1/membership/preferences', {
      method: 'PATCH', as: STUDENT2, body: { muted: 'yes' },
    });
    assert.equal(bad.status, 422);
  });
});

test('AC-14 only the owner removes members, and the owner cannot be removed', async () => {
  await withDb(async (db) => {
    await assert.rejects(removeGroupMember(db, STUDENT2, 1, STUDENT), ForbiddenError);
    await assert.rejects(removeGroupMember(db, STUDENT, 1, STUDENT), ConflictError);
    await assert.rejects(removeGroupMember(db, STUDENT, 2, STUDENT2), NotFoundError);
    await assert.rejects(removeGroupMember(db, STUDENT, 999, STUDENT2), NotFoundError);
    assert.deepEqual(await removeGroupMember(db, STUDENT, 1, STUDENT2), { removed: true });
    assert.equal(await count(db, 'memberships WHERE user_id = 2 AND group_id = 1'), 0);
  });
});

test('AC-14 a non-owner removing a member gets 403 through the API and nothing changes', async () => {
  await withApp(async ({ app, db }) => {
    const res = await app.request('/api/groups/1/members/1', { method: 'DELETE', as: STUDENT2 });
    assert.equal(res.status, 403);
    assert.equal(await count(db, 'memberships WHERE group_id = 1'), 2);
    const ok = await app.request('/api/groups/1/members/2', { method: 'DELETE', as: STUDENT });
    assert.equal(ok.status, 200);
  });
});

// ---- Leaving (AC-4, AC-15) -----------------------------------------------------------

test('AC-4 and AC-15 a member who leaves loses the row and the group sessions, and later updates are refused', async () => {
  await withApp(async ({ app, db }) => {
    const before = await (await app.request('/api/sessions', { as: STUDENT2 })).json();
    assert.ok(before.sessions.length > 0);
    const left = await app.request('/api/groups/1/membership', { method: 'DELETE', as: STUDENT2 });
    assert.equal(left.status, 200);
    assert.equal(await count(db, 'memberships WHERE user_id = 2 AND group_id = 1'), 0);
    const after = await (await app.request('/api/sessions', { as: STUDENT2 })).json();
    assert.equal(after.sessions.some((s) => s.group_id === 1), false);
    const pref = await app.request('/api/groups/1/membership/preferences', {
      method: 'PATCH', as: STUDENT2, body: { muted: 1 },
    });
    assert.equal(pref.status, 403);
  });
});

test('AC-15 the owner cannot leave, and a non-member has nothing to leave', async () => {
  await withDb(async (db) => {
    await assert.rejects(leaveMembership(db, STUDENT, 1), ConflictError);
    await assert.rejects(leaveMembership(db, STUDENT, 3), NotFoundError);
    await assert.rejects(leaveMembership(db, STUDENT, 999), NotFoundError);
    await assert.rejects(getMembershipStatus(db, STUDENT, 999), NotFoundError);
    assert.deepEqual(await leaveMembership(db, STUDENT2, 1), { left: true });
  });
});

// ---- Groups: browse, create, edit (AC-5) -------------------------------------------------

test('the groups screen lists my groups and the open groups I could join', async () => {
  await withDb(async (db) => {
    const { mine, open } = await listGroupsForStudent(db, STUDENT);
    assert.deepEqual(mine.map((g) => [g.id, g.is_owner]), [[1, true], [2, true]]);
    assert.deepEqual(open.map((g) => [g.id, g.remaining_spots]), [[3, 1]]);
    assert.deepEqual((await listOpenGroups(db, STUDENT)).map((g) => g.id), [3]);
    await joinMembership(db, STUDENT, 3);
    assert.deepEqual(await listOpenGroups(db, STUDENT), []);
    const extra = await addUser(db, 'x@example.com');
    assert.deepEqual((await listOpenGroups(db, extra)).map((g) => g.id), [1, 2], 'a full group is not open');
  });
});

test('group details show the member list to members only', async () => {
  await withDb(async (db) => {
    const asOwner = await getGroupDetails(db, STUDENT, 1);
    assert.equal(asOwner.isOwner, true);
    assert.deepEqual(asOwner.members.map((m) => m.email), ['student@example.com', 'student2@example.com']);
    const asOutsider = await getGroupDetails(db, STUDENT, 3);
    assert.equal(asOutsider.isMember, false);
    assert.deepEqual(asOutsider.members, []);
    await assert.rejects(getGroupDetails(db, STUDENT, 999), NotFoundError);
  });
});

test('creating a group makes the creator its owner and first member', async () => {
  await withApp(async ({ app, db }) => {
    const res = await app.request('/api/groups', {
      method: 'POST', as: STUDENT2,
      body: { title: ' Calculus crew ', courseCode: 'ma101', description: 'Limits', capacity: 4 },
    });
    assert.equal(res.status, 201);
    const group = await res.json();
    assert.deepEqual(group, { id: 4, title: 'Calculus crew', course_code: 'MA101', description: 'Limits', capacity: 4 });
    assert.equal(await count(db, 'memberships WHERE group_id = 4 AND user_id = 2'), 1);
    const detail = await (await app.request('/api/groups/4', { as: STUDENT2 })).json();
    assert.equal(detail.isOwner, true);
  });
});

test('creating a group validates every field with 422', async () => {
  await withDb(async (db) => {
    const valid = { title: 'T', courseCode: 'C1', capacity: 3 };
    for (const input of [
      { ...valid, title: '' }, { ...valid, title: 'x'.repeat(121) }, { ...valid, courseCode: 5 },
      { ...valid, capacity: 1 }, { ...valid, capacity: 51 }, { ...valid, capacity: 2.5 }, null,
    ]) {
      await assert.rejects(createGroup(db, STUDENT, input), ValidationError);
    }
    const created = await createGroup(db, STUDENT, { ...valid, description: 42 });
    assert.equal(created.description, '');
  });
});

test('AC-5 the owner renames a group, and a non-owner member gets 403 with no change', async () => {
  await withApp(async ({ app, db }) => {
    const denied = await app.request('/api/groups/1', { method: 'PATCH', as: STUDENT2, body: { title: 'Hacked' } });
    assert.equal(denied.status, 403);
    assert.deepEqual(await db.query('SELECT title FROM groups WHERE id = 1'), [{ title: 'Algorithms Exam Prep' }]);
    const ok = await app.request('/api/groups/1', { method: 'PATCH', as: STUDENT, body: { title: 'Algorithms Final Prep' } });
    assert.deepEqual(await ok.json(), { title: 'Algorithms Final Prep' });
    assert.deepEqual(await db.query('SELECT title FROM groups WHERE id = 1'), [{ title: 'Algorithms Final Prep' }]);
  });
});

test('AC-5 editGroup refuses an empty title and an unknown group', async () => {
  await withDb(async (db) => {
    await assert.rejects(editGroup(db, STUDENT, 1, '  '), ValidationError);
    await assert.rejects(editGroup(db, STUDENT, 999, 'x'), NotFoundError);
  });
});

// ---- Exercise 5 review findings ---------------------------------------------------------

test('R1 a member who is not the owner does not get the other members\' e-mail addresses', async () => {
  await withApp(async ({ app }) => {
    // Group 1 is owned by student@example.com; student2@example.com is a member.
    const res = await app.request('/api/groups/1', { as: STUDENT2 });
    assert.equal(res.status, 200);
    const group = await res.json();
    assert.equal(group.isMember, true);
    assert.equal(group.isOwner, false);
    assert.ok(!JSON.stringify(group).includes('student@example.com'), 'another member\'s e-mail leaked');
    // They still see themselves in the list (AC-2), and how many members there are.
    assert.equal(group.members.length, 2);
    assert.ok(group.members.some((m) => m.email === 'student2@example.com'));

    // The owner, who can remove members, still sees every address.
    const owner = await (await app.request('/api/groups/1', { as: STUDENT })).json();
    assert.deepEqual(owner.members.map((m) => m.email).sort(), ['student2@example.com', 'student@example.com'].sort());
  });
});
