// Shared test setup. Each test gets its own PostgreSQL (PGlite, in memory), cloned from one
// migrated template per test file, so tests never see each other's rows.
import { PGlite } from '@electric-sql/pglite';
import { createAppServer } from '../src/app.js';
import { migrate, wrapPglite } from '../src/data/database.js';
import { configureSeededStudentPassword, createSessionCookie } from '../src/services/authService.js';

export const SECRET = 'test-only-session-secret';
export const PASSWORD = 'test-only-password';
// Seed data (migrations/001_slice1.sql): user 1 owns groups 1 and 2, user 2 owns group 3,
// user 2 is also a member of group 1.
export const STUDENT = 1;
export const STUDENT2 = 2;

let template = null;

async function buildTemplate() {
  const db = wrapPglite(await PGlite.create());
  await migrate(db);
  await configureSeededStudentPassword(db, PASSWORD);
  return db;
}

export async function freshDb() {
  template ??= buildTemplate();
  return (await template).clone();
}

export async function closeTemplate() {
  if (template) await (await template).close();
  template = null;
}

export function testConfig(overrides = {}) {
  return {
    port: 0,
    databaseUrl: 'pglite:memory',
    sessionSecret: SECRET,
    publicBaseUrl: 'http://localhost:3000',
    secureCookies: false,
    googleClientId: '',
    googleClientSecret: '',
    seedStudentPassword: '',
    ...overrides,
  };
}

export async function startApp(db, { config = {}, googleFetch } = {}) {
  const server = createAppServer({ db, config: testConfig(config), googleFetch });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
    request(path, { as, method = 'GET', body, headers = {}, raw } = {}) {
      const allHeaders = { ...headers };
      if (as) allHeaders.Cookie = cookie(as);
      if (body !== undefined) allHeaders['Content-Type'] ??= 'application/json';
      return fetch(`${baseUrl}${path}`, {
        method,
        headers: allHeaders,
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
        redirect: 'manual',
      });
    },
  };
}

export function cookie(userId) {
  return createSessionCookie(userId, SECRET).split(';')[0];
}

// Runs fn with a fresh database and app, and always cleans both up.
export async function withApp(fn, options) {
  const db = await freshDb();
  const app = await startApp(db, options);
  try {
    return await fn({ db, app });
  } finally {
    await app.close();
    await db.close();
  }
}

export async function withDb(fn) {
  const db = await freshDb();
  try {
    return await fn(db);
  } finally {
    await db.close();
  }
}

export async function count(db, sql, params = []) {
  const [row] = await db.query(`SELECT COUNT(*)::int AS n FROM ${sql}`, params);
  return row.n;
}

export function inDays(days, hour = 10) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}
