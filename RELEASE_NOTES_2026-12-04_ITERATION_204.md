# RIM 4.1.8 — Iteration 204 (2026-12-04)

## Release pipeline reliability

- Release publishing now derives the iteration directly from the package version in the same workflow step that selects release notes. This removes reliance on a cross-step environment variable that was absent in the failed run.
- Added regression coverage for iteration parsing and fail-closed behavior when release notes are missing or ambiguous.

## Source archive protection

- ZIP packaging excludes local Cloudflare `.dev.vars` files and Wrangler/Worker state directories.
- The workflow inspects the finished archive and blocks release publication if local environment files or local worker state are present.
- Existing exclusions for Git metadata, dependencies and .env files remain in place.

## Scope and verification

- Package, lockfile, module map, visible build marker and cache-busting asset version are synchronized to Iteration 204.
- No production SQL, authentication protocol, Signal message format, or E2E cryptographic behavior was changed.
- CI verification, required browser smoke tests, full regression tests, relay tests, ZIP integrity and release publication are required before calling the iteration complete.

## Composer reliability follow-up

- Cancelling the feed composer preserves the text/topic draft and removes stale placeholders for local files that are discarded.
- The five-file attachment limit is now enforced during selection instead of only at publication time.
