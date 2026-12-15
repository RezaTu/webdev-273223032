# Study groups. Course Planner

<!-- Exercise 2. Write the non-goals first. Every acceptance criterion must be checkable in under a minute.
     Keep these headings exactly as they are: the self-checks look for them by name.
     The full target is on the course site under Resources → The course project. -->

## Project option
Study groups.

## Goals
- A student signs in, browses open study groups for a course, joins or leaves a group, and sees upcoming study sessions for all groups they belong to.
- A student creates a study group for a course, becomes its owner, edits the group details, and schedules study sessions with a time and place.
## Non-goals
- No automated calendar invites or .ics sync: No CalDAV/Google Calendar event pushing or downloadable .ics calendar feeds; study session times and places only appear inside the app's session list.

- No recurring-session engine or waitlist feature: No repeating-session creation by cron/RRULE or UI, and no waitlist UI, waitlist records, queue positions, or promotion when a group or session reaches capacity; owners create each individual session manually.

- No public anonymous browsing or student messaging features: No unauthenticated access to group/session pages (preserving the /login and HTTP 401 rule), no direct messages, no comment threads, no group chat, no announcements feed, and no file-sharing area.

## Constraints
- Node 22 with the built-in `http` module (no framework), PostgreSQL (Neon in production), plain HTML, CSS and JavaScript in the browser.

- Passwords are stored only as a bcrypt hash, never as readable text.

- Every authenticated endpoint rejects unauthenticated requests with HTTP 401 (or redirects browser pages to /login).
## The model feature
<!-- Which model, which modality, and what it does for a user.
     Name three things or the check fails: the input it receives, the output it produces,
     and what happens when the model is slow, rate-limited or wrong. -->
