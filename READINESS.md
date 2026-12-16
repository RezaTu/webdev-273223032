# Readiness report: Study Groups

## 1. Live URL and how to verify it

https://webdev-273223032.onrender.com

- Open `/health`: it answers `{"status":"ok","db":"ok"}` with status 200.
- Sign in as `student@example.com` with the demo password set in Render as `SEED_STUDENT_PASSWORD` (a test account, no real data). `/sessions` lists the seeded sessions, and `/groups/1` lets you schedule one.
- `node checks/ex4.mjs` reads the address from `course.json` and checks `/health` and the page title.

How I checked: the same image ran locally against PostgreSQL 17: `curl -i localhost:3001/health` gave `HTTP/1.1 200 OK` and `{"status":"ok","db":"ok"}`, and signing in as `student2@example.com` returned 303 and `/api/sessions` listed the seeded sessions. On the live site (2026-12-15, 21:45 UTC, from a browser on the deployed origin): `/health` answered 200 `{"status":"ok","db":"ok"}` in 59 ms, so the app reached Neon and the migrations had run; `/` redirected to `/login` with the title "Sign in | Study Groups" over https. Data survives a redeploy: at 21:56 UTC I created the session "Persistence check 2026-12-15" (id 4) as `student@example.com` on the live site; after Render deployed commit `aee9181` into a new container at 21:59 UTC, `/api/sessions` still listed it, so the data lives in Neon, not in the container. I timed a cold start on 2026-12-16 at 01:17 UTC, after the free instance had gone to sleep: the first `/health` request took 12.3 s and answered 200 `{"status":"ok","db":"ok"}`, and Render's log shows a new instance starting at that moment ("Study Groups listening on port 10000" one second after the request, "database ready" 3 s later). The three requests right after it took 50 to 74 ms (§7).

## 2. Environment variables

| Name | What it is for | Where the value comes from | Secret |
|---|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string (required) | Neon dashboard, Connect | yes |
| `SESSION_SECRET` | signs the sign-in cookie, the OAuth state cookie and MCP tokens (required) | generated once with `openssl rand -hex 32` | yes |
| `PORT` | port the app listens on | set by Render; defaults to 3000 locally | no |
| `PUBLIC_BASE_URL` | public address: Google redirect URI, and cookies get `Secure` when it is https | the Render URL | no |
| `SEED_STUDENT_PASSWORD` | password of the two demo accounts, stored only as a bcrypt hash | chosen by me, typed into Render | yes |
| `GOOGLE_CLIENT_ID` | Sign in with Google | Google Cloud console, Google Auth Platform → Clients | no (public in the redirect) |
| `GOOGLE_CLIENT_SECRET` | Sign in with Google, used only on the server | Google Cloud console, Google Auth Platform → Clients (shown once) | yes |
| `GEMINI_API_KEY` | the AI agenda; empty means the fallback | aistudio.google.com | yes |
| `MODEL_NAME` | which Gemini model, default `gemini-3.5-flash-lite` | my choice; not set on Render | no |
| `MCP_TOKEN` | the user the local MCP server acts as | `npm run mcp:token -- <email>` | yes |

How I checked: `SESSION_SECRET= npm start` stops at once with exit code 1 and the last line `missing SESSION_SECRET: see .env.example` (also asserted in `test/app.test.js`); the same happens for `DATABASE_URL`. `.env.example` lists exactly the variables `src/config.js` and the services read, with placeholder values only. Not repeated on Render: removing the secret there signs every user out and needs a new secret typed in by hand. The check above runs the same start-up code that Render runs.

## 3. What happens when things fail

