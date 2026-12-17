# Remaining engineering work — 2026-12-17

## Completed boundary: historical legacy script tree

- No direct `<script src="assets/js/legacy/...">` references remain in `index.html`.
- The 24 historical scripts remain in the source repository for regression fixtures and migration archaeology only.
- Cloudflare and Pages build outputs exclude `assets/js/legacy/`; the build fails if the directory leaks into either output.

## Active compatibility work (not complete)

1. Thin `assets/js/rim-runtime-bootstrap.js`: move remaining lexical state, auth/session bootstrap and initialization behind explicit ES-module ports.
2. Continue reducing `src/compatibility/legacy-bridge.js` and `src/application/legacy-entrypoint-registry.js` only after all consumers are migrated and contract tests cover the replacement.
3. Move remaining inline shell/auth/feed behavior from `index.html` into application/composition modules without changing current user flows.
4. Preserve login, direct/group chat open and send, channels, feed, attachments, E2E and Android keyboard behavior with browser smoke tests.

## Independent production gates

- Run authenticated, non-destructive two-account and physical Android acceptance for E2E/device-link and mobile navigation.
- Keep `supabase db push` disabled until full live-schema diff, local migration replay and function/RLS/policy equivalence are verified.
- Keep production load tests isolated from production data; a capacity target is not certified by unit tests or a production connection snapshot.