- Model: Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`), text generation, called only from src/services/studyPlanSuggest.js. Exercise 3 used Gemini 2.5 Flash; Google retired it on 1 December 2026 and now answers its calls with 3.5 Flash-Lite, so the default names that model. `MODEL_NAME` overrides it.
- Input: The course name, group topic/description, and session duration entered by a group owner—never user passwords, emails, or personal student data.
- Output: A suggested session agenda (title and 3 short study topics) pre-filled into the session creation form for the owner to edit before saving.
- When it fails: If GEMINI_API_KEY is missing, the request times out after 5 seconds, or the API returns HTTP 429/5xx, the form fields stay empty with a visible message ("AI suggestion unavailable—enter session details manually"). Nothing is ever saved to sessions unless the owner clicks Save.


## Auth
- Local: Email and password stored in users with a bcrypt password hash (password_hash), authenticated via HTTP-only session cookies.

- Provider: Sign in with Google using the server-side OAuth 2.0 authorization-code flow (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).

- Linking: Matched by Google account ID (google_id) first, then by verified email (email_verified === true) to link an existing password account into one users row. Unverified emails from a provider are rejected and never auto-linked. The flow carries `state` and a PKCE `code_verifier` in a short-lived signed cookie, and the callback refuses a request whose `state` does not match.

## MCP tools
<!-- At least three tools your own MCP server exposes over this project's data.
     Each tool calls the same service functions the HTTP API calls, so the same rules apply.
     A description shorter than 20 characters is not a description. -->
| Tool | What it does | Who may call it |
| --- | --- | --- |
| list_open_groups | Lists open study groups with course code, current member count, and remaining spots available | any authenticated token |
| my_upcoming_sessions | Lists future scheduled study sessions with time and place for all groups the signed-in student belongs to | the token's owner |
| join_study_group | Adds the signed-in student to an open study group, refusing with "This group is full" when no spots remain  | the token's owner |

## UI
- Stack: HTML shells served by the Node server, plain CSS with design tokens, and vanilla JavaScript that loads data from the REST API (`src/public/api.js`). No frontend framework.

- Screens:

- Sign in (`/login`): email/password form and "Sign in with Google" button.
- Upcoming sessions (`/sessions`): chronological list of future sessions for the student's groups, with loading, empty, error and content states.
- Study groups (`/groups`): my groups, open groups to join, and the create-group form.
- Group detail (`/groups/:id`): membership (join, leave, notification preference), the group's upcoming sessions, the member list, and for the owner: schedule a session (with the optional AI agenda), rename the group, remove members.

The 4-state UI checklist lives in docs/UI.md

## Architecture
One request, `POST /api/groups/1/sessions` (an owner schedules a session, slice 3), through every layer:

**Server**
1. Entry: `src/server.js` checks the environment (`src/config.js`), connects to the database and starts the server built in `src/app.js`.
2. Routing and authentication: `src/app.js` matches the route table. The route is marked `auth: 'api'`, so `getSessionUser` (`src/services/authService.js`) verifies the signed `study_session` cookie first; no valid cookie means `401 {"error":"Sign in first."}` before any handler runs.
3. Route handler: `src/routes/api.js` reads the JSON body (`readJson` in `src/routes/http.js`, malformed JSON is `400`) and calls `scheduleSession(db, user.id, groupId, body)`. It holds no rule; it only turns the result into `201`.
4. Service: `scheduleSession` in `src/services/sessionService.js` validates the input (`422`), locks the group row in a transaction, checks the caller owns the group (`ForbiddenError`, `403`), and applies the business rule `findClash` (`SessionClashError`, `409`).
5. Data: `src/data/groupData.js` (`findGroup ... FOR UPDATE`) and `src/data/sessionData.js` (`findSessionsForGroup`, `insertSession`) are the only files with SQL. They run through `src/data/database.js`, which wraps `pg` (Neon) or PGlite (tests).
6. Back to the client: the service returns a plain session object (`id, group_id, title, starts_at` as ISO text, `duration_minutes, place, created_by`). Service errors carry their status code, and `src/app.js` turns them into `{"error": "<one sentence>"}`; anything unexpected is logged with its stack trace and answered with a `500` sentence.

**Browser**
1. View: `src/views/group.html` is the shell; `src/public/group-page.js` renders into it.
2. State: the page keeps `group` and `me` in two variables in `group-page.js`; the list of sessions is re-fetched (`loadSessions`) after every change instead of being patched locally.
3. REST call: `request()` in `src/public/api.js` is the only function that calls `fetch`; it turns network failures and non-2xx answers into readable `Error` messages and sends a `401` back to `/login`.

**MCP**: `mcp-server/server.js` enters at the service layer. `join_study_group` calls the same `joinMembership` the route `POST /api/groups/:id/membership` calls, so the capacity rule and its message are identical, and the server has no SQL of its own.

**Where the code does not match the layering**: the transaction boundary (`db.transaction`) and the row lock live in the services (`joinMembership`, `scheduleSession`), so the service layer knows that a database with transactions exists. I left it there because the lock is part of the rule (it is what stops two requests both passing the clash check), and the service still writes no SQL itself.

### How each screen is rendered

| Screen | Rendered | Why | While data is on its way |
| --- | --- | --- | --- |
| Sign in (`/login`) | On the server | No data to load, it must work without JavaScript, and the error message after a failed sign-in comes back in the same response | Nothing to wait for; the browser shows the page as soon as it arrives |
| Upcoming sessions (`/sessions`) | In the browser | The same `/api/sessions` feeds this screen and the MCP tool, and a client-side retry button makes the error state recoverable without a reload | Two skeleton cards, and a screen-reader status "Loading your sessions…" |
| Study groups (`/groups`) | In the browser | Joining or creating a group re-renders the two lists in place, with a success message, without a full page reload | Two skeleton cards |
| Group detail (`/groups/:id`) | In the browser | The page changes per user (member, owner, outsider) and after every action; one shell serves all three | A skeleton card, then a "Loading sessions…" line for the session list, which starts only after the group itself has loaded (the waterfall measured in `READINESS.md`) |

## Acceptance criteria
- [AC-1] A signed-in student who opens /sessions sees only future study sessions belonging to groups where they have a row in memberships.

- [AC-2] A signed-in student who joins an open group with free capacity sees themselves in the group member list and gets a new row in memberships; if the group is already full, they see "This group is full" and no row is added to memberships.

- [AC-3] A student who is already a member of a group and submits the join action again receives HTTP 409 and still has only one row in memberships for that group and user.

- [AC-4] A signed-in student who leaves a group they belong to has their row removed from memberships, and that group's sessions no longer appear on /sessions.

- [AC-5] A group owner who edits a group's title or schedules a new session sees the updated title or session in the UI and in the groups or sessions table; a non-owner member calling the edit/schedule endpoint receives HTTP 403 and no row changes.

- [AC-6] A user who signs in with Google using an email address that already has a local password account signs into that existing account without creating a second row in users.

- [AC-7] When the model feature fails (missing API key, timeout, or HTTP 429), the UI shows a non-blocking fallback notice and lets the user enter or save their data manually without crashing.

- [AC-8] Calling the MCP tool to join a full group returns the same refusal message as the REST API and leaves memberships unchanged.

### Slice 1: sign-in and the upcoming sessions list
- [AC-9] An unauthenticated visitor who requests /sessions in the browser is redirected (HTTP 302 to /login), and an unauthenticated request to the sessions API endpoint returns HTTP 401 with no session rows.

- [AC-10] After initializing the seeded student accounts with SEED_STUDENT_PASSWORD (stored only as a bcrypt hash) and signing in as student@example.com, /sessions displays the three seeded sessions for that student's groups, each showing its title, time, place, and group name.

- [AC-11] Deleting one session row directly in the database and reloading /sessions removes that session from the screen.

### Slice 2: Membership Status & Preferences
- [AC-12] A signed-in student who joins an open study group with available capacity gets a row in `memberships` with their user ID, group ID, and default status/preference values, and sees their membership status on `/groups/:id`.
- [AC-13] A signed-in student who is already a member of a group and submits a duplicate join receives HTTP 409, while updating a valid membership preference updates `memberships` without creating duplicate rows.
- [AC-14] An unauthenticated request to read or update membership status/preferences returns HTTP 401; a signed-in non-member or non-owner acting on a restricted membership/owner action receives HTTP 403 and no database row is created or altered.
- [AC-15] A signed-in student who leaves a group has their `memberships` row deleted, and subsequent preference updates for that group are refused with HTTP 403 or 404 without changing the database.

### Slice 3: scheduling sessions without clashes
- [AC-16] A group owner who fills in the session form on `/groups/:id` and presses Save gets HTTP 201, sees the session in the group's list without reloading, a new row appears in `sessions` with `created_by` set to the owner, and every member sees it on `/sessions`.
- [AC-17] An owner who schedules a session whose time overlaps another session of the same group gets HTTP 409 with the message "This time clashes with ..." and no row is added to `sessions`; a session that starts exactly when the other ends is accepted.
- [AC-18] A member who is not the owner and calls `POST /api/groups/:id/sessions` gets HTTP 403, a signed-out request gets HTTP 401, and `sessions` does not change.
- [AC-19] Only the creator of a session can cancel (`DELETE /api/sessions/:id`, 204) or reschedule it (`PATCH /api/sessions/:id`, 200); another signed-in user gets HTTP 403 and a signed-out request HTTP 401, and the row is unchanged.
- [AC-20] Rescheduling a session onto the time of another session of the same group is refused with HTTP 409 and the row keeps its old time.

## Traceability
<!-- Each AC id, and the test that names it. Run: npm test -->
| Criterion | Test |
| --- | --- |
| AC-1 | `test/auth.test.js` "AC-1 /api/sessions shows only future sessions of groups the student belongs to" |
| AC-2 | `test/membership.test.js` "AC-2 and AC-12 joining an open group…", "AC-2 joining a full group is refused…" |
| AC-3 | `test/membership.test.js` "AC-3 and AC-13 a duplicate join…", "AC-3 the join API answers 201, then 409…" |
| AC-4 | `test/membership.test.js` "AC-4 and AC-15 a member who leaves…" |
| AC-5 | `test/membership.test.js` "AC-5 the owner renames a group…", "AC-5 editGroup refuses…"; scheduling in AC-16 to AC-18 |
| AC-6 | `test/auth.test.js` "AC-6 Google sign-in with a verified address…", "AC-6 an unverified Google address…", "AC-6 the Google callback…" |
| AC-7 | `test/studyPlanSuggest.test.js` (all AC-7 tests, with a fake client) |
| AC-8 | `test/mcp.test.js` "AC-8 joining a full group over MCP…" and the other AC-8 tests |
| AC-9 | `test/auth.test.js` "AC-9 a signed-out visitor is redirected…" |
| AC-10 | `test/auth.test.js` "AC-10 signing in with the seeded account…", "AC-10 a wrong password…" |
| AC-11 | `test/auth.test.js` "AC-11 deleting a session row…" |
| AC-12 | `test/membership.test.js` "AC-2 and AC-12…"; `test/app.test.js` "AC-12 every data screen has a loading, an empty, an error and a content state" |
| AC-13 | `test/membership.test.js` "AC-13 updating the preference…", "AC-3 and AC-13…" |
| AC-14 | `test/membership.test.js` "AC-14 membership endpoints answer 401…", "AC-14 only the owner removes members…", "AC-14 a non-owner removing…" |
| AC-15 | `test/membership.test.js` "AC-4 and AC-15…", "AC-15 the owner cannot leave…" |
| AC-16 | `test/sessions.test.js` "AC-16 the owner schedules a session…", "AC-16 scheduling validates…" |
| AC-17 | `test/sessions.test.js` "AC-17 the clash rule…", "AC-17 a session that clashes…", "AC-17 the clash API answers 409…" |
| AC-18 | `test/sessions.test.js` "AC-18 a member who is not the owner gets 403…" |
| AC-19 | `test/sessions.test.js` "AC-19 cancelling…", "AC-19 rescheduling…", "AC-19 cancelSession and listGroupSessions…" |
| AC-20 | `test/sessions.test.js` "AC-20 rescheduling into another session…" |

## Spec vs result
<!-- After the agent builds the slice: which criteria passed, which it missed or reinterpreted, and what you changed in this spec because of it. -->
- AC-9 passed: an unauthenticated request to /sessions returned HTTP 302 to /login, and /api/sessions returned HTTP 401 with no session rows.
- AC-10 missed: the seeded account has no password hash until SEED_STUDENT_PASSWORD is configured, and the authenticated /sessions list is not available to inspect.
- AC-11 missed: deleting seeded session id 1 removed its database row, but /sessions redirected to /login instead of showing the list; the original row was restored afterward.
- Spec change: AC-10 now makes seeded-account password initialization explicit after the check showed the seeded user had no password hash.
- Exercise 3 and 4 follow-up: AC-10 and AC-11 now pass. The list was built (`/sessions` and `/api/sessions`), and AC-10 was reworded to name the three seeded sessions, because the original seed used fixed December dates that had already passed, so a correct implementation showed an empty list. The seed now places sessions relative to the migration time.
- Slice 3 changed the spec: the clash rule needed a session length, which the spec never mentioned, so `duration_minutes` (default 60) was added in `migrations/003_session_scheduling.sql`, and AC-17 now says explicitly that back-to-back sessions are allowed.
