import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initializeDatabase } from '../src/data/database.js';
import {
  ConflictError,
  joinMembership,
} from '../src/services/membershipService.js';
import { createAppServer } from '../src/server.js';
import { createSessionCookie } from '../src/services/authService.js';

test('AC-13 duplicate join is refused without adding a duplicate row', () => {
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

test('join membership API returns success for an open group and 409 for duplicate join', async () => {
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
