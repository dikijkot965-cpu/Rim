# RIM 4.1.8 — Iteration 207

Date: 2026-12-05

## Presence privacy hardening

- Staged an unapplied SQL change in `supabase/archive/unapplied/` and added `rim_touch_own_presence()`, a parameterless authenticated RPC that derives the account from `auth.uid()`.
- The database, not the browser, chooses `last_seen_at` using `statement_timestamp()`.
- The RPC updates only the caller's own profile and only while `show_online=true`.
- Revokes the authenticated role's direct column-level UPDATE privilege on `profiles.last_seen_at`.
- Updated `OwnPresenceController` to call the RPC; the client no longer supplies a timestamp or user ID.
- Added unit tests for RPC invocation, hidden-document suppression, graceful RPC failure, and SQL privilege/function invariants.
- Fixed chat-runtime auth subscription leaks: voice and own-presence listeners are released with the lifecycle, and pending voice-button refresh callbacks are cancelled during disposal.
- Extended auth-listener cleanup to seven application/composition listeners (E2E runtime, Zladen setup, deep links, directory caches, timeline, chat state and conversation navigation).
- Removed the remaining inline-JavaScript action from the Zladen group picker; opaque group IDs now travel in escaped data attributes and are dispatched through a lifecycle-bound click handler.
- Block-list modal delegation now binds once to its root and is removed when the settings surface is disposed.
- Profile modal handlers are safely rebound across modal replacement and removed on disposal; avatar preview object URLs are revoked when the controller is destroyed.
- Legacy message action and forward-target dialogs no longer interpolate message/conversation IDs into inline JavaScript. A single lifecycle-bound delegated handler dispatches copy, favorite, reply, reaction and forward actions.

## Deployment boundary

- The migration is a new local source file and has **not** been applied to production.
- No production Supabase schema or data was changed.
- Keep `db push` blocked until the live schema is diffed and the migration is reviewed/replayed in a controlled environment.
- Until the migration is applied, the new heartbeat RPC may return a missing-function error. The client fails closed and does not fall back to direct timestamp writes.

## Verification

- Iteration 207 CI is pending at publication time.
- Iteration 206 baseline: 928/928 unit/regression tests, 2/2 Signal relay integration tests, Cloudflare build, architecture/syntax checks, and browser smoke passed.
