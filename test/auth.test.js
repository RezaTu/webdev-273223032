import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { initializeDatabase } from '../src/data/database.js';
import { createAppServer } from '../src/server.js';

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

test('valid local credentials set an HTTP-only session cookie and redirect to sessions', async () => {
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
  assert.equal(authenticatedResponse.status, 404);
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

  return { baseUrl: `http://127.0.0.1:${server.address().port}` };
}
