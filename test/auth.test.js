import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  authenticateUser,
  clearSessionCookie,
  completeGoogleSignIn,
  configureSeededStudentPassword,
  createGoogleAuthorization,
  createMcpToken,
  createSessionCookie,
  createSessionToken,
  getSessionUser,
  linkGoogleIdentity,
  packOAuthCookie,
  readCookie,
  resolveMcpCaller,
  stateMatches,
  unpackOAuthCookie,
  verifySessionToken,
} from '../src/services/authService.js';
import {
  PASSWORD, SECRET, STUDENT, closeTemplate, cookie, count, withApp, withDb,
} from './helpers.js';

after(closeTemplate);

// ---- Slice 1: sign-in and the sessions list -------------------------------------------

test('AC-9 a signed-out visitor is redirected from /sessions and gets 401 from the API', async () => {
  await withApp(async ({ app }) => {
    const page = await app.request('/sessions');
    assert.equal(page.status, 302);
    assert.equal(page.headers.get('location'), '/login');

    const api = await app.request('/api/sessions');
    assert.equal(api.status, 401);
    assert.deepEqual(await api.json(), { error: 'Sign in first.' });
  });
});

test('AC-10 signing in with the seeded account sets an HttpOnly cookie and lists the seeded sessions', async () => {
  await withApp(async ({ app }) => {
    const login = await app.request('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      raw: new URLSearchParams({ email: 'student@example.com', password: PASSWORD }).toString(),
    });
    assert.equal(login.status, 303);
    assert.equal(login.headers.get('location'), '/sessions');
    const setCookie = login.headers.get('set-cookie');
    assert.match(setCookie, /study_session=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);

    const sessions = await app.request('/api/sessions', {
      headers: { Cookie: setCookie.split(';')[0] },
    });
    assert.equal(sessions.status, 200);
    const body = await sessions.json();
    assert.deepEqual(body.sessions.map((s) => s.title).sort(), [
      'Dynamic Programming Review', 'Graph Algorithms Workshop', 'SQL Joins Practice',
    ]);
    for (const session of body.sessions) {
      assert.ok(session.starts_at && session.place && session.group_name);
    }

    const page = await app.request('/sessions', { headers: { Cookie: setCookie.split(';')[0] } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Upcoming sessions \| Study Groups<\/title>/);
  });
});

test('AC-10 a wrong password shows the sign-in form again with 401', async () => {
  await withApp(async ({ app }) => {
    const login = await app.request('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      raw: 'email=student%40example.com&password=wrong',
    });
    assert.equal(login.status, 401);
    assert.match(await login.text(), /Invalid email or password/);
    assert.equal(login.headers.get('set-cookie'), null);
  });
});

test('AC-11 deleting a session row removes it from the list on the next load', async () => {
  await withApp(async ({ app, db }) => {
    await db.query("DELETE FROM sessions WHERE title = 'SQL Joins Practice'");
    const body = await (await app.request('/api/sessions', { as: STUDENT })).json();
    assert.equal(body.sessions.some((s) => s.title === 'SQL Joins Practice'), false);
    assert.equal(body.sessions.length, 2);
  });
});

test('AC-1 /api/sessions shows only future sessions of groups the student belongs to', async () => {
  await withApp(async ({ app, db }) => {
    await db.query(`INSERT INTO sessions (group_id, title, starts_at, place)
      VALUES (1, 'Last week', now() - interval '7 days', 'Room 1'),
             (3, 'Not my group', now() + interval '1 day', 'Room 2')`);
    const body = await (await app.request('/api/sessions', { as: STUDENT })).json();
    const titles = body.sessions.map((s) => s.title);
    assert.equal(titles.includes('Last week'), false);
    assert.equal(titles.includes('Not my group'), false);
    assert.equal(titles.length, 3);
  });
});

test('signing out clears the session cookie', async () => {
  await withApp(async ({ app }) => {
    const res = await app.request('/logout', { method: 'POST', as: STUDENT });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('set-cookie'), /study_session=; .*Max-Age=0/);
  });
});

