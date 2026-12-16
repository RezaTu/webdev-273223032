# Agent log

One entry per agent session, newest at the bottom. Be honest: what went wrong is the useful part.

<!-- Copy this block for each session:

## YYYY-MM-DD · <short title>
- Goal:
- Delegated:
- Checkpoints:
- Went wrong:
- Changed by hand:

-->

## 2026-12-10 · Slice 1 setup and sign-in
- Goal: Build Slice 1 incrementally, starting with the database and local sign-in, and check its acceptance criteria.
- Delegated: None.
- Checkpoints: Added the SQLite seed migration and local sign-in with bcrypt verification and HTTP-only signed cookies; `npm test` passed 4 tests; AC-9 returned 302 and 401 as specified.
- Went wrong: `npm start` was initially missing and `/` returned 404; the seeded account has no password hash until `SEED_STUDENT_PASSWORD` is configured; the sessions list remains unimplemented, so AC-10 and AC-11 were missed.
- Changed by hand: Added the `/` to `/login` redirect and updated AC-10 plus Spec vs result in `SPEC.md` based on the observed seed setup and missing list screen.

## 2026-12-14 · 2nd Excercise start
- Goal: Start the work and tracking for the second exercise.
- Delegated: None.
- Checkpoints: Reviewed the repository instructions and the existing agent log; confirmed the worktree has no pending implementation changes.
- Went wrong: None recorded during this logging update.
- Changed by hand: No application files changed.

## Achieved
- Goal: Record the end boundary for the second exercise without changing existing implementation or historical log entries.
- Delegated: None.
- Checkpoints: Added both Exercise 2 boundary titles to `AGENT_LOG.md` while preserving all prior content.
- Went wrong: None.
- Changed by hand: Added the new Exercise 2 start and end entries to `AGENT_LOG.md`.
## 2026-12-14 · 2nd Excercise End

## 2026-12-14 · Exercise 3 plan and Slice 2 setup
- Goal: Plan and build Slice 2 (Membership Status & Preferences) end-to-end with tests and atomic commits.
- Delegated: Agent works alone within one approved plan step at a time, writing code and tests under src/, migrations/, and test/ following AGENTS.md.
- Checkpoints: Reviewed plan before any code; `npm test` green before every commit; `git diff --staged` inspected before every commit; permission prompt required for every item in "Always ask before" (allow once only).
- Went wrong:
- Changed by hand:

## 2026-12-14 · Exercise 3 plan and Slice 2 setup
- Goal: Review and approve a step-by-step plan for Slice 2 (Membership Status & Preferences) before writing any code.
- Delegated: Agent works alone within one approved plan step at a time across src/, migrations/, and test/ following AGENTS.md.
- Checkpoints: Reviewed plan before any code; `npm test` green before every commit; `git diff --staged` inspected before every commit; permission prompt required for every item in "Always ask before" (allow once only).
- Plan:
  1. Migration only: `migrations/002_membership_status_preferences.sql` adding `muted INTEGER NOT NULL DEFAULT 0` constrained to 0 or 1, with migration test and commit.
  2. Membership data access: `src/data/membershipData.js` with SQL operations only, data tests, and commit.
  3. Join rule and endpoint: `src/services/membershipService.js` join rule + `POST /api/groups/:id/membership` (200, 400, 401, 404, 409), AC-12/AC-13 tests, and commit.
  4. Read membership status: `GET /api/groups/:id/membership` and `GET /groups/:id` (200, 401/302, 404) showing membership and `muted` (0 or 1), AC-12 tests, and commit.
  5. Preference update: `PATCH /api/groups/:id/membership/preferences` with `{ "muted": 0 | 1 }` (200, 400, 401, 403, 404), AC-13/AC-14 tests, and commit.
  6. Leave action: `DELETE /api/groups/:id/membership` (200, 401, 404, 409) for regular members only, AC-15 tests, and commit.
  7. Owner removal: `DELETE /api/groups/:id/members/:userId` (200, 401, 403, 404, 409) with service-layer authorization, AC-14/AC-15 tests, and commit.
  8. UI integration: `src/views/group.html` and `src/public/styles.css` with authorized controls, `muted` 0/1 consistency, loading/populated/empty/error/success states, UI tests, and commit.
