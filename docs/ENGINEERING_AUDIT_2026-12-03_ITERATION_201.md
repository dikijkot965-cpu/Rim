# RIM Engineering Audit — Iteration 201

Date: 2026-12-03  
Base commit: `39067b2aa14e296dbde0f903dae524fb091b12ba`  
Target version: `4.1.8-iteration.201`

## Scope

This iteration is a focused engineering-hardening change based on repository inspection. It does not claim a full manual review of every source line or a live production security assessment.

## Confirmed repository facts

- The repository contains a Playwright configuration and `tests/e2e/smoke.spec.mjs`.
- The browser runner supports a strict `--required` mode, but the primary build workflow previously did not install Playwright or invoke that mode.
- The existing build workflow ran the optional/default E2E command path only indirectly through verification, allowing an explicit skip when Playwright was absent.
- The root package manifest pins `@open-e2ee/signal-protocol-sdk` to `14.7.0`.
- Project checks already validated migration filename uniqueness, migration-ledger reconciliation, module-map coverage, dependency boundaries, local HTML assets and dynamic-code restrictions, but did not compare the package manifest against the root lockfile metadata and direct dependency declarations.
- The current documentation contains historical status snapshots that do not consistently identify the latest package version.

## Changes in Iteration 201

1. Pin the build runner to Ubuntu 24.04. The first CI attempt exposed that Playwright 1.56.1 cannot install Chromium system dependencies on the then-default Ubuntu 26.04 runner.
2. Make browser smoke tests a required build gate. CI installs pinned `@playwright/test@1.56.1`, installs Chromium, and invokes `npm run test:e2e:required` after the Cloudflare browser build.
3. Keep Playwright as CI-only tooling. Installation uses `--no-save --package-lock=false`, leaving the product manifest and lockfile unchanged.
4. Extend `scripts/check-project.mjs` to validate package/lockfile name and version agreement, root dependency declarations, and the exact Signal SDK pin.
5. Synchronize package, lockfile and module-map version metadata.
6. Update release notes, README, current status, build information and handoff documentation.

7. Update the visible HTML build marker and asset cache-busting token. The first CI run caught that the application still displayed Iteration 200 despite package metadata being advanced.

8. Browser execution exposed a malformed regex in the inline Feed media URL validator. Corrected the escaped slashes and strengthened the smoke test to retain exception stacks and fail on any uncaught browser error.

9. Added a dedicated inline-script parser check to `npm run verify` and the main build workflow. This directly covers the HTML-embedded JavaScript syntax class that the original `.js`-only syntax scan missed.

10. Fixed the repeated voice-button `insertBefore` exception. The fallback now defers to the modular mic control and uses a valid direct-child insertion anchor; a regression test covers nested textarea markup.

## Safety boundaries

- No SQL migration was added or modified.
- No production Supabase command was run.
- No Signal protocol, key derivation, key storage, relay payload or ciphertext behavior was modified.
- No E2E capability is newly claimed for voice, channel attachments or local message-store encryption at rest.
- The historical migration reconciliation warning remains: production has 127 applied migration versions, while 54 historical SQL sources are still absent from the executable local migration directory. Do not run `supabase db push` until the history and live schema are independently reconciled.

## Verification status

Before the Iteration 201 commit is run through GitHub Actions, the changes are statically reviewed for consistency. The actual browser, unit, relay, build and release results must be taken from the new workflow run. No passing result is pre-claimed.