**The database is down.** The app keeps running: `/health` answers `503 {"status":"error","db":"down"}`, every page that needs data answers 503 with "The database is not reachable right now. Please try again in a minute.", and the details go to the log only. If the database is down at start-up, the server still starts and retries the migrations with back-off.
How I checked: ran the container against a local PostgreSQL, then stopped PostgreSQL: `curl -i localhost:3001/health` gave `HTTP/1.1 503 Service Unavailable` and `{"status":"error","db":"down"}`, `/api/sessions` gave 503 with the sentence above, and the log showed `health check: database unreachable: connect ECONNREFUSED 127.0.0.1:5432`. Repeated on 2026-12-15 with the current image and a wrong address, `docker run -p 3001:3000 -e DATABASE_URL=postgresql://user:wrong@localhost:5432/none -e SESSION_SECRET=… myapp`: the container kept running, `/health` gave 503 `{"status":"error","db":"down"}`, `/login` still gave 200, `/api/sessions` gave 401 without a cookie and, signed in, 503 `{"error":"The database is not reachable right now. Please try again in a minute."}`, and the log said `database not ready (connect ECONNREFUSED 127.0.0.1:5432); retrying in 2s` and `GET /api/sessions: database unavailable: connect ECONNREFUSED 127.0.0.1:5432`, with no stack trace in any response.

**A bad deploy, and a rollback.** Render keeps every deploy; Events, then Rollback on the previous one. Auto-Deploy is set to "After CI Checks Pass", so a commit with failing tests is never deployed.
How I checked: pushed `056f179`, which changed the sign-in heading to "Welcome back, study group!", and waited until it was live. In Render, Events, I clicked Rollback on the previous deploy (`aee9181`) and confirmed at 22:05:32 UTC; a script polling `/login` every 2 s saw the old heading "Welcome back" at 22:05:49 UTC, so the rollback took about 16 seconds. The rollback switched Auto-Deploy to Off (Render says so on the confirm screen); I set it back to After CI Checks Pass and reverted the heading in the next commit.

CI is a real gate: commit `582d14d` skipped one service test; the CI coverage job failed with `Error: 99.67% line coverage does not meet threshold of 100%` and `99.28% branch coverage`, and Render's Events show no deploy for that commit. Restoring the test (`aee9181`) turned CI green and Render deployed it.

**A user sends garbage.** Broken JSON gets `400 {"error":"The request body is not valid JSON."}`; a body over 16 KB gets 413; invalid fields get 422 with one sentence naming the field; the stack trace goes to the log (`SyntaxError: Expected ',' or '}' after property value in JSON at position 12`).
How I checked: `curl -i -X POST .../api/groups -H 'content-type: application/json' -d '{"title": 12'` signed in gave 400 and the sentence above (locally, and asserted in `test/app.test.js`, "broken JSON gets 400…"). On the live site, signed out, both the broken body and `{}` got `401 {"error":"Sign in first."}`, because authentication is checked before the body is read; a missing page got a short 404 page and `/api/nothing` got `404 {"error":"Not found"}`, never a 500 or a stack trace. Signed in on the live site, the broken body got `400 {"error":"The request body is not valid JSON."}`.

## 4. Four states of one screen

Screen: Upcoming sessions (`/sessions`), rendered in the browser from `/api/sessions`.

- Loading: two skeleton cards and a screen-reader status "Loading your sessions…", shown immediately.
- Content: one card per session with title, time, length, place and a link to the group.
- Empty: "No upcoming sessions yet", why, and a Browse study groups button.
- Error: "Your sessions could not be loaded", the reason in one sentence, and a Try again button.

How I checked: headless Chrome with the request delayed by 4 s (loading), the seeded account (content), a new account with no groups (empty) and the request aborted as "internet disconnected" (error); screenshots in `docs/ui/`. On the live site (2026-12-16, 00:42 UTC, signed in with Google as a new account with no groups) I held the page's data requests for 6 s, then made them fail in the browser, which is what a very slow or dropped connection does to them: the grey placeholders showed first and then the empty state; with the requests failing, the page said "Your sessions could not be loaded" and "The server could not be reached. Check your connection and try again." with a Try again button; with the connection back, Try again brought the empty state back without a reload (`docs/ui/sessions-loading-live.jpg`, `docs/ui/sessions-error-live.jpg`). DevTools throttling itself was not used.

## 5. Request waterfall

`/sessions` loads: the HTML (1), `styles.css`, `api.js` and `sessions-page.js` in parallel (3), then `/api/sessions` and `/api/me` in parallel, which only start after the scripts have run (2): 6 requests, two rounds after the HTML. `/groups/1` adds a third round: the group's sessions are requested only after `/api/groups/1` has said the user is a member.

