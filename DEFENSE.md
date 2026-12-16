# Defence notes

## What it does

Study Groups helps students at my university study together. A student signs in, joins a study group for one of their courses (open groups have a fixed number of places), and sees the upcoming study sessions of all their groups on one page. The owner of a group can rename it and schedule sessions, and the app never lets two sessions of the same group overlap.

Demo, in this order: sign in as student@example.com on https://webdev-273223032.onrender.com, open **Upcoming sessions**, join a group, then as the owner schedule a session, try one that clashes, and press **Suggest agenda** to show the AI feature.

## The three files I will open

1. `src/services/sessionService.js`, because it shows a rule being enforced. `findClash` treats a session as the span from its start to start plus duration, so two sessions clash only if their spans overlap, and a session that starts exactly when another ends is allowed. `scheduleSession` runs the check and the insert in one transaction, so two owners pressing Save at the same moment cannot both create overlapping sessions.
2. `src/services/membershipService.js`, because it shows the boundary between layers. `joinMembership` holds the capacity rule ("This group is full") and counts members inside a transaction, but it contains no SQL and knows nothing about HTTP: it calls functions from `src/data/`, and the route in `src/routes/` only turns its result into a status code. The MCP tool `join_study_group` calls this same function, so it obeys the same rule.
3. `src/services/studyPlanSuggest.js`, because it is the only file that talks to the AI model, and it shows how I keep a model from breaking the app: a 5 second timeout, a fallback when anything goes wrong, and a check of the answer before the user sees it.

## Decisions I can defend

### Stack
I used Node 22 with the built-in `node:http` module, no framework, PostgreSQL on Neon, plain HTML, CSS and JavaScript, and Render for hosting. I rejected Express because the app has few routes and without a framework I can see and explain every step of a request myself. If the app grew to many routes or needed middleware like file uploads, I would switch to a framework.

### Where the rules live
All rules live in `src/services/`. Routes only read the request and turn a result into a status code, and only `src/data/` writes SQL. I rejected putting checks in the routes because the MCP server would then need its own copy of every rule, and the two copies would drift apart. A rule that had to be enforced by the database itself (like one membership per student and group) is also a unique constraint in the migration.

### Authentication and authorization
Passwords are stored only as bcrypt hashes (cost 12). After sign-in the browser gets an HttpOnly, SameSite=Lax cookie, Secure on Render, holding a signed token: user id, expiry and an HMAC signed with `SESSION_SECRET`. Sign in with Google uses the authorization-code flow with `state` and PKCE, and a Google account is linked to an existing account only when Google says the e-mail is verified. Authorization is checked in the services: only the group's owner may edit it or schedule its sessions, only the person who created a session may move or cancel it, and anyone else gets 403. I chose signed tokens over a sessions table because they need no database lookup; the cost is that I cannot revoke a single token, which is in my gaps below.

### The model, and why that one
I use Gemini `gemini-3.5-flash-lite`. When an owner presses **Suggest agenda**, it receives the course name, the group's topic and the session length, and returns a title and three topics that fill the form for the owner to edit. It never receives passwords, e-mails or anything about other students. I chose a small, cheap and fast model because the task is short and the free tier is enough; I started with Gemini 2.5 Flash and moved when Google retired it on 1 December 2026. If the key is missing, the call takes more than 5 seconds, the API answers 429 or 5xx, or the answer is not the JSON I asked for, the form stays empty with a visible notice and the owner types the session by hand. Nothing is saved until the owner presses Save.

### What the MCP server exposes, and what it deliberately does not
It exposes five tools: `find_lecture` and `list_lectures` from Exercise 1, plus `list_open_groups`, `my_upcoming_sessions` and `join_study_group`. Each project tool calls the same service function as the HTTP API, so it follows the same rules. It acts as one user, identified by a token from `npm run mcp:token`, valid for 30 days. It deliberately does not expose editing, deleting or scheduling: an AI agent should be able to read my data and join a group, but not change or remove other people's work.

### The database shape
Four tables: `users`, `groups` (with an owner and a capacity), `memberships` (one row per student and group, unique on the pair) and `sessions` (with `created_by` and a duration). Every schema change is a new numbered file in `migrations/`, and I never edit a migration that has already run, because the live database would no longer match the files.

## How I know it works

- **Tests:** `npm test` runs 70 tests, all passing on 2026-12-16. They use PGlite, real PostgreSQL in memory, so they need no database. Every acceptance criterion AC-1 to AC-20 in `SPEC.md` has a test whose title contains its id; the Traceability table in `SPEC.md` lists them.
- **Coverage:** `npm run coverage` shows 100% of `src/services` and 94.74% of lines overall. CI fails below 100% and 80%. Coverage only tells me which lines ran, not that the assertions are right, which is why each test checks the database rows as well as the status code.
- **By hand on the live site** (`READINESS.md`): another user's edit and delete requests get 403, data survives a redeploy, a rollback took about 16 seconds, and the first request after the free instance sleeps took 12.3 seconds, then 50 to 74 ms.

## What is wrong with it

Ranked by risk, from `READINESS.md`:

1. **Sign-in has no rate limit.** Someone can guess passwords as fast as the server answers; bcrypt is the only brake. Next step: lock an address for 15 minutes after 10 failed attempts.
2. **The demo accounts share one known password.** After the defence I will reset it or delete the demo accounts.
3. **No CSRF token.** I rely on SameSite=Lax cookies and JSON-only request bodies, which modern browsers respect, but an old browser could be tricked into a form POST.
4. **Cold starts.** The free Render instance sleeps after 15 minutes, so the first visitor waits about 12 seconds.
5. **MCP tokens cannot be revoked one by one.** The only way is to change `SESSION_SECRET`, which signs everybody out.
6. **No dark mode.** This was a written decision in `docs/UI.md`.

## The thing in this repository I did not write and cannot explain

For me this is the Google sign-in code in `src/services/authService.js`, the part that handles `state` and PKCE.

What I can explain: when a student presses **Sign in with Google**, my server makes two random values. One is `state`, which goes to Google and comes back in the callback, so my server can check that the callback belongs to a sign-in it started and not one an attacker sent. The other is the PKCE `code_verifier`, which stays with my server; Google only gets its SHA-256 hash. When Google sends back a code, my server must show the original verifier to trade the code for the user's identity, so a stolen code is useless on its own. Both values travel between the redirect and the callback in a short-lived cookie signed with `SESSION_SECRET`, so nobody can change them on the way.

What I cannot explain yet: the exact lines that build the hash and encode it as base64url, and why each parameter in the request to Google's token endpoint is needed. An agent wrote those lines and the tests prove they work, but I could not write them again from memory.

What I am doing about it: before the defence I will go through that function line by line alongside Google's OAuth documentation, so that I understand each step and can explain it myself.
