# RIM 4.1.8 — Iteration 204 (2026-12-04)

## Release pipeline reliability

- Release publishing now derives the iteration directly from the package version in the same workflow step that selects release notes. This removes reliance on a cross-step environment variable that was absent in the failed run.
- Added regression coverage for iteration parsing and fail-closed behavior when release notes are missing or ambiguous.

## Source archive protection

- ZIP packaging excludes local Cloudflare `.dev.vars` files and Wrangler/Worker state directories.
- The workflow inspects the finished archive and blocks release publication if local environment files or local worker state are present.
- Existing exclusions for Git metadata, dependencies and .env files remain in place.

## E2E local identity-vault integrity

- Existing device identities are now validated for required key material, device identity, signed-prekey structure and unique one-time-prekey IDs.
- Incomplete or inconsistent records fail closed with a recovery-oriented error instead of being treated as usable identities.
- Added regression tests for missing device/prekey metadata and duplicate one-time-prekey identifiers.
- The Signal protocol implementation and wire format are unchanged.

## Registration flow reliability

- Supabase sign-up requests now use the same bounded timeout policy as password sign-in.
- Thrown network failures are returned as structured errors and logged; the submit button is always released.
- When Supabase creates an account but app bootstrap fails, the UI reports those as separate outcomes instead of implying that account creation failed.
- Email-confirmation success feedback is retained after the controller returns to login mode.
- Added regression tests for rejected requests, timeout handling, and the post-creation bootstrap path.

## Scope and verification

- Package, lockfile, module map, visible build marker and cache-busting asset version are synchronized to Iteration 204.
- No production SQL, authentication protocol, Signal message format, or E2E cryptographic behavior was changed.
- CI verification, required browser smoke tests, full regression tests, relay tests, ZIP integrity and release publication are required before calling the iteration complete.

## Composer reliability follow-up

- Cancelling the feed composer preserves the text/topic draft and removes stale placeholders for local files that are discarded.
- The five-file attachment limit is now enforced during selection instead of only at publication time.


## Group and channel mutation reliability

- Group and channel command services now separate successful server-side mutations from optional UI refresh work.
- A committed join, leave, membership change, moderation action, settings update, avatar change, or invite operation is no longer reported as failed merely because a follow-up refresh or local state callback throws.
- Refresh failures are logged with operation context while the original successful mutation result is preserved, preventing misleading failure states and unnecessary duplicate retries.
- Added regression tests for failed group and channel refreshes after persistence, including local state callback failures.
- Synchronized tracked source mirrors and SHA-256 manifest entries. No production SQL, authentication protocol, Signal message format, or E2E cryptographic behavior was changed.