How I checked: on the live site, signed in, the browser's Resource Timing entries for `/sessions` (`performance.getEntriesByType`): `styles.css`, `api.js` and `sessions-page.js` all started at 152 ms and finished by 217 ms; `/api/me` and `/api/sessions` started only at 218 ms, after the scripts ran, and finished at 274 and 282 ms. So 6 requests, two rounds after the HTML, done in about 0.3 s on a warm service. These are the timings DevTools draws as its waterfall; I did not repeat it in DevTools with Disable cache, so the three asset times may include the browser cache.

## 6. Security basics checked

- Secrets search: `git log -p | grep -i -E "(secret|password|token|api_key)[a-z_]*[\"']?[[:space:]]*[=:][[:space:]]*[\"']?[A-Za-z0-9_./+-]{16,}"` shows only code and test values (`process.env.SESSION_SECRET`, `'test-only-password'`). Three curl cookie files (`student*.cookies`) had been committed in Exercise 3: they held a `study_session` token signed with a random development secret that expired on 2026-12-15 and is useless; the files are deleted and `*.cookies` is in `.gitignore`. How I checked: ran the command above on the full history and read every match.
- HTTPS everywhere: Render serves only https. Cookies are `HttpOnly` (no JavaScript can read them), `SameSite=Lax` (not sent on cross-site POSTs, which stops most CSRF), `Max-Age=86400`, and `Secure` when `PUBLIC_BASE_URL` is https (never sent over plain http). How I checked: `test/auth.test.js` asserts the flags; on the live site `document.cookie` is empty while signed in, so the session cookie is HttpOnly there too. `Secure` is added when `PUBLIC_BASE_URL` is https, and Render's start-up log prints that address as `https://webdev-273223032.onrender.com`. The live `Set-Cookie` header itself was not captured, because the browser hides it from scripts.
- Every write endpoint refuses a signed-out caller with 401 before the handler runs (one check in `src/app.js` for every route marked `auth: 'api'`), and then the service separately refuses a signed-in caller who is not the owner or creator with 403. How I checked: against the container, student 1 created a session (201), creating an overlapping one gave 409, student 2 (a member, not the owner) scheduling gave 403, student 2 cancelling student 1's session gave 403 ("Only the creator of this session can cancel it."), and the same requests without a cookie gave 401. On the live site, `DELETE /api/sessions/1` without a cookie answered 401, and creating a session that overlaps "Persistence check 2026-12-15" as its owner answered 409 "This time clashes with …". Signed in on the live site as `student2@example.com` (a member of group 1, not its owner) at 22:35 UTC, I tried to act on what `student@example.com` owns: cancelling session 4 got 403 "Only the creator of this session can cancel it.", rescheduling it 403, scheduling a session in group 1 403, renaming group 1 403, and removing the owner 403. Afterwards session 4 still had its old time and group 1 its old title.
- Google sign-in uses `state` and PKCE, and links accounts only on a verified address. How I checked: `test/auth.test.js` (callback with a missing or wrong `state` gives 400; an unverified address is never linked). On the live site (2026-12-15, 23:20 UTC), after `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` were set in Render: `/login` shows Sign in with Google (`docs/ui/login-google-live.jpg`); Google's account chooser opened with `code_challenge_method=S256`, a `state` value and `https://webdev-273223032.onrender.com/auth/google/callback` as the redirect URI, with no `redirect_uri_mismatch`; after choosing a Gmail listed as a test user and pressing Continue, the app landed on `/sessions` as a new account (user id 3) with the empty state. The Google app is in Testing, so only listed test users can sign in. Render's log showed no errors.

## 7. Known gaps, ranked by risk

1. **Sign-in has no rate limit.** `POST /login` accepts wrong passwords as fast as they arrive, and bcrypt cost 12 is the only brake.
   Next step: refuse an address for 15 minutes after 10 failed attempts, with a test.
   How I checked: read `src/routes/auth.js`; nothing counts failures.
2. **The demo accounts share one known password in production.** Anybody told the demo password can act as `student@example.com`.
   Next step: after the defence, clear `SEED_STUDENT_PASSWORD` and set a new password hash, or delete the demo rows.
   How I checked: `configureSeededStudentPassword` in `src/services/authService.js` sets the same hash on both accounts.
