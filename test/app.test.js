import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { ConfigError, loadConfig } from '../src/config.js';
import { STUDENT, closeTemplate, startApp, withApp } from './helpers.js';

after(closeTemplate);

// ---- Configuration -----------------------------------------------------------------

test('the app refuses to start without DATABASE_URL or SESSION_SECRET, naming the variable', () => {
  assert.throws(() => loadConfig({ SESSION_SECRET: 's' }), (e) => e instanceof ConfigError && e.message === 'missing DATABASE_URL: see .env.example');
  assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://x', SESSION_SECRET: '  ' }), /missing SESSION_SECRET/);

  const run = spawnSync(process.execPath, ['src/server.js'], {
    env: { PATH: process.env.PATH, DATABASE_URL: 'pglite:memory', SESSION_SECRET: '' },
    encoding: 'utf8',
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr.trim().split('\n').at(-1), /^missing SESSION_SECRET: see \.env\.example$/);
});

test('configuration defaults, and Secure cookies on an https address', () => {
  const local = loadConfig({ DATABASE_URL: 'postgres://x', SESSION_SECRET: 's' });
  assert.equal(local.port, 3000);
  assert.equal(local.publicBaseUrl, 'http://localhost:3000');
  assert.equal(local.secureCookies, false);
  const live = loadConfig({
    DATABASE_URL: 'postgres://x', SESSION_SECRET: 's', PORT: '8080', PUBLIC_BASE_URL: 'https://app.onrender.com/',
  });
  assert.equal(live.port, 8080);
  assert.equal(live.publicBaseUrl, 'https://app.onrender.com');
  assert.equal(live.secureCookies, true);
});

// ---- /health and error handling ------------------------------------------------------

test('/health answers 200 with the database up', async () => {
  await withApp(async ({ app }) => {
    const res = await app.request('/health');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok', db: 'ok' });
  });
});

function brokenDb(error) {
  const fail = async () => { throw error; };
  return { query: fail, ping: fail, transaction: fail, exec: fail };
}

test('/health answers 503 and pages answer 503, without a stack trace, when the database is down', async () => {
  const down = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
  const app = await startApp(brokenDb(down));
  try {
    const health = await app.request('/health');
    assert.equal(health.status, 503);
    assert.deepEqual(await health.json(), { status: 'error', db: 'down' });
    const api = await app.request('/api/sessions', { as: STUDENT });
    assert.equal(api.status, 503);
    const body = await api.text();
    assert.doesNotMatch(body, /at .*\.js:\d+/);
    assert.match(body, /database is not reachable/);
  } finally {
    await app.close();
  }
});

test('an unexpected error answers 500 with one sentence and no stack trace', async () => {
  const app = await startApp(brokenDb(new TypeError('boom')));
  try {
    const res = await app.request('/api/sessions', { as: STUDENT });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'Something went wrong on our side. Please try again.' });
    const page = await app.request('/sessions', { as: STUDENT });
    assert.equal(page.status, 500);
    assert.doesNotMatch(await page.text(), /TypeError|\.js:\d+/);
  } finally {
    await app.close();
  }
});

test('broken JSON gets 400 with one readable sentence, a huge body 413', async () => {
  await withApp(async ({ app }) => {
    const res = await app.request('/api/groups', { method: 'POST', as: STUDENT, raw: '{"title": 12', headers: { 'Content-Type': 'application/json' } });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'The request body is not valid JSON.' });
    const big = await app.request('/api/groups', { method: 'POST', as: STUDENT, raw: `{"title":"${'x'.repeat(20000)}"}`, headers: { 'Content-Type': 'application/json' } });
    assert.equal(big.status, 413);
    const empty = await app.request('/api/groups', { method: 'POST', as: STUDENT, raw: '', headers: { 'Content-Type': 'application/json' } });
    assert.equal(empty.status, 422);
  });
});

test('a missing page or API address gets a short 404', async () => {
  await withApp(async ({ app }) => {
    const api = await app.request('/api/nothing-here', { as: STUDENT });
    assert.equal(api.status, 404);
    assert.deepEqual(await api.json(), { error: 'Not found' });
    const page = await app.request('/no-such-page');
    assert.equal(page.status, 404);
    assert.match(await page.text(), /Page not found/);
    assert.equal((await app.request('/nothing.js')).status, 404);
    assert.equal((await app.request('/api/groups/999', { as: STUDENT })).status, 404);
  });
});

// ---- Pages ---------------------------------------------------------------------------

test('/ sends a signed-in student to /sessions and anybody else to /login', async () => {
  await withApp(async ({ app }) => {
    assert.equal((await app.request('/')).headers.get('location'), '/login');
    assert.equal((await app.request('/', { as: STUDENT })).headers.get('location'), '/sessions');
  });
});

test('the three screens are served to a signed-in student, with a title and lang', async () => {
  await withApp(async ({ app }) => {
    for (const [path, title] of [['/sessions', 'Upcoming sessions'], ['/groups', 'Study groups'], ['/groups/1', 'Study group']]) {
      const res = await app.request(path, { as: STUDENT });
      assert.equal(res.status, 200, path);
      const html = await res.text();
      assert.match(html, /<html lang="en">/);
      assert.match(html, new RegExp(`<title>${title} \\| Study Groups</title>`));
    }
    assert.match(await (await app.request('/groups/1', { as: STUDENT })).text(), /data-group-id="1"/);
    assert.equal((await app.request('/groups', {})).status, 302);
    const css = await app.request('/styles.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.match(await (await app.request('/api.js')).text(), /window\.api/);
  });
});

test('AC-12 every data screen has a loading, an empty, an error and a content state', () => {
  const view = (name) => readFileSync(new URL(`../src/views/${name}.html`, import.meta.url), 'utf8');
  const sessions = view('sessions');
  for (const id of ['sessions-loading', 'sessions-empty', 'sessions-error', 'sessions-list']) assert.match(sessions, new RegExp(`id="${id}"`));
  const groups = view('groups');
  for (const id of ['groups-loading', 'mine-empty', 'open-empty', 'groups-error', 'groups-content']) assert.match(groups, new RegExp(`id="${id}"`));
  const group = view('group');
  for (const id of ['group-loading', 'membership-empty', 'membership-active', 'group-error', 'group-sessions-empty', 'membership-error']) {
    assert.match(group, new RegExp(`id="${id}"`));
  }
  assert.match(group, /AI suggestion: check and edit before saving/);
  const script = readFileSync(new URL('../src/public/group-page.js', import.meta.url), 'utf8');
  assert.match(script, /AI suggestion unavailable—enter session details manually/);
});
