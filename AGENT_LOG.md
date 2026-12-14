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