# RIM 4.1.8 — Iteration 201

Date: 2026-12-03

## Engineering changes

- The main build workflow now installs a pinned Playwright test runner and Chromium, then executes the checked-in browser smoke suite through `npm run test:e2e:required`. Missing Playwright or a failed browser test blocks the build/package/release steps.
- CI installs Playwright with `--no-save --package-lock=false`; it does not alter the application's production dependency manifest or lockfile.
- The build runner is pinned to Ubuntu 24.04 because Playwright 1.56.1 does not support the GitHub-hosted Ubuntu 26.04 image.
- The project integrity check now verifies that `package.json`, the root `package-lock.json` metadata and every declared root dependency agree.
- The integrity check explicitly protects the verified `@open-e2ee/signal-protocol-sdk@14.7.0` pin.
- Package, lockfile and module-map versions are synchronized at `4.1.8-iteration.201`.
- Engineering status and handoff documentation now distinguish verified CI checks from device acceptance and unresolved production work.


- CI caught a stale user-visible build marker during the first Iteration 201 run; the HTML marker and cache-busting asset version are now advanced together to 201.
- The build runner is pinned to Ubuntu 24.04 after Playwright 1.56.1 failed to install Chromium system dependencies on the default Ubuntu 26.04 image.

- Fixed a malformed escaped-slash regular expression in the inline Feed media URL validator. The browser parser had reported `SyntaxError: Invalid regular expression flags`; the corrected expression now matches HTTP(S) and blob URLs.
- Tightened the shell smoke test to fail on every uncaught browser exception and preserve stack traces, rather than filtering only selected error messages.

- Added `npm run check:inline-scripts`: Node's parser now checks executable inline classic scripts in `index.html`, closing the gap that allowed HTML-embedded JavaScript syntax errors to bypass `node --check`. It is included in both `npm run verify` and the main build workflow.


- Fixed the legacy voice-button MutationObserver race: the legacy fallback now respects the modular `#rimVoiceBtn` owner, and both legacy and modular insertion use the direct composer child containing the nested textarea as a valid DOM anchor. Added regression coverage for nested composer markup.

## Verification policy

A green browser smoke suite is evidence of the checked-in browser smoke scenarios only. It is not Android-device acceptance, production two-account E2E, a cryptographic audit, or a load test.

No production SQL, Supabase configuration, Signal protocol, key material or message wire format was changed. The 54 historical production-applied SQL versions that lack executable local migration sources remain an explicit blocker for `supabase db push`.

## Required follow-up

- Run the full GitHub Actions verification/build against this commit.
- Inspect Playwright results and any runtime errors before treating the browser gate as stable.
- Continue recovering and reconciling the historical migration sources without editing applied migration history.
- Perform independent review of Signal local-store encryption, voice E2E, channel-media E2E and production access policies.
- Execute Android acceptance, live two-account delivery tests and staged load tests separately.
