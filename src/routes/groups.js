import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAuthenticatedUser } from './auth.js';
import { getGroupDetails } from '../services/membershipService.js';
import { suggestStudyPlan } from '../services/studyPlanSuggest.js';

const groupPage = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../views/group.html'),
  'utf8',
);

export function handleGroupRequest(request, response, database, sessionSecret) {
  const url = new URL(request.url, 'http://localhost');
  const suggestionMatch = url.pathname.match(
    /^\/api\/groups\/([^/]+)\/study-plan-suggestion$/,
  );
  if (request.method === 'POST' && suggestionMatch) {
    return handleStudyPlanSuggestionRequest(
      request,
      response,
      database,
      sessionSecret,
      suggestionMatch,
    );
  }

  if (request.method !== 'GET') return false;
  const match = url.pathname.match(/^\/groups\/([^/]+)$/);
  if (!match) return false;

  const user = getAuthenticatedUser(request, database, sessionSecret);
  if (!user) {
    response.writeHead(302, { Location: '/login' });
    response.end();
    return true;
  }

  async function handleStudyPlanSuggestionRequest(
    request,
    response,
    database,
    sessionSecret,
    match,
  ) {
    const user = getAuthenticatedUser(request, database, sessionSecret);
    if (!user) {
      sendJson(response, 401, { error: 'Unauthorized' });
      return true;
    }

    const groupId = Number(match[1]);
    if (!Number.isSafeInteger(groupId) || groupId < 1) {
      sendJson(response, 404, { error: 'Group not found.' });
      return true;
    }

    try {
      let body;
      try {
        body = await readJsonBody(request);
      } catch {
        sendJson(response, 400, { error: 'Invalid JSON body.' });
        return true;
      }
      const result = await suggestStudyPlan(database, user.id, groupId, body);
      sendJson(response, 200, result);
    } catch (error) {
      if (Number.isInteger(error.statusCode)) {
        sendJson(response, error.statusCode, { error: error.message });
        return true;
      }
      throw error;
    }
    return true;
  }

  async function readJsonBody(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }

  function sendJson(response, statusCode, body) {
    response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(body));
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