- Changed in review: Split the plan into 8 small steps so each layer and action can be tested and committed independently; standardized on `muted` (0 or 1) across schema, API, and UI; clarified `401` (unauthenticated) vs. `403` (forbidden) and kept domain rules in `membershipService.js` and SQL in `membershipData.js` with no extra packages or non-goal features.
- Went wrong:
- Changed by hand:

## 2026-12-14 18:21 UTC · Testing two session cookie jars
- Goal: Sign in with the seeded account twice and save each session in a separate cookie file.
- Delegated: None.
- Checkpoints: Both sign-in requests returned HTTP 303; the seed contains one user, so both jars belong to the same account.
- Server startup commands (the previous server was stopped with Ctrl+C; password value not recorded):
  - `read -s -p "Seed student password: " SEED_STUDENT_PASSWORD`
  - `printf '\n'`
  - `export SEED_STUDENT_PASSWORD`
  - `npm start`
- Cookie login commands (password value not recorded):
  - `read -s -p "Seed password: " SEED_STUDENT_PASSWORD`
  - `printf '\n'`
  - `curl -sS -o /dev/null -w 'first: HTTP %{http_code}\n' -c student-one.cookies -b student-one.cookies --data-urlencode 'email=student@example.com' --data-urlencode "password=$SEED_STUDENT_PASSWORD" http://localhost:3000/login`
  - `curl -sS -o /dev/null -w 'second: HTTP %{http_code}\n' -c student-two.cookies -b student-two.cookies --data-urlencode 'email=student@example.com' --data-urlencode "password=$SEED_STUDENT_PASSWORD" http://localhost:3000/login`
  - `unset SEED_STUDENT_PASSWORD`
- Went wrong: The seed has only one user, so these are separate sessions for the same user, not two different users.
- Changed by hand: Appended this test record to `AGENT_LOG.md`; no application code changed.

## What the agent did that I did not ask for
These paths appear in the diff, but the plan describes their responsibilities without naming them as files:

src/routes/membership.js — HTTP endpoint handlers.
src/routes/groups.js — serves the group detail page.
src/server.js — registers the new handlers.
test/membership.test.js — holds the planned tests.
All were introduced or changed in bc53208. The diff changes no dependencies or package manifests.

Implementation details beyond the plan’s specifics
Also introduced in bc53208:

The group page loads and displays the group title, course code, and description.
Membership status responses include isOwner; the page uses it to show/hide owner and leave controls.
Owner removal asks for a member’s numeric user ID.
API responses use shapes such as { joined: true }, { muted }, { left: true }, and { removed: true }.
Plan gaps and committed behavior
The plan called for separate test/commit steps, but all nine diff files landed together in bc53208. It also called for migration and data-layer tests; the committed test file has no focused tests for the migration default/constraint or data functions. The planned successful preference-update test is missing too.

In the committed version, the leave handler was nested in the status handler, and the UI control listeners were nested in the Join handler. Both bugs were fixed afterward, but those fixes are uncommitted and therefore not included in git diff 83afb4a HEAD.

Tests added after the initial test was written
The first test was AC-13 duplicate join is refused without adding a duplicate row. These additional tests were included in bc53208:

Join API success and duplicate-join refusal.
AC-14 unauthenticated preference update.
AC-14 non-member preference update.
AC-14 non-owner member removal.
AC-12 loading, empty, and error states.
AC-12 active-member status and owner controls.
Two more tests were added afterward in the worktree, with no commit yet: AC-15 member leave through the API, and AC-12 control-listener initialization. No existing test was edited or removed in those later changes.

## 2026-12-15 · Complete Exercises 3 and 4 with Claude Code
- Goal: audit the repository against Exercises 1 to 4, fix what was broken, build the missing slice 3 feature, and prepare the deployment.
- Autonomy: the agent worked alone in its own copy of the repository and ran every test and check itself; it stopped and asked before pushing to GitHub, and every real secret (the Neon connection string, keys) is typed by me into Render, never into the chat.
- Checkpoints: `npm test` green before every commit; `npm run coverage` (100% services, 80% overall); `node checks/ex2.mjs`, `ex3.mjs`, `ex4.mjs` and `mcp-server/check.mjs`; the Docker image built and run against a real PostgreSQL 17; curl checks of 201/409/403/401; screenshots of the four states in headless Chrome.
- Plan (reviewed before code):
  1. Switch the data layer from SQLite to PostgreSQL (`pg` for Neon, PGlite in memory for tests) and rewrite the migrations in PostgreSQL syntax.
  2. Make every data and service function async; keep all SQL in `src/data/`.
  3. Fix the bugs found in the audit (below).
  4. Slice 3: session scheduling with the clash rule, owner-only scheduling, creator-only cancel/reschedule; migration 003 adds `duration_minutes`, `created_by` and a unique index.
  5. Finish the UI: `/groups` screen, session form and session list on `/groups/:id`, four states on every data screen, sign-out.
  6. Exercise 4: required-variable check at start-up, `/health`, error handler without stack traces, Dockerfile, `.dockerignore`, coverage gate, `READINESS.md`, `docs/UI.md` with screenshots.
