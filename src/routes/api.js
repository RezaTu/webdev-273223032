// The REST API. Every handler: read the request, call one service function, answer with
// a status code. Rules and authorization decisions live in src/services/, never here.
// Every route below has auth: 'api', so a request without a valid session gets 401
// before any handler runs (see src/app.js).
import {
  createGroup,
  editGroup,
  getGroupDetails,
  getMembershipStatus,
  joinMembership,
  leaveMembership,
  listGroupsForStudent,
  removeGroupMember,
  updateMembershipPreference,
} from '../services/membershipService.js';
import {
  cancelSession,
  getMyUpcomingSessions,
  listGroupSessions,
  rescheduleSession,
  scheduleSession,
} from '../services/sessionService.js';
import { suggestStudyPlan } from '../services/studyPlanSuggest.js';
import { readJson, sendJson } from './http.js';

const id = (text) => Number(text);

function api(method, path, handler) {
  return { method, path, auth: 'api', handler };
}

export const apiRoutes = [
  api('GET', '/api/me', async ({ res, user }) => sendJson(res, 200, { id: user.id, email: user.email })),

  // Upcoming sessions of every group I belong to (the /sessions screen).
  api('GET', '/api/sessions', async ({ res, db, user }) => {
    sendJson(res, 200, { sessions: await getMyUpcomingSessions(db, user.id) });
  }),

  // Groups.
  api('GET', '/api/groups', async ({ res, db, user }) => {
    sendJson(res, 200, await listGroupsForStudent(db, user.id));
  }),
  api('POST', '/api/groups', async ({ req, res, db, user }) => {
    sendJson(res, 201, await createGroup(db, user.id, await readJson(req)));
  }),
  api('GET', /^\/api\/groups\/(\d+)$/, async ({ res, db, user, params }) => {
    sendJson(res, 200, await getGroupDetails(db, user.id, id(params[0])));
  }),
  api('PATCH', /^\/api\/groups\/(\d+)$/, async ({ req, res, db, user, params }) => {
    const body = await readJson(req);
    sendJson(res, 200, await editGroup(db, user.id, id(params[0]), body.title));
  }),

  // Membership (slice 2).
  api('GET', /^\/api\/groups\/(\d+)\/membership$/, async ({ res, db, user, params }) => {
    sendJson(res, 200, await getMembershipStatus(db, user.id, id(params[0])));
  }),
  api('POST', /^\/api\/groups\/(\d+)\/membership$/, async ({ res, db, user, params }) => {
    sendJson(res, 201, await joinMembership(db, user.id, id(params[0])));
  }),
  api('DELETE', /^\/api\/groups\/(\d+)\/membership$/, async ({ res, db, user, params }) => {
    sendJson(res, 200, await leaveMembership(db, user.id, id(params[0])));
  }),
  api('PATCH', /^\/api\/groups\/(\d+)\/membership\/preferences$/, async ({ req, res, db, user, params }) => {
    const body = await readJson(req);
    sendJson(res, 200, await updateMembershipPreference(db, user.id, id(params[0]), body.muted));
  }),
  api('DELETE', /^\/api\/groups\/(\d+)\/members\/(\d+)$/, async ({ res, db, user, params }) => {
    sendJson(res, 200, await removeGroupMember(db, user.id, id(params[0]), id(params[1])));
  }),

  // Sessions (slice 3).
  api('GET', /^\/api\/groups\/(\d+)\/sessions$/, async ({ res, db, user, params }) => {
    sendJson(res, 200, { sessions: await listGroupSessions(db, user.id, id(params[0])) });
  }),
  api('POST', /^\/api\/groups\/(\d+)\/sessions$/, async ({ req, res, db, user, params }) => {
    sendJson(res, 201, await scheduleSession(db, user.id, id(params[0]), await readJson(req)));
  }),
  api('PATCH', /^\/api\/sessions\/(\d+)$/, async ({ req, res, db, user, params }) => {
    sendJson(res, 200, await rescheduleSession(db, user.id, id(params[0]), await readJson(req)));
  }),
  api('DELETE', /^\/api\/sessions\/(\d+)$/, async ({ res, db, user, params }) => {
    await cancelSession(db, user.id, id(params[0]));
    res.writeHead(204);
    res.end();
  }),

  // The model feature.
  api('POST', /^\/api\/groups\/(\d+)\/study-plan-suggestion$/, async ({ req, res, db, user, params }) => {
    sendJson(res, 200, await suggestStudyPlan(db, user.id, id(params[0]), await readJson(req)));
  }),
];
