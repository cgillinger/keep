<!-- md optimerad 2026:10:29 -->
# CLAUDE.md

Guidance for Claude Code when working in this repo (kreep — a self-hosted Google
Keep clone: Express + WebSocket + SQLite backend, vanilla-JS frontend).

## Build & test
- `npm test` runs the unit tests and the API integration tests (`node --test`).
  The integration tests in `test/` boot a real `server.js` on a random port with
  a temporary `DATA_DIR`, so they need no setup and leave nothing behind. Keep
  them green, and add a case there for every behaviour change in a route.
- `npm run build` fingerprints `public/app.js`/CSS into `public/dist/` (git-ignored)
  and rewrites `index.html` to point at the hashed bundles. The server prefers
  `public/dist/` when present, so **rebuild after frontend changes** — Docker and
  `start.sh`/`kreep.service` already run the build; a bare `node server.js` does not.
- Frontend translations live in `public/locales/*.json`. All 7 locales must stay
  key-consistent — after adding a key, verify every locale has it.

## Workflow
- Ship every change via branch → PR → remote merge (`gh pr merge --merge
  --delete-branch`) → pull main. No local-only merges, no stale branches.
- Deploy is to the Synology NAS (see the deploy note in Claude's memory), from
  `main` after the PR is merged.

## Dependency / security status (updated 2026-11-26)

The two deferred items from the 2026-07-02 hardening pass are done: `csurf` was
replaced by `csrf-csrf` (double-submit cookie, token not bound to the session id)
and `sqlite3` is on 6.x (an npm `overrides` entry makes `connect-sqlite3` share
it). `jsdom`/`dompurify` were dropped — note text is stored verbatim and escaped
on render — and `nodemon` was replaced by `node --watch`. `body-parser`/`cors` were dropped (`express.json`/`urlencoded` are used). `npm audit`
(2026-11-26): clean. `archiver` is on 8.x (ESM-only, loaded with a dynamic `import()` in
`export-generator.js`; images are streamed into the zip stored, not copied). An npm
`overrides` entry pins `readdir-glob`'s `minimatch` to ^11, because archiver 8 still
pulled in a vulnerable minimatch 10; drop the override once readdir-glob moves on.
Keep the rest clean: run `npm audit` before a release and prefer updating within
semver first.

Other things to know before changing the server:
- `SESSION_SECRET` is resolved in `resolveSessionSecret()`: env value, else a
  generated secret persisted in `DATA_DIR/.session-secret`. Don't reintroduce a
  hard-coded fallback.
- The CSP forbids inline script (`script-src-attr 'none'`). New UI handlers go
  through `data-action`/`data-change`/`data-input` and the dispatch tables at
  the top of `public/app.js`, never `onclick=`.
- Every note has a `version` counter, bumped by the `notes_bump_version` trigger
  on any content write (so new write paths need no code for it). `PUT
  /api/notes/:id` honours `expected_version` (preferred) and the older
  `expected_updated_at`; a 409 carries the current note in `note`. The editor
  never overwrites on a 409: it three-way merges (`public/note-merge.js`, unit
  tests in `test/note-merge.test.js`) and retries. Shared notes autosave while
  open ("LIVE CO-EDITING" in `public/app.js`); presence is the only inbound
  WebSocket message (`{type:'presence', noteId}`). Clients that must overwrite
  omit both expectations.
- `build.js` stamps a build id into `dist/index.html`; open pages compare it with
  `GET /api/version` after every WebSocket reconnect and reload themselves when
  idle ("AUTOMATIC UPDATE" in `public/app.js`). A deploy therefore reaches
  phones without anyone reloading by hand.
- Schema changes go in `database.js` `initialize()` (ordered, awaited before
  `listen`); one-off data repairs are tracked in `schema_meta`.
- Upgrade notes for operators live in README → "Upgrading an existing installation".
