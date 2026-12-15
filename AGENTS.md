# Instructions for the agent

Read this file at the start of every session. Keep it short and correct; update it when the project changes.

## Project
Study Groups lets students create and join course study groups, view upcoming study sessions for groups they belong to, and lets group owners edit group details and schedule sessions that never clash. Node 22 (no framework) + PostgreSQL (Neon), plain HTML/CSS/JS.
See `SPEC.md` for goals, non-goals and acceptance criteria.

## Commands
<!-- How to install, run, test. Keep these exact and working. -->
- Install: `npm install`
- Configure: `cp .env.example .env`, then fill in `DATABASE_URL` and `SESSION_SECRET` (`npm start` reads `.env`)
- Run: `npm start` (applies pending migrations at start-up, listens on `PORT`, default 3000)
- Migrate: `npm run migrate`
- Test: `npm test` (in-memory PostgreSQL via PGlite, no database needed)
- Coverage: `npm run coverage` (gates: 100% of `src/services`, 80% of `src`)
- MCP server: `npm run --silent mcp`
- MCP token: `npm run mcp:token -- student@example.com`
- Docker: `docker build -t myapp .` then `docker run --rm -p 3000:3000 --env-file .env myapp`

## Conventions
- Keep HTTP routes in `src/routes/`, domain and authorization logic in `src/services/`, and database queries in `src/data/` (no SQL in routes, services or UI files). Browser code lives in `src/public/`, HTML shells in `src/views/`.
- Put every schema change in a new numbered file in `migrations/` and never edit a migration that has already run.

## Layers
- Routes: `src/app.js` (route table, authentication, error handling), `src/routes/*.js`
- Services: `src/services/*.js` (errors in `src/services/errors.js`)
- Data access: `src/data/*.js`, over `src/data/database.js`
- Database: PostgreSQL, schema in `migrations/`
Requests arrive two ways and both end in the same place:

- HTTP route handler → service → data access → database
- MCP tool → **the same service** → data access → database

A route handler reads the request and turns a result into a status code. A service holds the
rules and knows nothing about HTTP or about MCP. Only the data layer writes SQL. An MCP tool
that talks to the database directly is a second, unguarded way into your data: never add one.

## The model feature
- The provider (Gemini, `GEMINI_API_KEY`, `MODEL_NAME`) is named in exactly one file: `src/services/studyPlanSuggest.js`.
- The key comes from an environment variable and is never committed or logged.
- Every call has a timeout and a deterministic fallback, so the app still works when the provider is down or rate-limited.
- The model's output is re-checked against real data before anything is saved or shown.
- Tests never call the provider: they pass in a fake client.

## The MCP server
- Authenticates with `MCP_TOKEN`, a session token signed with `SESSION_SECRET` (`npm run mcp:token`).
- Lives in `mcp-server/`, grew out of Exercise 1.
- Every tool calls a service function; none touches the data layer or the database directly.
- It carries a user, and enforces exactly the same authorization rules as the HTTP API.
- Adding a tool means adding a row to the table in `SPEC.md` too.

## Tests and coverage
- Every acceptance criterion in `SPEC.md` has an id like `AC-3`, and a test whose title contains that id.
- The coverage gate runs in CI: 100% of the service layer, 80% overall.
- A test is evidence. Changing a test so the code passes destroys the evidence.

## Always ask before
- deleting files or folders
- editing a migration that has already run
- installing or removing dependencies
- pushing, tagging or changing CI
- anything that touches secrets or `.env`
- changing an authentication or authorization rule
- adding, renaming or removing an MCP tool
- changing a coverage threshold
- sending user data to a third-party model
- altering `memberships` constraints, capacity rules, or seeded user/group data

## Never
- commit secrets, passwords, API keys or an OAuth client secret
- weaken or delete a test to make it pass
- lower a coverage threshold or switch off a CI job to make the build green
- add an MCP tool that reaches past the service layer
- log a prompt that contains somebody's personal data
