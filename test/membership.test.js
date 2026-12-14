import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { initializeDatabase } from '../src/data/database.js';
import {
  ConflictError,
  joinMembership,
} from '../src/services/membershipService.js';
import { createAppServer } from '../src/server.js';
import { createSessionCookie } from '../src/services/authService.js';

test('AC-3 and AC-13 duplicate join is refused without adding a duplicate row', () => {
  const database = initializeDatabase(':memory:');

  try {
    const countBefore = database.prepare(
      'SELECT COUNT(*) AS count FROM memberships WHERE user_id = ? AND group_id = ?',
    ).get(1, 1).count;

    assert.throws(
      () => joinMembership(database, 1, 1),
      (error) => error instanceof ConflictError && error.statusCode === 409,
    );

    const countAfter = database.prepare(
      'SELECT COUNT(*) AS count FROM memberships WHERE user_id = ? AND group_id = ?',
    ).get(1, 1).count;

    assert.equal(countAfter, countBefore);
    assert.equal(countAfter, 1);
  } finally {
    database.close();
  }
});

test('AC-2 and AC-3 join membership API accepts an open group and refuses duplicate join', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
    seededStudentPassword: 'test-only-password',
  });

  try {
    database.prepare(
      'INSERT INTO users (email, password_hash, email_verified) VALUES (?, NULL, 1)',
    ).run('other@example.com');
    const user = database.prepare(
      'SELECT id FROM users WHERE email = ?',
    ).get('other@example.com');
    const cookie = createSessionCookie(user.id, 'test-membership-secret');

    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const firstResponse = await fetch(`${baseUrl}/api/groups/1/membership`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(firstResponse.status, 200);

    const duplicateResponse = await fetch(`${baseUrl}/api/groups/1/membership`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(duplicateResponse.status, 409);
    assert.deepEqual(await duplicateResponse.json(), { error: 'Already a member.' });

    const count = database.prepare(
      'SELECT COUNT(*) AS count FROM memberships WHERE user_id = ? AND group_id = ?',
    ).get(user.id, 1).count;
    assert.equal(count, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-14 unauthenticated preference update returns 401 before service handling', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
  });

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const response = await fetch(`${baseUrl}/api/groups/1/membership/preferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ muted: 1 }),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Unauthorized' });

    const membership = database.prepare(
      'SELECT muted FROM memberships WHERE user_id = ? AND group_id = ?',
    ).get(1, 1);
    assert.equal(membership.muted, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-14 signed-in non-member preference update returns 403 without changing membership', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    database.prepare(
      'INSERT INTO users (email, password_hash, email_verified) VALUES (?, NULL, 1)',
    ).run('outsider@example.com');
    const outsider = database.prepare(
      'SELECT id FROM users WHERE email = ?',
    ).get('outsider@example.com');
    const cookie = createSessionCookie(outsider.id, 'test-membership-secret');
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const response = await fetch(`${baseUrl}/api/groups/1/membership/preferences`, {
      method: 'PATCH',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ muted: 1 }),
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: 'Active membership required.' });

    const membership = database.prepare(
      'SELECT muted FROM memberships WHERE user_id = ? AND group_id = ?',
    ).get(1, 1);
    assert.equal(membership.muted, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-14 signed-in non-owner member removal returns 403 without deleting membership', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
  });

  try {
    database.prepare(
      'INSERT INTO users (email, password_hash, email_verified) VALUES (?, NULL, 1)',
    ).run('member@example.com');
    const member = database.prepare(
      'SELECT id FROM users WHERE email = ?',
    ).get('member@example.com');
    const cookie = createSessionCookie(member.id, 'test-membership-secret');
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const response = await fetch(`${baseUrl}/api/groups/1/members/1`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: 'Only the group owner can remove members.',
    });

    const membership = database.prepare(
      'SELECT id FROM memberships WHERE user_id = ? AND group_id = ?',
    ).get(1, 1);
    assert.ok(membership);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-12 group screen includes loading, empty guidance, and readable error states', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    database.prepare(
      'INSERT INTO users (email, password_hash, email_verified) VALUES (?, NULL, 1)',
    ).run('outsider@example.com');
    const outsider = database.prepare(
      'SELECT id FROM users WHERE email = ?',
    ).get('outsider@example.com');
    const cookie = createSessionCookie(outsider.id, 'test-membership-secret');
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const pageResponse = await fetch(`${baseUrl}/groups/1`, {
      headers: { Cookie: cookie },
    });
    assert.equal(pageResponse.status, 200);
    const page = await pageResponse.text();
    assert.match(page, /Loading membership status\.\.\./);
    assert.match(page, /Join this study group/);
    assert.match(page, /You are not a member yet/);
    assert.match(page, /Membership request failed/);

    const statusResponse = await fetch(`${baseUrl}/api/groups/1/membership`, {
      headers: { Cookie: cookie },
    });
    assert.equal(statusResponse.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-12 existing owner sees active muted state and authorized owner controls', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const ownerCookie = createSessionCookie(1, 'test-membership-secret');
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const statusResponse = await fetch(`${baseUrl}/api/groups/1/membership`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(statusResponse.status, 200);
    assert.deepEqual(await statusResponse.json(), {
      status: 'active',
      muted: 0,
      isOwner: true,
    });

    const pageResponse = await fetch(`${baseUrl}/groups/1`, {
      headers: { Cookie: ownerCookie },
    });
    const page = await pageResponse.text();
    assert.match(page, /Active membership/);
    assert.match(page, /Notification preference/);
    assert.match(page, /value="0">0 - Notifications on/);
    assert.match(page, /value="1">1 - Notifications muted/);
    assert.match(page, /id="owner-removal-form"/);
    assert.match(page, /aria-live="polite"/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-5 owner edits a group and schedules a session; non-owner receives 403', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const ownerCookie = createSessionCookie(1, 'test-membership-secret');
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const editResponse = await fetch(`${baseUrl}/api/groups/1`, {
      method: 'PATCH',
      headers: {
        Cookie: ownerCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Updated Algorithms Prep' }),
    });
    assert.equal(editResponse.status, 200);
    assert.deepEqual(await editResponse.json(), { title: 'Updated Algorithms Prep' });
    assert.equal(
      database.prepare('SELECT title FROM groups WHERE id = 1').get().title,
      'Updated Algorithms Prep',
    );

    const scheduleResponse = await fetch(`${baseUrl}/api/groups/1/sessions`, {
      method: 'POST',
      headers: {
        Cookie: ownerCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Recurrence Practice',
        startsAt: '2026-12-20T15:00:00Z',
        place: 'Library Room 10',
      }),
    });
    assert.equal(scheduleResponse.status, 200);
    const scheduled = await scheduleResponse.json();
    assert.equal(scheduled.title, 'Recurrence Practice');
    assert.equal(
      database.prepare('SELECT place FROM sessions WHERE id = ?').get(scheduled.id).place,
      'Library Room 10',
    );

    database.prepare(
      'INSERT INTO users (email, password_hash, email_verified) VALUES (?, NULL, 1)',
    ).run('non-owner@example.com');
    const nonOwner = database.prepare(
      'SELECT id FROM users WHERE email = ?',
    ).get('non-owner@example.com');
    const nonOwnerCookie = createSessionCookie(nonOwner.id, 'test-membership-secret');
    const countBefore = database.prepare(
      'SELECT COUNT(*) AS count FROM sessions WHERE group_id = 1',
    ).get().count;
    const forbiddenResponse = await fetch(`${baseUrl}/api/groups/1/sessions`, {
      method: 'POST',
      headers: {
        Cookie: nonOwnerCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Forbidden Session',
        startsAt: '2026-12-21T15:00:00Z',
        place: 'Nowhere',
      }),
    });
    assert.equal(forbiddenResponse.status, 403);
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM sessions WHERE group_id = 1').get().count,
      countBefore,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-4 and AC-15 member can leave through the membership API', async () => {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-membership-secret',
  });

  try {
    database.prepare(
      'INSERT INTO users (email, password_hash, email_verified) VALUES (?, NULL, 1)',
    ).run('leaving-member@example.com');
    const member = database.prepare(
      'SELECT id FROM users WHERE email = ?',
    ).get('leaving-member@example.com');
    database.prepare(
      'INSERT INTO memberships (user_id, group_id) VALUES (?, ?)',
    ).run(member.id, 1);
    const cookie = createSessionCookie(member.id, 'test-membership-secret');

    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const response = await fetch(`${baseUrl}/api/groups/1/membership`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { left: true });

    const membership = database.prepare(
      'SELECT id FROM memberships WHERE user_id = ? AND group_id = ?',
    ).get(member.id, 1);
    assert.equal(membership, undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  }
});

test('AC-12 group controls attach their listeners during initialization', () => {
  const html = readFileSync(new URL('../src/views/group.html', import.meta.url), 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);

  const elements = new Map();
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) {
        elements.set(selector, {
          addEventListener(type, listener) {
            this.listeners ??= new Map();
            this.listeners.set(type, listener);
          },
          hidden: false,
          textContent: '',
          value: '0',
        });
      }
      return elements.get(selector);
    },
  };

  runInNewContext(scriptMatch[1].replaceAll('{{groupId}}', '1'), {
    document,
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ muted: 0, isOwner: true }),
    }),
  });

  assert.equal(elements.get('#muted-preference-form').listeners.has('submit'), true);
  assert.equal(elements.get('#leave-button').listeners.has('click'), true);
  assert.equal(elements.get('#owner-removal-form').listeners.has('submit'), true);
});