3. **No CSRF token.** Writes rely on `SameSite=Lax` plus JSON bodies; an old browser that ignores SameSite could be tricked into a form POST to `/logout` or `/login`.
   Next step: add a per-session CSRF token to the forms.
   How I checked: read the routes; only cookies authenticate requests.
4. **Cold starts.** The free Render service sleeps after 15 minutes and Neon scales to zero, so the first request after a pause is slow.
   How I checked: Render's dashboard warns "Your free instance will spin down with inactivity, which can delay requests by 50 seconds or more". When I timed it on 2026-12-16 at 01:17 UTC, the first `/health` request after the instance had slept took 12.3 s and the next three took 50 to 74 ms (§1).
5. **The MCP server is not deployed.** It runs locally over stdio with a 30-day token; there is no way to revoke a single token except changing `SESSION_SECRET`, which signs everybody out.
   Next step: store token ids in a table so one can be revoked.
   How I checked: `resolveMcpCaller` only verifies the signature and expiry.
6. **No dark mode** (written decision in `docs/UI.md`).

## 8. Model feature

- What leaves the app: only the course code, the group topic or description and the session length, in a prompt to Google's Gemini API (`src/services/studyPlanSuggest.js`). No name, email or user id is sent; the key travels in the `x-goog-api-key` header, not the URL. Only the group owner can trigger a call. How I checked: `test/studyPlanSuggest.test.js` asserts the prompt contains the course and no `@`, and that the key is not in the URL.
- Cost of one call: Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`, the default since Google retired `gemini-2.5-flash` on 2026-12-01) is free of charge on the free tier; the paid tier lists $0.30 per 1M input tokens and $2.50 per 1M output tokens including thinking (ai.google.dev/gemini-api/docs/pricing, read on 2026-12-15). A call is about 150 input tokens and up to about 600 output and thinking tokens: 150 × $0.30/1M + 600 × $2.50/1M ≈ $0.0016, under a fifth of a cent. The free tier charges nothing.
- When the provider is down: no key, a 5-second timeout, HTTP 429 or 5xx, or an answer that is not exactly a title plus three topics all give the same fallback, "AI suggestion unavailable—enter session details manually", and the session form still saves. How I checked: ran the app with no `GEMINI_API_KEY` and pressed Suggest agenda (screenshot `docs/ui/model-failed.png`); the timeout, 429, 5xx and nonsense answers are tested with a fake client. On the live site (2026-12-15, 22:41 UTC), with no key value reaching the app, Suggest agenda as `student2@example.com` on their own group answered 200 with the fallback in 61 ms, and Render's log showed no model call. With the key set in Render (23:18 UTC), the same request answered 200 in 777 ms with a title and three topics, and the group page showed them under the "AI suggestion" badge (`docs/ui/model-live-suggestion.jpg`).

## 9. MCP

- Tools: `find_lecture` and `list_lectures` (Exercise 1, local file), and the project tools `list_open_groups`, `my_upcoming_sessions` and `join_study_group`, which call the same service functions as the HTTP routes (`listGroupsForStudent`, `getMyUpcomingSessions`, `joinMembership`), so a full group gives the same "This group is full" over MCP as over the API.
- Who may call them: whoever holds an `MCP_TOKEN`. The token is `<userId>.<expiry>.<HMAC>` signed with `SESSION_SECRET`, valid 30 days, created with `npm run mcp:token -- <email>`. It grants exactly what that one user may do through the API: see open groups, see their own sessions, join a group as themselves. A missing, forged or expired token is refused before any service runs.
- Not deployed, on purpose: the server speaks stdio, so it runs next to the agent (Gemini CLI starts it from `.gemini/settings.json`) and connects to the same Neon database with `DATABASE_URL`. Putting it on the internet would need an HTTP transport and token revocation (gap 5) first.

How I checked: `test/mcp.test.js` (tools act as the token's user; a forged token is refused with no service call; a full group gives the API's message and no row), and `node mcp-server/check.mjs -- npm run --silent mcp` passes 12/12.
