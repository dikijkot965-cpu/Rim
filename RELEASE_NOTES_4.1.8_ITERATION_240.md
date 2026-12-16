# RIM 4.1.8 — Iteration 240

Date: 2026-12-16

## Scope

Non-financial maintenance only. Finance, Exchanges and Banks were excluded.

## Changes

- Removed four obsolete, manually dispatched build workflows from Iterations 175–178. The current Iteration 180 pipeline supersedes their build and verification responsibilities.
- Hardened `createLegacyBridge`: conversation list, active conversation, message list and reply-target state ports are required at startup. Missing setters can no longer silently discard state changes.
- Added regression tests for bridge state forwarding and each missing required port.
- Updated the browser smoke harness so its test bootstrap provides the same complete state contract as the real `index.html` bootstrap.
- Preserved the active ordered legacy runtime scripts. No legacy script tag was removed without completing the documented migration and browser characterization.
- Updated package, lockfile, runtime diagnostics, module map, visible build marker and asset cache keys to Iteration 240.

## Compatibility and deployment

- No SQL migration or production database write.
- No change to Signal Protocol, E2E scope policy, relay payloads or authentication protocol.
- No Finance/Exchange/Bank module changes.
- `dist/` and `cloudflare-pages/` remain generated Cloudflare deployment outputs; they were not deleted because deployment configuration still depends on them.

## Validation

The Iteration 240 main-branch GitHub Actions run is authoritative for the release. Do not treat validation as complete until that run reports success.
