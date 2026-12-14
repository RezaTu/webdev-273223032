[1mdiff --git a/AGENTS.md b/AGENTS.md[m
[1mindex 14b884b..c1c9da5 100644[m
[1m--- a/AGENTS.md[m
[1m+++ b/AGENTS.md[m
[36m@@ -59,6 +59,7 @@[m [mthat talks to the database directly is a second, unguarded way into your data: n[m
 - adding, renaming or removing an MCP tool[m
 - changing a coverage threshold[m
 - sending user data to a third-party model[m
[32m+[m[32m- altering `memberships` constraints, capacity rules, or seeded user/group data[m
 [m
 ## Never[m
 - commit secrets, passwords, API keys or an OAuth client secret[m
[1mdiff --git a/AGENT_LOG.md b/AGENT_LOG.md[m
[1mindex 4c677af..21800f1 100644[m
[1m--- a/AGENT_LOG.md[m
[1m+++ b/AGENT_LOG.md[m
[36m@@ -19,3 +19,42 @@[m [mOne entry per agent session, newest at the bottom. Be honest: what went wrong is[m
 - Checkpoints: Added the SQLite seed migration and local sign-in with bcrypt verification and HTTP-only signed cookies; `npm test` passed 4 tests; AC-9 returned 302 and 401 as specified.[m
 - Went wrong: `npm start` was initially missing and `/` returned 404; the seeded account has no password hash until `SEED_STUDENT_PASSWORD` is configured; the sessions list remains unimplemented, so AC-10 and AC-11 were missed.[m
 - Changed by hand: Added the `/` to `/login` redirect and updated AC-10 plus Spec vs result in `SPEC.md` based on the observed seed setup and missing list screen.[m
[32m+[m
[32m+[m[32m## 2026-12-14 · 2nd Excercise start[m
[32m+[m[32m- Goal: Start the work and tracking for the second exercise.[m
[32m+[m[32m- Delegated: None.[m
[32m+[m[32m- Checkpoints: Reviewed the repository instructions and the existing agent log; confirmed the worktree has no pending implementation changes.[m
[32m+[m[32m- Went wrong: None recorded during this logging update.[m
[32m+[m[32m- Changed by hand: No application files changed.[m
[32m+[m
[32m+[m[32m## Achieved[m
[32m+[m[32m- Goal: Record the end boundary for the second exercise without changing existing implementation or historical log entries.[m
[32m+[m[32m- Delegated: None.[m
[32m+[m[32m- Checkpoints: Added both Exercise 2 boundary titles to `AGENT_LOG.md` while preserving all prior content.[m
[32m+[m[32m- Went wrong: None.[m
[32m+[m[32m- Changed by hand: Added the new Exercise 2 start and end entries to `AGENT_LOG.md`.[m
[32m+[m[32m## 2026-12-14 · 2nd Excercise End[m
[32m+[m
[32m+[m[32m## 2026-12-14 · Exercise 3 plan and Slice 2 setup[m
[32m+[m[32m- Goal: Plan and build Slice 2 (Membership Status & Preferences) end-to-end with tests and atomic commits.[m
[32m+[m[32m- Delegated: Agent works alone within one approved plan step at a time, writing code and tests under src/, migrations/, and test/ following AGENTS.md.[m
[32m+[m[32m- Checkpoints: Reviewed plan before any code; `npm test` green before every commit; `git diff --staged` inspected before every commit; permission prompt required for every item in "Always ask before" (allow once only).[m
[32m+[m[32m- Went wrong:[m
[32m+[m[32m- Changed by hand:[m
[32m+[m
[32m+[m[32m## 2026-12-14 · Exercise 3 plan and Slice 2 setup[m
[32m+[m[32m- Goal: Review and approve a step-by-step plan for Slice 2 (Membership Status & Preferences) before writing any code.[m
[32m+[m[32m- Delegated: Agent works alone within one approved plan step at a time across src/, migrations/, and test/ following AGENTS.md.[m
[32m+[m[32m- Checkpoints: Reviewed plan before any code; `npm test` green before every commit; `git diff --staged` inspected before every commit; permission prompt required for every item in "Always ask before" (allow once only).[m
[32m+[m[32m- Plan:[m
[32m+[m[32m  1. Migration only: `migrations/002_membership_status_preferences.sql` adding `muted INTEGER NOT NULL DEFAULT 0` constrained to 0 or 1, with migration test and commit.[m
[32m+[m[32m  2. Membership data access: `src/data/membershipData.js` with SQL operations only, data tests, and commit.[m
[32m+[m[32m  3. Join rule and endpoint: `src/services/membershipService.js` join rule + `POST /api/groups/:id/membership` (200, 400, 401, 404, 409), AC-12/AC-13 tests, and commit.[m
[32m+[m[32m  4. Read membership status: `GET /api/groups/:id/membership` and `GET /groups/:id` (200, 401/302, 404) showing membership and `muted` (0 or 1), AC-12 tests, and commit.[m
[32m+[m[32m  5. Preference update: `PATCH /api/groups/:id/membership/preferences` with `{ "muted": 0 | 1 }` (200, 400, 401, 403, 404), AC-13/AC-14 tests, and commit.[m
[32m+[m[32m  6. Leave action: `DELETE /api/groups/:id/membership` (200, 401, 404, 409) for regular members only, AC-15 tests, and commit.[m
[32m+[m[32m  7. Owner removal: `DELETE /api/groups/:id/members/:userId` (200, 401, 403, 404, 409) with service-layer authorization, AC-14/AC-15 tests, and commit.[m
[32m+[m[32m  8. UI integration: `src/views/group.html` and `src/public/styles.css` with authorized controls, `muted` 0/1 consistency, loading/populated/empty/error/success states, UI tests, and commit.[m
[32m+[m[32m- Changed in review: Split the plan into 8 small steps so each layer and action can be tested and committed independently; standardized on `muted` (0 or 1) across schema, API, and UI; clarified `401` (unauthenticated) vs. `403` (forbidden) and kept domain rules in `membershipService.js` and SQL in `membershipData.js` with no extra packages or non-goal features.[m
[32m+[m[32m- Went wrong:[m
[32m+[m[32m- Changed by hand:[m
[1mdiff --git a/SPEC.md b/SPEC.md[m
[1mindex 8315e46..5a444c6 100644[m
[1m--- a/SPEC.md[m
[1m+++ b/SPEC.md[m
[36m@@ -87,11 +87,18 @@[m [mThe 4-state UI checklist lives in docs/UI.md[m
 [m
 [AC-11] Deleting one session row directly in the database and reloading /sessions removes that session from the screen.[m
 [m
[32m+[m[32m### Slice 2: Membership Status & Preferences[m
[32m+[m[32m- [AC-12] A signed-in student who joins an open study group with available capacity gets a row in `memberships` with their user ID, group ID, and default status/preference values, and sees their membership status on `/groups/:id`.[m
[32m+[m[32m- [AC-13] A signed-in student who is already a member of a group and submits a duplicate join receives HTTP 409, while updating a valid membership preference updates `memberships` without creating duplicate rows.[m
[32m+[m[32m- [AC-14] An unauthenticated request to read or update membership status/preferences returns HTTP 401; a signed-in non-member or non-owner acting on a restricted membership/owner action receives HTTP 403 and no database row is created or altered.[m
[32m+[m[32m- [AC-15] A signed-in student who leaves a group has their `memberships` row deleted, and subsequent preference updates for that group are refused with HTTP 403 or 404 without changing the database.[m
[32m+[m
 ## Traceability[m
 <!-- Filled in from Exercise 3 onward: each AC id, and the test that names it. -->[m
[31m-| Criterion | Test |[m
[31m-| --- | --- |[m
[31m-| AC-1 |  |[m
[32m+[m[32m| AC-12 |  |[m
[32m+[m[32m| AC-13 |  |[m
[32m+[m[32m| AC-14 |  |[m
[32m+[m[32m| AC-15 |  |[m
 [m
 ## Spec vs result[m
 <!-- After the agent builds the slice: which criteria passed, which it missed or reinterpreted, and what you changed in this spec because of it. -->[m