- Changed in review: kept the student's membership rules and messages as they were (only made them async), put the capacity check inside a transaction with a row lock instead of a plain check-then-insert, and chose PGlite for tests so the tests run the same PostgreSQL SQL as Neon instead of a SQLite look-alike.
- Went wrong (found in the audit):
  - `npm test` failed: the seeded sessions had fixed dates (15 to 18 December) that had passed, so AC-10 saw only two sessions. The seed now uses dates relative to `now()`.
  - The Google routes were nested inside the `POST /login` branch in `src/routes/auth.js`, so `/auth/google` could never be reached; the redirect URI was also built from `http://localhost`. Rewritten with `state` and PKCE and `PUBLIC_BASE_URL`.
  - The MCP token was a bare user id (`MCP_TOKEN=1` signed in as user 1). It is now an HMAC-signed, expiring token.
  - Three curl cookie files, a stray `git diff` dump (`h`) and two unrelated screenshots were committed; deleted.
  - The session form had no Save button, time or place, so the AI suggestion could never become a session.
  - The Docker build could not reach npm from inside this agent's own sandbox (a TLS-intercepting proxy); the image was verified with a local-only copy of the Dockerfile that trusts that proxy's CA. The committed Dockerfile is unchanged by that and builds normally in CI and on Render.
- Changed by hand: no code. By hand I created the Neon database, typed the connection string, the seed password, the session secret, the Google client secret and the Gemini key into Render myself, accepted Google's and AI Studio's terms, signed in for the live checks, and ran the Gemini CLI experiment in the codespace. At my request the agent also wrote the last open notes from my results and its own checks: the three experiment sentences in `mcp-server/README.md`, this line, and the remaining READINESS notes.
- Optional part, live (2026-12-15, 23:00 to 23:22 UTC): the agent filled in the Google Auth Platform forms in the browser pane (project `study-groups`, audience External in Testing, my Gmail as the only test user, web client with the Render callback as redirect URI). I accepted Google's and AI Studio's terms myself, and copied the client secret and the Gemini key into Render myself; neither passed through the agent. Result: Google sign-in and the AI agenda both work on the live site (READINESS §6 and §8).

## What the agent did that I did not ask for (Exercise 3 feature, slice 3)
- Rewrote every route file into a route table (`src/app.js`, `src/routes/api.js`, `src/routes/pages.js`, `src/routes/health.js`) instead of adding to the old `membership.js` and `groups.js`; the old files are deleted.
- Moved the browser code out of inline `<script>` blocks into `src/public/*.js`, which removed the layering mismatch named in the old architecture note.
- Added a create-group endpoint and form, a member list with remove buttons, and sign-out, which the spec's goals implied but no criterion named.
- Added a second seeded student and a third group so the 403 checks can be done with two different users.
- Added dependencies `pg` and (dev only) `@electric-sql/pglite`.
- Kept: all of it. Removed: nothing yet.

## Exercise 4 · claims about the deployment that proved false
- One: the earlier `READINESS.md` said Auto-Deploy "is set to After CI Checks Pass" as a standing fact. The rollback drill switched it to Off without any change on our side (Render warns about it on the confirm screen), so the claim was only true until the first rollback. It was set back by hand and the report now says so.
- Two: the model feature assumed `gemini-2.5-flash` was still served. Google's deprecations page (read 2026-12-15) says it was retired on 2026-12-01 and its calls now go to `gemini-3.5-flash-lite`. The default now names `gemini-3.5-flash-lite`; `MODEL_NAME` can still pick another model.
- Checked and true: CI red on `582d14d` meant no deploy for that commit (Render Events), and the session created before a redeploy was still there afterwards.

