import { getAuthenticatedUser } from './auth.js';
import {
  joinMembership,
  removeGroupMember,
  updateMembershipPreference,
  getMembershipStatus,
  leaveMembership,
  editGroup,
  scheduleSession,
} from '../services/membershipService.js';

export function handleMembershipRequest(request, response, database, sessionSecret) {
  const url = new URL(request.url, 'http://localhost');
  const joinMatch = url.pathname.match(/^\/api\/groups\/([^/]+)\/membership$/);
  const preferenceMatch = url.pathname.match(/^\/api\/groups\/([^/]+)\/membership\/preferences$/);
  const editMatch = url.pathname.match(/^\/api\/groups\/([^/]+)$/);
  const scheduleMatch = url.pathname.match(/^\/api\/groups\/([^/]+)\/sessions$/);

  if (request.method === 'PATCH' && editMatch) {
    return handleEditGroupRequest(request, response, database, sessionSecret, editMatch);
  }
  if (request.method === 'POST' && scheduleMatch) {
    return handleScheduleSessionRequest(request, response, database, sessionSecret, scheduleMatch);
  }

  if (request.method === 'POST' && joinMatch) {
    return handleJoinRequest(request, response, database, sessionSecret, joinMatch);
  }

  if (request.method === 'PATCH' && preferenceMatch) {
    return handlePreferenceRequest(request, response, database, sessionSecret, preferenceMatch);
  }

  if (request.method === 'GET' && joinMatch) {
    return handleMembershipStatusRequest(request, response, database, sessionSecret, joinMatch);
  }

  if (request.method === 'DELETE' && joinMatch) {
    return handleLeaveRequest(request, response, database, sessionSecret, joinMatch);
  }

  if (request.method === 'DELETE') {
    return handleOwnerRemovalRequest(request, response, database, sessionSecret);
  }

  return false;
}

function handleMembershipStatusRequest(request, response, database, sessionSecret, match) {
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
    sendJson(response, 200, getMembershipStatus(database, user.id, groupId));
  } catch (error) {
    sendServiceError(response, error);
  }
  return true;
}

function handleLeaveRequest(request, response, database, sessionSecret, match) {
  const user = getAuthenticatedUser(request, database, sessionSecret);
  if (!user) {
    sendJson(response, 401, { error: 'Unauthorized' });
    return true;
  }

  const groupId = Number(match[1]);
  if (!Number.isSafeInteger(groupId) || groupId < 1) {
    sendJson(response, 404, { error: 'Membership not found.' });
    return true;
  }

  try {
    sendJson(response, 200, leaveMembership(database, user.id, groupId));
  } catch (error) {
    sendServiceError(response, error);
  }
  return true;
}

function handleJoinRequest(request, response, database, sessionSecret, match) {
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
    joinMembership(database, user.id, groupId);
    sendJson(response, 200, { joined: true });
  } catch (error) {
    sendServiceError(response, error);
  }
  return true;
}

function handlePreferenceRequest(request, response, database, sessionSecret, match) {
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

  readJsonBody(request).then((body) => {
    try {
      const result = updateMembershipPreference(
        database,
        user.id,
        groupId,
        body?.muted,
      );
      sendJson(response, 200, result);
    } catch (error) {
      sendServiceError(response, error);
    }
  }).catch(() => sendJson(response, 400, { error: 'Invalid JSON body.' }));
  return true;
}

function handleEditGroupRequest(request, response, database, sessionSecret, match) {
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
  readJsonBody(request).then((body) => {
    try {
      sendJson(response, 200, editGroup(database, user.id, groupId, body?.title));
    } catch (error) {
      sendServiceError(response, error);
    }
  }).catch(() => sendJson(response, 400, { error: 'Invalid JSON body.' }));
  return true;
}

function handleScheduleSessionRequest(request, response, database, sessionSecret, match) {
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
  readJsonBody(request).then((body) => {
    try {
      sendJson(response, 200, scheduleSession(database, user.id, groupId, body));
    } catch (error) {
      sendServiceError(response, error);
    }
  }).catch(() => sendJson(response, 400, { error: 'Invalid JSON body.' }));
  return true;
}

function handleOwnerRemovalRequest(request, response, database, sessionSecret) {
  const url = new URL(request.url, 'http://localhost');
  const match = url.pathname.match(/^\/api\/groups\/([^/]+)\/members\/([^/]+)$/);
  if (request.method !== 'DELETE' || !match) return false;

  const user = getAuthenticatedUser(request, database, sessionSecret);
  if (!user) {
    sendJson(response, 401, { error: 'Unauthorized' });
    return true;
  }

  const groupId = Number(match[1]);
  const targetUserId = Number(match[2]);
  if (!Number.isSafeInteger(groupId) || groupId < 1
    || !Number.isSafeInteger(targetUserId) || targetUserId < 1) {
    sendJson(response, 404, { error: 'Membership not found.' });
    return true;
  }

  try {
    const result = removeGroupMember(database, user.id, groupId, targetUserId);
    sendJson(response, 200, result);
  } catch (error) {
    sendServiceError(response, error);
  }
  return true;
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendServiceError(response, error) {
  if (!Number.isInteger(error.statusCode)) throw error;
  sendJson(response, error.statusCode, { error: error.message });
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}
