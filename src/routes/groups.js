import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAuthenticatedUser } from './auth.js';
import { getGroupDetails } from '../services/membershipService.js';

const groupPage = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../views/group.html'),
  'utf8',
);

export function handleGroupRequest(request, response, database, sessionSecret) {
  if (request.method !== 'GET') return false;

  const url = new URL(request.url, 'http://localhost');
  const match = url.pathname.match(/^\/groups\/([^/]+)$/);
  if (!match) return false;

  const user = getAuthenticatedUser(request, database, sessionSecret);
  if (!user) {
    response.writeHead(302, { Location: '/login' });
    response.end();
    return true;
  }

  const groupId = Number(match[1]);
  if (!Number.isSafeInteger(groupId) || groupId < 1) {
    sendHtml(response, 404, 'Group not found.');
    return true;
  }

  try {
    const group = getGroupDetails(database, groupId);
    const html = groupPage
      .replaceAll('{{groupId}}', String(group.id))
      .replaceAll('{{title}}', escapeHtml(group.title))
      .replaceAll('{{courseCode}}', escapeHtml(group.course_code))
      .replaceAll('{{description}}', escapeHtml(group.description));
    sendHtml(response, 200, html);
  } catch (error) {
    if (error.statusCode === 404) {
      sendHtml(response, 404, 'Group not found.');
      return true;
    }
    throw error;
  }
  return true;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sendHtml(response, statusCode, html) {
  response.writeHead(statusCode, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(html);
}