## 2026-12-16 · Gemini CLI: description experiment, run 1 (original description)
- Goal: check that Gemini CLI finds my MCP server and picks `find_lecture` by itself.
- Delegated: answering "What does lecture 7 cover?" with the tools of `my-project`, without naming a tool.
- Checkpoints: trusted the folder, so Gemini CLI reads `.gemini/settings.json`; `/mcp` showed `my-project` ready with 5 tools; Gemini asked to run `find_lecture` and I allowed it once; `/stats model` (USAGE.md, run 1).
- Went wrong: in the codespace, `git pull` first refused because of old uncommitted changes (stashed with `git stash push --include-untracked`), and my first `export GEMINI_API_KEY=` held the placeholder text instead of the key. On Auto, Gemini CLI first tried the Pro models, which the free key has no quota for, so it switched; gemini-3.8-flash answered.
- Changed by hand: nothing.

## 2026-12-16 · Gemini CLI: description experiment, run 2 (vague description)
- Goal: see whether a vague tool description changes which tool the model picks.
- Delegated: the same question, with only the description of `find_lecture` changed to "Lecture tool." in `mcp-server/server.js`.
- Checkpoints: `/mcp desc` showed the new description; Gemini still called `find_lecture(number: 7)`, and my server answered "Lecture 7: Evaluating output. Topics: Non-determinism, false positives, when to trust it"; `/stats model` (USAGE.md, run 2).
- Went wrong: the first try failed with "fetch failed sending request" (a network error before any answer). On the second, the free tier's rate limit for gemini-3.8-flash refused 19 of 20 requests, so the model's final reply after the tool result never arrived; the tool call itself had already happened.
- Changed by hand: I changed the description for the experiment and put it back with `git checkout -- mcp-server/server.js`.

## 2026-12-16 · Exercise 5 pass A and manual review with Claude Code
- Goal: review my colleague's project (howrangx/webdev-273223029 at 6dfd3d8) as an attacker, read-only, and write REVIEW.md.
- Delegated: running the colleague's app on a throwaway copy with its own Postgres container, pass A with the skeptical-reviewer prompt, the four areas agents miss (MCP, authorization on writes, model feature, docs/UI.md), and drafting REVIEW.md.
- Checkpoints: nothing pushed to the colleague's repository and no request sent to their live site; two test accounts on the copy; every row in REVIEW.md has a request, a measured result or a file and line that was opened by hand.
- Went wrong: `docker build` could not download npm packages through the sandbox proxy, so the same code ran with `npm start` against the same database container. Piping MCP calls with stdin closed made every tool fail, which turned out to be a real finding (R16).
- Changed by hand: TODO (Reza): say whether you changed any verdict or severity in REVIEW.md after reading it.

## 2026-12-16 · Exercise 5 pass B with a fresh Claude session
- Goal: a second, independent pass that never saw pass A.
- Delegated: the attacker-view prompt (every HTTP route and MCP tool, who may call it, whose data, ownership check) to a new Claude session on Claude Sonnet 5.5, read-only, answer saved to /tmp/pass-b.md.
- Checkpoints: re-located every cited line by hand; triaged each finding as confirmed, false positive or unsure (REVIEW.md, precision 70%).
- Went wrong: several cited line numbers did not exist (for example googleAuth.js:535 in a 95-line file); the findings themselves were mostly right. Three were false positives (R6, R10, R11).
- Changed by hand: nothing.

## 2026-12-16 · Exercise 5 part B: fixing R1 and R2 with Claude Code
- Goal: fix the two most serious findings from howrangx's review of my project, test first.
- Delegated: reproducing R1 to R6 on a local copy (PGlite), writing a failing test for R1 and R2, committing each test alone, then the fixes, the replies in REVIEW.md and these log rows.
- Checkpoints: each test failed for the reported reason before its fix (R1: another member's address in the response; R2: 200 instead of 401); `git diff test/` showed only added tests; `npm test` 73/73 and `npm run coverage` with no threshold warning; `node checks/ex5.mjs` 16/16. The test commits were pushed alone first so CI went red.
- Went wrong: the first R2 fix left one branch of `endSession` (sign-out with no valid cookie) uncovered, so the service coverage gate failed at 99%; an extra R2 test for that case fixed it. `checks/ex4.mjs` cannot reach the live site from the sandbox, so the live checks were done in a browser.
- Changed by hand: nothing.