test('the login page offers Google only when it is configured', async () => {
  await withApp(async ({ app }) => {
    assert.match(await (await app.request('/login')).text(), /not configured/);
    const start = await app.request('/auth/google');
    assert.equal(start.status, 503);
  });
  await withApp(async ({ app }) => {
    assert.match(await (await app.request('/login')).text(), /href="\/auth\/google"/);
  }, { config: { googleClientId: 'id', googleClientSecret: 'secret' } });
});

test('/login refuses a body that is not a form with 415', async () => {
  await withApp(async ({ app }) => {
    const res = await app.request('/login', { method: 'POST', body: { email: 'x' } });
    assert.equal(res.status, 415);
  });
});

// ---- Local accounts and session tokens ---------------------------------------------

test('authenticateUser accepts the right password only', async () => {
  await withDb(async (db) => {
    assert.deepEqual(await authenticateUser(db, ' student@example.com ', PASSWORD), {
      id: 1, email: 'student@example.com',
    });
    assert.equal(await authenticateUser(db, 'student@example.com', 'nope'), null);
    assert.equal(await authenticateUser(db, 'nobody@example.com', PASSWORD), null);
    assert.equal(await authenticateUser(db, undefined, PASSWORD), null);
    assert.equal(await authenticateUser(db, 'student@example.com', 42), null);
    await db.query("INSERT INTO users (email) VALUES ('google-only@example.com')");
    assert.equal(await authenticateUser(db, 'google-only@example.com', PASSWORD), null);
  });
});

test('the seeded password is stored only as a bcrypt hash, and only once', async () => {
  await withDb(async (db) => {
    assert.equal(await configureSeededStudentPassword(db, ''), false);
    assert.equal(await configureSeededStudentPassword(db, undefined), false);
    assert.equal(await configureSeededStudentPassword(db, 'another-password'), true);
    const [row] = await db.query("SELECT password_hash FROM users WHERE email = 'student@example.com'");
    assert.match(row.password_hash, /^\$2[aby]\$12\$/);
    assert.notEqual(row.password_hash, PASSWORD);
    assert.ok(await authenticateUser(db, 'student@example.com', PASSWORD), 'first password kept');
  });
});

test('session tokens verify, expire and refuse tampering', () => {
  const token = createSessionToken(7, SECRET);
  assert.equal(verifySessionToken(token, SECRET), 7);
  assert.equal(verifySessionToken(token, 'other-secret'), null);
  assert.equal(verifySessionToken(`${token}x`, SECRET), null);
  const [id, exp, sig] = token.split('.');
  assert.equal(verifySessionToken(`8.${exp}.${sig}`, SECRET), null);
  assert.equal(verifySessionToken(`${id}.${exp}`, SECRET), null);
  assert.equal(verifySessionToken(`${token}.extra`, SECRET), null);
  assert.equal(verifySessionToken(undefined, SECRET), null);
  assert.equal(verifySessionToken(createSessionToken(7, SECRET, -10), SECRET), null);
  assert.equal(verifySessionToken(createSessionToken('abc', SECRET), SECRET), null);
  assert.equal(verifySessionToken(createSessionToken(0, SECRET), SECRET), null);
  assert.equal(verifySessionToken(createSessionToken(7, SECRET).replace(/\.\d+\./, '.soon.'), SECRET), null);
});

test('cookies carry HttpOnly and SameSite, and Secure when asked', () => {
  assert.doesNotMatch(createSessionCookie(1, SECRET), /Secure/);
  assert.match(createSessionCookie(1, SECRET, true), /; Secure$/);
  assert.doesNotMatch(clearSessionCookie(), /Secure/);
  assert.match(clearSessionCookie(true), /; Secure$/);
  assert.equal(readCookie('a=1; study_session=xyz', 'study_session'), 'xyz');
  assert.equal(readCookie('a=1', 'study_session'), null);
  assert.equal(readCookie(undefined, 'study_session'), null);
});

