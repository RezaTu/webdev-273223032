import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { initializeDatabase } from '../src/data/database.js';
import { createAppServer } from '../src/server.js';
import { createSessionCookie, linkGoogleIdentity } from '../src/services/authService.js';

const servers = [];
const databases = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  })));
  for (const database of databases.splice(0)) database.close();
});

test('AC-9 unauthenticated browser and API requests redirect or return 401 without session data', async () => {
  const { baseUrl } = await startTestServer();

  const rootResponse = await fetch(baseUrl, { redirect: 'manual' });
  assert.equal(rootResponse.status, 302);
  assert.equal(rootResponse.headers.get('location'), '/login');

  const browserResponse = await fetch(`${baseUrl}/sessions`, { redirect: 'manual' });
  assert.equal(browserResponse.status, 302);
  assert.equal(browserResponse.headers.get('location'), '/login');

  const apiResponse = await fetch(`${baseUrl}/api/sessions`);
  assert.equal(apiResponse.status, 401);
  const body = await apiResponse.json();
  assert.deepEqual(body, { error: 'Unauthorized' });
});

test('AC-10 valid local credentials set an HTTP-only cookie and seeded sessions remain available', async () => {
  const { baseUrl } = await startTestServer();

  const response = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      email: 'STUDENT@example.com',
      password: 'test-only-password',
    }),
    redirect: 'manual',
  });

  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/sessions');
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /study_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);

  const authenticatedResponse = await fetch(`${baseUrl}/sessions`, {
    headers: { Cookie: cookie.split(';', 1)[0] },
    redirect: 'manual',
  });
  assert.equal(authenticatedResponse.status, 200);
  const page = await authenticatedResponse.text();
  assert.match(page, /Dynamic Programming Review/);
  assert.match(page, /Library Room 204/);
  assert.match(page, /Algorithms Exam Prep/);
});

test('invalid local credentials receive a generic error without a session cookie', async () => {
  const { baseUrl } = await startTestServer();

  const response = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      email: 'student@example.com',
      password: 'incorrect-password',
    }),
  });

  assert.equal(response.status, 401);
  assert.match(await response.text(), /Invalid email or password\./);
  assert.equal(response.headers.get('set-cookie'), null);
});

test('the login form is rendered with labelled email and password inputs', async () => {
  const { baseUrl } = await startTestServer();
  const response = await fetch(`${baseUrl}/login`);
  const page = await response.text();

  assert.equal(response.status, 200);
  assert.match(page, /<label for="email">Email<\/label>/);
  assert.match(page, /<label for="password">Password<\/label>/);
  assert.match(page, /name="email"/);
  assert.match(page, /name="password"/);
});

test('AC-6 Google sign-in links a verified matching email to the existing local account', () => {
  const database = initializeDatabase(':memory:');
  try {
    const countBefore = database.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    const linked = linkGoogleIdentity(database, {
      googleId: 'google-student-123',
      email: 'student@example.com',
      emailVerified: true,
    });
    const countAfter = database.prepare('SELECT COUNT(*) AS count FROM users').get().count;

    assert.equal(linked.id, 1);
    assert.equal(countAfter, countBefore);
    assert.equal(
      database.prepare('SELECT google_id FROM users WHERE id = 1').get().google_id,
      'google-student-123',
    );

    assert.equal(
      linkGoogleIdentity(database, {
        googleId: 'google-student-123',
        email: 'changed@example.com',
        emailVerified: true,
      }).id,
      1,
    );
  } finally {
    database.close();
  }
});

test('AC-6 Google sign-in rejects an unverified provider email', () => {
  const database = initializeDatabase(':memory:');
  try {
    const countBefore = database.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    const linked = linkGoogleIdentity(database, {
      googleId: 'unverified-google-user',
      email: 'student@example.com',
      emailVerified: false,
    });
    assert.equal(linked, null);
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM users').get().count,
      countBefore,
    );
  } finally {
    database.close();
  }
});

test('AC-11 deleting a session directly removes it from /sessions and the API', async () => {
  const { baseUrl, database } = await startTestServer();
  const cookie = createSessionCookie(1, 'test-session-secret');

  database.prepare('DELETE FROM sessions WHERE id = 1').run();

  const pageResponse = await fetch(`${baseUrl}/sessions`, {
    headers: { Cookie: cookie },
  });
  assert.equal(pageResponse.status, 200);
  assert.doesNotMatch(await pageResponse.text(), /Dynamic Programming Review/);

  const apiResponse = await fetch(`${baseUrl}/api/sessions`, {
    headers: { Cookie: cookie },
  });
  assert.equal(apiResponse.status, 200);
  const body = await apiResponse.json();
  assert.equal(body.sessions.some((session) => session.id === 1), false);
});

async function startTestServer() {
  const database = initializeDatabase(':memory:');
  const server = createAppServer({
    database,
    sessionSecret: 'test-session-secret',
    seededStudentPassword: 'test-only-password',
  });
  servers.push(server);
  databases.push(database);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    database,
  };
}
