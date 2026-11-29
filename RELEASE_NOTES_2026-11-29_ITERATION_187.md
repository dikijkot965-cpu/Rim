# RIM 4.1.8 — Iteration 187

Date: 2026-11-29
Target: `main`
Status: published directly to the default branch; final GitHub Actions run is authoritative for verification.

## Engineering changes

### EventBus lifecycle correctness
- Preserve synchronous dispatch semantics: event publishers do not wait for async subscribers.
- Observe returned Promise/thenable rejections and route them to the configured error reporter, avoiding unhandled rejections.
- Remove one-shot subscriptions before invoking their handler, so re-entrant dispatch cannot invoke them twice.
- Make unsubscribe idempotent.
- Guard bucket deletion by identity so an old unsubscribe closure cannot remove a newer bucket created under the same event name.
- Detach AbortSignal listeners during `clear(type)` and `dispose()`.

### Production build integrity
- Missing esbuild is now a hard production build failure.
- The build no longer silently accepts a source-only fallback or leaves a stale browser bundle in place while reporting success.
- Error text explains that the locked dependency must be restored before producing a release artifact.

### Browser E2E semantics
- Optional local Playwright invocation reports an explicit `SKIP` when `@playwright/test` is absent.
- Added `npm run test:e2e:required` for environments where browser E2E execution is mandatory.
- Missing Playwright in required mode is a hard failure, not a false green.

### Release consistency
- Package, lockfile, module map, runtime logger and visible login marker advanced to `4.1.8-iteration.187`.
- CSS and same-origin Supabase bundle cache keys advanced to the matching release marker.
- README, current status, build info and handoff now describe the actual main-branch state.

## Regression coverage
- Async EventBus subscriber rejection.
- Re-entrant one-shot event handler.
- Stale unsubscribe after clearing and recreating a listener bucket.
- Fail-closed Cloudflare build behavior when the bundler is unavailable.

## Scope deliberately unchanged
- No SQL migrations.
- No Supabase Edge Function changes.
- No Signal SDK version, key material, relay protocol, protected-scope policy or ciphertext path changes.
- No changes to the LiteWriter editor or E2E cryptographic behavior.

## Verification notes
- Iteration 186's merge to main was followed by successful RIM verification, source packaging, Cloudflare build and GitHub Pages deployment.
- Iteration 187's final test count and deployment result must be read from the latest GitHub Actions run for the final main commit.
- A Playwright `SKIP` is not a browser E2E pass.
- In-memory relay tests do not prove production two-account Supabase delivery.
- Successful static build does not replace Android real-device acceptance.
