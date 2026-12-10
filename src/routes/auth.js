import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authenticateUser, createSessionCookie, getSessionUserId } from '../services/authService.js';
import { findById } from '../data/userData.js';

const loginPage = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../views/login.html'),
  'utf8',
);
const maxFormBytes = 16 * 1024;

export async function handleAuthRequest(request, response, database, sessionSecret) {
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
    if (!getAuthenticatedUser(request, database, sessionSecret)) {
      response.writeHead(302, { Location: '/login' });
      response.end();
      return true;
    }
  }

  if (request.method === 'GET' && url.pathname === '/api/sessions') {
    if (!getAuthenticatedUser(request, database, sessionSecret)) {
      response.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'Unauthorized' }));
      return true;
    }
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

class InvalidFormError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}
