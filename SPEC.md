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
- Passwords are stored only as a bcrypt hash, never as readable text.

- Every authenticated endpoint rejects unauthenticated requests with HTTP 401 (or redirects browser pages to /login).
## The model feature
<!-- Which model, which modality, and what it does for a user.
     Name three things or the check fails: the input it receives, the output it produces,
     and what happens when the model is slow, rate-limited or wrong. -->
- Model: Gemini 2.5 Flash, text generation, called only from src/services/studyPlanSuggest.js.
- Input: The course name, group topic/description, and session duration entered by a group owner—never user passwords, emails, or personal student data.
- Output: A suggested session agenda (title and 3 short study topics) pre-filled into the session creation form for the owner to edit before saving.
- When it fails: If GEMINI_API_KEY is missing, the request times out after 5 seconds, or the API returns HTTP 429/5xx, the form fields stay empty with a visible message ("AI suggestion unavailable—enter session details manually"). Nothing is ever saved to sessions unless the owner clicks Save.


## Auth
- Local: Email and password stored in users with a bcrypt password hash (password_hash), authenticated via HTTP-only session cookies.

- Provider: Sign in with Google using the server-side OAuth 2.0 authorization-code flow (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).

- Linking: Matched by Google account ID (google_id) first, then by verified email (email_verified === true) to link an existing password account into one users row. Unverified emails from a provider are rejected and never auto-linked.

## MCP tools
<!-- At least three tools your own MCP server exposes over this project's data.
     Each tool calls the same service functions the HTTP API calls, so the same rules apply.
     A description shorter than 20 characters is not a description. -->
| list_open_groups | Lists open study groups with course code, current member count, and remaining spots available | any authenticated token |
| my_upcoming_sessions | Lists future scheduled study sessions with time and place for all groups the signed-in student belongs to | the token's owner |
| join_study_group | Adds the signed-in student to an open study group, refusing with "This group is full" when no spots remain  | the token's owner |

## UI
- Stack: Server-rendered HTML with plain CSS and minimal vanilla JavaScript (fetch for form submissions and state updates), no heavy frontend framework.

- Screens:

Sign in (/login): Email/password login form and "Sign in with Google" button.

Upcoming sessions (/sessions): Chronological list of future sessions for the student's groups (covering empty, loading, error, and populated states).

Study groups & group detail (/groups and /groups/:id): Browse/join open groups, create a group, and—for the group owner—edit group info and schedule sessions with optional AI agenda suggestion.

The 4-state UI checklist lives in docs/UI.md

## Architecture
One request, `POST /api/groups/:id/membership` (and `PATCH /api/groups/:id/membership/preferences`), through every layer:
1. Route (`src/routes/membership.js` and `src/routes/auth.js`): authenticates the session (`401` when unauthenticated), parses the request, calls `src/services/membershipService.js`, and returns the HTTP response.
2. Service (`src/services/membershipService.js`): enforces membership rules, preferences, leave, and owner removal (`403` when forbidden).
3. Data (`src/data/membershipData.js` and `migrations/002_membership_status_preferences.sql`): executes SQL queries against `memberships` with `muted` (`INTEGER NOT NULL DEFAULT 0`, constrained to `0` or `1`).
4. Browser (`src/views/group.html`): holds UI state and makes the `fetch` / REST calls for `/groups/:id` directly in the page script.

Where this codebase does not match its own layering:
- `src/views/group.html` keeps UI state and REST calls inline instead of separating them into dedicated client modules, which I kept as-is to avoid extra files in Slice 2.

## Acceptance criteria
[AC-1] A signed-in student who opens /sessions sees only future study sessions belonging to groups where they have a row in memberships.

[AC-2] A signed-in student who joins an open group with free capacity sees themselves in the group member list and gets a new row in memberships; if the group is already full, they see "This group is full" and no row is added to memberships.

[AC-3] A student who is already a member of a group and submits the join action again receives HTTP 409 and still has only one row in memberships for that group and user.

[AC-4] A signed-in student who leaves a group they belong to has their row removed from memberships, and that group's sessions no longer appear on /sessions.

[AC-5] A group owner who edits a group's title or schedules a new session sees the updated title or session in the UI and in the groups or sessions table; a non-owner member calling the edit/schedule endpoint receives HTTP 403 and no row changes.

[AC-6] A user who signs in with Google using an email address that already has a local password account signs into that existing account without creating a second row in users.

[AC-7] When the model feature fails (missing API key, timeout, or HTTP 429), the UI shows a non-blocking fallback notice and lets the user enter or save their data manually without crashing.

[AC-8] Calling the MCP tool to join a full group returns the same refusal message as the REST API and leaves memberships unchanged.

### Slice 1: sign-in and <list screen>
[AC-9] An unauthenticated visitor who requests /sessions in the browser is redirected (HTTP 302 to /login), and an unauthenticated request to the sessions API endpoint returns HTTP 401 with no session rows.

[AC-10] After initializing the seeded student account with SEED_STUDENT_PASSWORD (stored only as a bcrypt hash) and signing in, /sessions displays the seeded sessions for that student's groups, each showing its title, time, place, and group name.

[AC-11] Deleting one session row directly in the database and reloading /sessions removes that session from the screen.

### Slice 2: Membership Status & Preferences
- [AC-12] A signed-in student who joins an open study group with available capacity gets a row in `memberships` with their user ID, group ID, and default status/preference values, and sees their membership status on `/groups/:id`.
- [AC-13] A signed-in student who is already a member of a group and submits a duplicate join receives HTTP 409, while updating a valid membership preference updates `memberships` without creating duplicate rows.
- [AC-14] An unauthenticated request to read or update membership status/preferences returns HTTP 401; a signed-in non-member or non-owner acting on a restricted membership/owner action receives HTTP 403 and no database row is created or altered.
- [AC-15] A signed-in student who leaves a group has their `memberships` row deleted, and subsequent preference updates for that group are refused with HTTP 403 or 404 without changing the database.

## Traceability
<!-- Filled in from Exercise 3 onward: each AC id, and the test that names it. -->
| AC-12 |  |
| AC-13 |  |
| AC-14 |  |
| AC-15 |  |

## Spec vs result
<!-- After the agent builds the slice: which criteria passed, which it missed or reinterpreted, and what you changed in this spec because of it. -->
- AC-9 passed: an unauthenticated request to /sessions returned HTTP 302 to /login, and /api/sessions returned HTTP 401 with no session rows.
- AC-10 missed: the seeded account has no password hash until SEED_STUDENT_PASSWORD is configured, and the authenticated /sessions list is not available to inspect.
- AC-11 missed: deleting seeded session id 1 removed its database row, but /sessions redirected to /login instead of showing the list; the original row was restored afterward.
- Spec change: AC-10 now makes seeded-account password initialization explicit after the check showed the seeded user had no password hash.