test('getSessionUser and resolveMcpCaller find exactly the signed user', async () => {
  await withDb(async (db) => {
    assert.deepEqual(await getSessionUser(db, createSessionCookie(1, SECRET), SECRET), {
      id: 1, email: 'student@example.com',
    });
    assert.equal(await getSessionUser(db, 'study_session=forged', SECRET), null);
    const token = createMcpToken(2, SECRET);
    assert.equal((await resolveMcpCaller(db, token, SECRET)).email, 'student2@example.com');
    assert.equal(await resolveMcpCaller(db, token, ''), null);
    assert.equal(await resolveMcpCaller(db, '2', SECRET), null);
  });
});

// ---- Sign in with Google -------------------------------------------------------------

test('AC-6 Google sign-in with a verified address links the existing password account', async () => {
  await withDb(async (db) => {
    const before = await count(db, 'users');
    const user = await linkGoogleIdentity(db, {
      googleId: 'google-1', email: 'Student@Example.com', emailVerified: true,
    });
    assert.deepEqual(user, { id: 1, email: 'student@example.com' });
    assert.equal(await count(db, 'users'), before);
    // The second time it is found by Google's id, even if the address changed at Google.
    assert.deepEqual(await linkGoogleIdentity(db, { googleId: 'google-1', email: 'new@example.com' }), user);
  });
});

test('AC-6 an unverified Google address is never linked, and a new verified one creates one account', async () => {
  await withDb(async (db) => {
    assert.equal(await linkGoogleIdentity(db, {
      googleId: 'g-2', email: 'student@example.com', emailVerified: false,
    }), null);
    assert.equal(await linkGoogleIdentity(db, { googleId: 'g-2', emailVerified: true }), null);
    assert.equal(await linkGoogleIdentity(db, { googleId: '  ' }), null);
    assert.equal(await linkGoogleIdentity(db, null), null);
    const created = await linkGoogleIdentity(db, {
      googleId: 'g-3', email: 'fresh@example.com', emailVerified: true,
    });
    assert.equal(created.email, 'fresh@example.com');
    assert.equal(await count(db, "users WHERE google_id = 'g-3'"), 1);
  });
});

test('the Google authorization carries state and a PKCE challenge, and its cookie is signed', () => {
  const { url, state, codeVerifier } = createGoogleAuthorization({ clientId: 'cid', redirectUri: 'https://x/cb' });
  const params = new URL(url).searchParams;
  assert.equal(params.get('state'), state);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.ok(params.get('code_challenge').length >= 43);
  assert.equal(params.get('redirect_uri'), 'https://x/cb');

  const packed = packOAuthCookie({ state, codeVerifier }, SECRET);
  assert.deepEqual(unpackOAuthCookie(packed, SECRET), { state, codeVerifier });
  assert.equal(unpackOAuthCookie(packed, 'other'), null);
  assert.equal(unpackOAuthCookie(`${packed}.x`, SECRET), null);
  assert.equal(unpackOAuthCookie('a.b', SECRET), null);
  assert.equal(unpackOAuthCookie(undefined, SECRET), null);
  assert.equal(stateMatches(state, state), true);
  assert.equal(stateMatches(state, 'short'), false);
  assert.equal(stateMatches(state, null), false);
});

function fakeGoogle({ tokenOk = true, profileOk = true, profile } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/token')) {
      return { ok: tokenOk, json: async () => ({ access_token: 'access-1' }) };
    }
    return {
      ok: profileOk,
      json: async () => profile ?? { sub: 'g-9', email: 'student2@example.com', email_verified: true },
    };
  };
  return { fetchImpl, calls };
}

const googleInput = {
  code: 'code-1', codeVerifier: 'verifier-1', redirectUri: 'https://x/cb', clientId: 'cid', clientSecret: 'cs',
};

