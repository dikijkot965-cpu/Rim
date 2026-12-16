# Non-financial engineering cleanup — 2026-12-16

## Scope

This audit excludes Finance, Exchanges, Banks and their database/application modules. Existing authentication, messaging, E2E, channels, groups, Feed, music, RIN and MCP code was not removed or weakened.

## Repository snapshot

- Default branch: `main`.
- Audited main head before this cleanup: `b0afe1ee34161782e80aad2c1757639f84b250bd`.
- Repository tree: 1,620 entries; recursive tree response was not truncated.
- Branch inventory: 98 branch names returned by GitHub branch search, including `main`.
- Pull-request inventory: inspected the available all-state PR search results. The only open PR in the returned set is #88, which is finance-only and excluded. Recent merged non-financial work includes channel, authentication, music privacy, E2E and CI changes.
- Release inventory: latest listed release is `v4.1.8-iteration.239`; package.json is also at `4.1.8-iteration.239`.
- Compared representative non-financial branches against main. Several historical branches are deeply diverged and contain changes already superseded by newer mainline work. No branch was merged or cherry-picked blindly.

## Removed obsolete CI entrypoints

Deleted four historical, manually dispatched build workflows:

- `.github/workflows/iteration-175-build.yml`
- `.github/workflows/iteration-176-build.yml`
- `.github/workflows/iteration-177-build.yml`
- `.github/workflows/iteration-178-build.yml`

Each had only a `workflow_dispatch` trigger and packaged an obsolete fixed iteration number. Their verification/build responsibilities are superseded by `.github/workflows/iteration-180-build.yml`, which is the current mainline pipeline and includes dependency installation, Signal SDK checks, Cloudflare build, required Chromium smoke tests, project/syntax/inline-script checks, the full unit/regression suite, relay integration and guarded release publishing.

Historical release notes and GitHub workflow run history are intentionally retained; they are records, not executable runtime code.

## Legacy runtime — deliberately not mass-deleted

The repository still contains the ordered classic-script compatibility layer under `assets/js/legacy/`. The checked-in legacy inventory documents that these scripts still own runtime globals, auth/bootstrap, chat navigation and fallback behavior. `src/compatibility/legacy-bridge.js` and `src/application/legacy-entrypoint-registry.js` remain active integration boundaries. In particular, legacy script 02 still provides the lexical Supabase client, application state and auth bootstrap consumed by modular code.

The current retirement document places the migration in Stage A (modular ownership/dual binding). Removing the remaining script tags or files before extracting bootstrap state and passing browser smoke tests risks breaking login, conversation open/send, channels and groups. No active legacy script was deleted in this cleanup.

## Script inventory

The nine files under `scripts/` remain referenced by package scripts, the Cloudflare build, or CI workflows. No standalone script was proven unreachable, so none was removed.

## Follow-up candidates (not changed)

1. Complete the documented legacy Stage A → B → C migration with per-entrypoint ownership tests and browser smoke coverage before retiring script tags.
2. Reconcile tracked historical `dist/` and `cloudflare-pages/` snapshots with the existing ignore rules and deployment configuration before removing any tracked generated output.
3. Re-run the current mainline verification pipeline after the cleanup commit; this tool session cannot execute the GitHub Actions workflow itself.

## Additional code-contract hardening

- `createLegacyBridge` now requires the conversation and message state ports actually consumed by modular application surfaces: user, active conversation, conversation list, message list and reply-target setters/getters.
- Missing required ports fail immediately with a named error. This replaces silent no-op defaults for `setActiveConversation` and `setReplyTarget`, and the empty-list fallback for `getConversations`.
- The current `index.html` bootstrap supplies every newly required port. The change does not alter database access, message formats, E2E behavior or persistence.
- Added tests for state forwarding, each missing required port, and retained optional read/notification fallbacks.
- Validation is pending GitHub Actions for the resulting main commit; no local test execution is claimed.
