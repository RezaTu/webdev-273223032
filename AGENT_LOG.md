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