test('completeGoogleSignIn exchanges the code with the PKCE verifier and links the account', async () => {
  await withDb(async (db) => {
    const google = fakeGoogle();
    const user = await completeGoogleSignIn(db, googleInput, google.fetchImpl);
    assert.deepEqual(user, { id: 2, email: 'student2@example.com' });
    assert.equal(google.calls[0].init.body.get('code_verifier'), 'verifier-1');
    assert.equal(google.calls[1].init.headers.Authorization, 'Bearer access-1');

    assert.equal(await completeGoogleSignIn(db, { ...googleInput, clientSecret: '' }, google.fetchImpl), null);
    assert.equal(await completeGoogleSignIn(db, googleInput, fakeGoogle({ tokenOk: false }).fetchImpl), null);
    assert.equal(await completeGoogleSignIn(db, googleInput, fakeGoogle({ profileOk: false }).fetchImpl), null);
    assert.equal(await completeGoogleSignIn(db, googleInput, fakeGoogle({
      profile: { sub: 'g-10', email: 'x@example.com', email_verified: 'true' },
    }).fetchImpl), null, 'only the boolean true counts as verified');
  });
});

test('AC-6 the Google callback refuses a missing state and signs in with a matching one', async () => {
  const google = fakeGoogle();
  await withApp(async ({ app }) => {
    const start = await app.request('/auth/google');
    assert.equal(start.status, 302);
    const location = new URL(start.headers.get('location'));
    assert.equal(location.origin, 'https://accounts.google.com');
    const oauthCookie = start.headers.get('set-cookie').split(';')[0];
    const state = location.searchParams.get('state');

    const noState = await app.request('/auth/google/callback?code=abc', { headers: { Cookie: oauthCookie } });
    assert.equal(noState.status, 400);
    const wrongState = await app.request('/auth/google/callback?code=abc&state=nope', { headers: { Cookie: oauthCookie } });
    assert.equal(wrongState.status, 400);

    const ok = await app.request(`/auth/google/callback?code=abc&state=${state}`, { headers: { Cookie: oauthCookie } });
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.get('location'), '/sessions');
    assert.match(ok.headers.get('set-cookie'), /study_session=/);
  }, { config: { googleClientId: 'cid', googleClientSecret: 'cs' }, googleFetch: google.fetchImpl });
});

test('the Google callback answers 401 when Google refuses and 503 when it is unreachable', async () => {
  const refuse = fakeGoogle({ tokenOk: false }).fetchImpl;
  const down = async () => { throw new Error('getaddrinfo ENOTFOUND'); };
  for (const [googleFetch, status] of [[refuse, 401], [down, 503]]) {
    await withApp(async ({ app }) => {
      const start = await app.request('/auth/google');
      const state = new URL(start.headers.get('location')).searchParams.get('state');
      const res = await app.request(`/auth/google/callback?code=abc&state=${state}`, {
        headers: { Cookie: start.headers.get('set-cookie').split(';')[0] },
      });
      assert.equal(res.status, status);
    }, { config: { googleClientId: 'cid', googleClientSecret: 'cs' }, googleFetch });
  }
});

// ---- Exercise 5 review findings ---------------------------------------------------------

test('R2 signing out ends the session: the same cookie is refused afterwards', async () => {
  await withApp(async ({ app }) => {
    const headers = { Cookie: cookie(STUDENT) };
    assert.equal((await app.request('/api/me', { headers })).status, 200);

    const logout = await app.request('/logout', { method: 'POST', headers });
    assert.equal(logout.status, 303);

    // A copy of the cookie taken before sign-out must not work any more.
    const after = await app.request('/api/me', { headers });
    assert.equal(after.status, 401);
    assert.equal((await app.request('/sessions', { headers })).status, 302);
  });
});

test('R2 signing out without a valid session still redirects and records nothing', async () => {
  await withApp(async ({ app, db }) => {
    const res = await app.request('/logout', { method: 'POST', headers: { Cookie: 'study_session=forged.token.value' } });
    assert.equal(res.status, 303);
    assert.equal(await count(db, 'revoked_sessions'), 0);
  });
});
