# RIM 4.1.8 — Iteration 243

## Release integrity

- Release versions are now unique and immutable. The publishing workflow refuses to overwrite an existing GitHub Release or retarget an existing Git tag.
- Pull requests verify release-tag uniqueness before merge.
- After creating a release, CI fetches the tag and verifies it resolves to the exact source commit that passed build and packaging.
- Added regression coverage for package/lockfile/runtime/build-marker/module-map alignment and immutable release publishing.

## Production readiness

- Added an evidence-based production readiness tracker and a reproducible read-only Supabase SECURITY DEFINER inventory query.
- Recorded the remaining release gates without claiming unverified E2E, Android, Telegram, backup/restore or load-test results.

## Important limitations

This iteration does not certify RIM as generally available. It does not change production database schema, Supabase Auth settings, Edge Functions, secrets or user data. Live multi-device E2E, physical Android, linked Telegram account/channel acceptance, backup restoration and staging load tests remain required before a GA release.
