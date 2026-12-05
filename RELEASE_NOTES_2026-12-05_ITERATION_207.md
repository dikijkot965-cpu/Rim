# RIM 4.1.8 — Iteration 207

Date: 2026-12-05

## Presence privacy hardening

- Staged an unapplied SQL change in `supabase/archive/unapplied/` and added `rim_touch_own_presence()`, a parameterless authenticated RPC that derives the account from `auth.uid()`.
- The database, not the browser, chooses `last_seen_at` using `statement_timestamp()`.
- The RPC updates only the caller's own profile and only while `show_online=true`.
- Revokes the authenticated role's direct column-level UPDATE privilege on `profiles.last_seen_at`.
- Updated `OwnPresenceController` to call the RPC without a client timestamp or user ID when the server function exists.
- Because the production migration is not yet installed, a narrow compatibility fallback preserves the previous heartbeat only for PostgREST `PGRST202` / PostgreSQL `42883` missing-function errors. Other RPC failures do not fall back. The fallback emits a one-time warning and should be removed after the migration is applied.
- Added unit tests for RPC invocation, hidden-document suppression, graceful RPC failure, and SQL privilege/function invariants.
- Fixed chat-runtime auth subscription leaks: voice and own-presence listeners are released with the lifecycle, and pending voice-button refresh callbacks are cancelled during disposal.
- Extended auth-listener cleanup to seven application/composition listeners (E2E runtime, Zladen setup, deep links, directory caches, timeline, chat state and conversation navigation).
- Removed the remaining inline-JavaScript action from the Zladen group picker; opaque group IDs now travel in escaped data attributes and are dispatched through a lifecycle-bound click handler.
- Block-list modal delegation now binds once to its root and is removed when the settings surface is disposed.
- Profile modal handlers are safely rebound across modal replacement and removed on disposal; avatar preview object URLs are revoked when the controller is destroyed, and disposed controllers reject new open/save actions.
- Legacy message action and forward-target dialogs no longer interpolate message/conversation IDs into inline JavaScript. A single lifecycle-bound delegated handler dispatches copy, favorite, reply, reaction and forward actions.

## Deployment boundary

- The migration is a new local source file and has **not** been applied to production.
- No production Supabase schema or data was changed.
- Keep `db push` blocked until the live schema is diffed and the migration is reviewed/replayed in a controlled environment.
- Until the migration is applied, the new heartbeat RPC may return a missing-function error. The client fails closed and does not fall back to direct timestamp writes.

## Verification

- **RIM verification workflow:** success — 942/942 unit/regression tests passed, 0 failed; 2/2 Signal relay integration tests passed.
- **Architecture/project check:** success — 133 mapped source modules, 24 legacy scripts, migration inventory and dependency boundaries verified.
- **Syntax check:** success — 428 JavaScript files checked.
- **Build workflow:** success — Cloudflare assets built, pinned Playwright tooling installed, required browser smoke tests passed, generated browser bundle published, source ZIP packaged, and GitHub release published.
- **Pages deployment workflow:** success for the Iteration 207 source commit.
- **Release:** [v4.1.8-iteration.207](https://github.com/dikijkot965-cpu/Rim/releases/tag/v4.1.8-iteration.207). ZIP and SHA-256 sidecar are attached to the release.
- The separate verification workflow does not include Playwright in its dependency set; the build workflow separately installed the pinned Playwright version and passed the required browser smoke suite.

## Supabase production audit

- Read-only audit confirmed 127 applied migrations through Iteration 195; the new presence RPC is not yet installed and direct column-level UPDATE on `profiles.last_seen_at` remains granted.
- Supabase reports leaked-password protection disabled, 67 authenticated-executable `SECURITY DEFINER` functions, 38 duplicate permissive-policy cases, 97 unindexed foreign keys and 143 unused indexes. Catalog review found no `anon` execution for those functions, and all 67 authenticated-executable functions have a textual `auth.uid()` reference and pinned `search_path`; manual semantic review remains necessary.
- No production database or Auth settings were changed. Full findings: [Supabase read-only audit](docs/SUPABASE_READ_ONLY_AUDIT_2026-12-05.md).

## Production migration status

- The presence hardening SQL remains staged under `supabase/archive/unapplied/`.
- It has **not** been applied to the production database. No production schema mutation was performed.
