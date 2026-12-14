import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  authenticateUser,
  createSessionCookie,
  getSessionUserId,
  completeGoogleSignIn,
} from '../services/authService.js';
import { getMyUpcomingSessions } from '../services/membershipService.js';
import { findById } from '../data/userData.js';

const loginPage = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../views/login.html'),
  'utf8',
);
const maxFormBytes = 16 * 1024;

export async function handleAuthRequest(
  request,
  response,
  database,
  sessionSecret,
  googleFetch = globalThis.fetch,
) {
  const url = new URL(request.url, 'http://localhost');

  if (request.method === 'GET' && url.pathname === '/login') {
    sendHtml(response, 200, loginPage);
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/login') {
    if (!request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) {
      response.writeHead(415, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Expected a URL-encoded form.');
      return true;
    }

    if (request.method === 'GET' && url.pathname === '/auth/google') {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) {
        sendHtml(response, 503, 'Google sign-in is unavailable.');
        return true;
      }
      const redirectUri = `${url.origin}/auth/google/callback`;
      const location = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      location.searchParams.set('client_id', clientId);
      location.searchParams.set('redirect_uri', redirectUri);
      location.searchParams.set('response_type', 'code');
      location.searchParams.set('scope', 'openid email profile');
      response.writeHead(302, { Location: location.toString() });
      response.end();
      return true;
    }

    if (request.method === 'GET' && url.pathname === '/auth/google/callback') {
      const code = url.searchParams.get('code');
      if (!code) {
        sendHtml(response, 400, 'Google sign-in could not be completed.');
        return true;
      }

      try {
        const user = await completeGoogleSignIn(
          database,
          code,
          `${url.origin}/auth/google/callback`,
          googleFetch,
        );
        if (!user) {
          sendHtml(response, 401, 'Google sign-in could not be completed.');
          return true;
        }
        const secure = process.env.NODE_ENV === 'production';
        response.writeHead(303, {
          Location: '/sessions',
          'Set-Cookie': createSessionCookie(user.id, sessionSecret, secure),
        });
        response.end();
        return true;
      } catch {
        sendHtml(response, 503, 'Google sign-in is temporarily unavailable.');
        return true;
      }
    }

    let form;
    try {
      form = new URLSearchParams(await readFormBody(request));
    } catch (error) {
      if (!(error instanceof InvalidFormError)) throw error;
      response.writeHead(error.statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error.message);
      return true;
    }

    const user = await authenticateUser(form.get('email'), form.get('password'), database);
    if (!user) {
      sendHtml(response, 401, loginPage.replace(
        '<!-- login error -->',
        '<p class="form-error" role="alert">Invalid email or password.</p>',
      ));
      return true;
    }

    const secure = process.env.NODE_ENV === 'production';
    response.writeHead(303, {
      Location: '/sessions',
      'Set-Cookie': createSessionCookie(user.id, sessionSecret, secure),
    });
    response.end();
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/sessions') {
    const user = getAuthenticatedUser(request, database, sessionSecret);
    if (!user) {
      response.writeHead(302, { Location: '/login' });
      response.end();
      return true;
    }
    const sessions = getMyUpcomingSessions(database, user.id);
    sendHtml(response, 200, renderSessionsPage(sessions));
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/sessions') {
    const user = getAuthenticatedUser(request, database, sessionSecret);
    if (!user) {
      response.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'Unauthorized' }));
      return true;
    }
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ sessions: getMyUpcomingSessions(database, user.id) }));
    return true;
  }

  return false;
}

export function getAuthenticatedUser(request, database, sessionSecret) {
  const userId = getSessionUserId(request.headers.cookie, sessionSecret);
  return userId === null ? null : findById(database, userId);
}

async function readFormBody(request) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > maxFormBytes) {
      throw new InvalidFormError(413, 'Form is too large.');
    }
    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString('utf8');
}

function sendHtml(response, statusCode, html) {
  response.writeHead(statusCode, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(html);
}

function renderSessionsPage(sessions) {
  const items = sessions.map((session) => `
    <article class="session-card">
      <h2>${escapeHtml(session.title)}</h2>
      <p><strong>Time:</strong> ${escapeHtml(session.starts_at)}</p>
      <p><strong>Place:</strong> ${escapeHtml(session.place)}</p>
      <p><strong>Group:</strong> ${escapeHtml(session.group_name)}</p>
    </article>
  `).join('');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Upcoming sessions | Study Groups</title>
  </head>
  <body>
    <main>
      <h1>Upcoming sessions</h1>
      ${sessions.length ? items : '<p>No upcoming study sessions.</p>'}
    </main>
  </body>
</html>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

class InvalidFormError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}
