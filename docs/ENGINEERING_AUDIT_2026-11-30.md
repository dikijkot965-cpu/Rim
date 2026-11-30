# RIM engineering audit — 2026-11-30

## Scope and evidence

This audit was performed against the repository's `main` branch and the actual tracked Git tree, not against a generated mock project.

Repository inventory at the start of the audit:
- 1,043 tracked files.
- 130 JavaScript modules under `src/`.
- 226 test files under `tests/`.
- 83 files under `supabase/`.
- 123 documentation files under `docs/`.
- Three generated/static asset trees are present: `assets/`, `dist/`, and `cloudflare-pages/`.
- The pinned Signal SDK archive is retained under `vendor/`.

The review sampled application composition, auth, feed publication, E2E local storage and relay, Supabase repositories, SQL migrations, build scripts, CI workflows, package metadata, and project documentation. This is a source-level audit; it is not a claim that every line, production RLS policy, live account, or Android interaction has been exhaustively verified.

## Changes committed to main

### 1. Feed attachment rollback no longer deletes pre-existing metadata

File: `src/application/feed-post-command-service.js`

Before this fix, a failed media upload ran a delete filtered only by `post_id` and `owner_id`. That could delete metadata rows for older, successfully uploaded attachments on the same post.

The rollback now additionally filters by the exact `storage_path` values uploaded by the current attempt. Storage cleanup still receives only those paths. Existing attachments are outside the rollback scope.

### 2. Cleanup failures are observable

The Supabase client and Storage client can return an object containing `error` without throwing a JavaScript exception. The previous cleanup code only caught thrown exceptions and could silently ignore returned errors.

The feed rollback now inspects both returned `error` values and thrown exceptions and emits structured warning logs with the post ID and affected media count.

### 3. Feed rollback regression coverage

File: `tests/feed-post-command-service.test.js`

Added a regression test that forces signed-URL creation to fail after a media upload and metadata insert. It asserts that:
- metadata cleanup is scoped to `storage_path` values created by this attempt;
- Storage removal receives only those newly uploaded paths;
- the failed new post is compensated;
- the submit lock is released.

### 4. Recovery-code login now updates the legacy session bridge

File: `src/application/auth-form-controller.js`

The recovery-code path previously assigned only `window.currentUser`. The rest of the auth controller uses `#setCurrentUser`, which also calls `__RIM_SET_CURRENT_USER` so the classic runtime's lexical user state and the modular app stay synchronized.

Recovery-code login now uses the same bridge as password, seed-phrase, and phrase-recovery login.

File: `tests/auth-form-controller-session-sync.test.js`

Added a regression test asserting that the legacy bridge receives the recovered user before application initialization.

### 5. CI dependency installation is more reproducible

File: `.github/workflows/rim-ci.yml`

Removed the CI step that ran `npm install --package-lock-only` before `npm ci`. A verification job should consume the committed lockfile as-is; resolving a fresh lockfile during CI can make the tested dependency graph differ from the reviewed repository state.

The main build workflow already uses `npm ci` directly. The root `package-lock.json` was not replaced, and the pinned Signal SDK version was not changed.

## Findings requiring further work

### High priority: duplicate Supabase migration version

Two tracked migration files share the same version prefix:
- `20261120193000_rim_account_password_status_rpc.sql`
- `20261120193000_rim_iteration_129_seed_vault_and_hook.sql`

Supabase migration versions are expected to be unique. This creates a migration-history collision risk for CLI-based migration listing and deployment. The files were deliberately not renamed or reordered during this audit: before changing an already-applied migration, reconcile the repository with the target project's migration history and determine whether both SQL files were applied manually or recorded under the same version. Do not run a production `db push` until that reconciliation is complete.

### High priority: production E2E proof remains incomplete

The repository documents two relay adapter tests, but explicitly states that they do not prove delivery between two real production accounts/devices. A successful in-memory adapter test is not a substitute for a live two-account exchange, device revocation test, reconnect/recovery test, and ciphertext-only relay verification.

The known limitations documented by Iteration 189 remain:
- voice-message audio is not Signal-encrypted and is blocked in E2E-required chats;
- secret-channel media fan-out is not implemented;
- peer identity verification is separate from transport encryption;
- local browser storage is not a complete at-rest protection boundary;
- compatible device registration is required before delivery.

No Signal key format, cryptographic protocol, SDK version, relay contract, or protected-scope policy was modified by this audit.

### Medium priority: feed pagination

`ChannelFeedRepository.getShell()` currently returns a bounded first page of channel posts (default 30) and exposes `hasMorePosts`. The complete load-more path must be checked end-to-end, including deterministic cursor ordering, duplicate timestamps, deleted posts, Realtime inserts, and stale channel switches. Do not increase the initial query limit as a substitute for pagination.

### Medium priority: documentation drift

`docs/CURRENT_STATUS.md` still identifies Iteration 187 as current, while the package and release handoff identify Iteration 189. `RIM_MODULE_MAP.json` also contains a verification note describing E2E migrations only through Iteration 162. These records need a synchronized update after the actual deployed migration state is confirmed.

### Medium priority: generated build trees

The repository intentionally retains `assets/`, `dist/`, and `cloudflare-pages/`. Their generated JS/WASM assets are large and duplicated. This is not automatically a reason to delete any tree: the root assets support GitHub Pages, while the other directories are deployment/build outputs. Before any cleanup, compare file hashes, cache/version markers, worker/WASM paths, and the exact deployment target. The packaging workflow excludes `.git`, `node_modules`, and environment files while retaining the project source, SQL, tests, vendor SDK archive, and build outputs.

### Medium priority: browser and Android acceptance

The current verification workflow does not run a real Android browser session. Playwright being skipped or absent is not a passing browser test. Group/channel creation, voice preview/send/cancel, auth, mobile keyboard/viewport behavior, and feed attachment recovery still need a reproducible browser/device acceptance pass.

## Verification status

Verified GitHub Actions results for the audited source:
- RIM verification run **839**: success.
- RIM build and verification run **331**: success.
- GitHub Pages deployment run **455**: success.
- Unit/regression suite: **832 passed, 0 failed**.
- Signal relay adapter suite: **2 passed, 0 failed**.
- Signal SDK entrypoint and both browser-store files: passed.
- Cloudflare build, architecture checks, syntax checks, HTML audit, and public-output exclusion check: passed.
- Complete source ZIP and SHA-256 were uploaded to the GitHub release and Actions artifact.

Published archive:
- `RIM_4.1.8_ITERATION_189.zip`
- SHA-256: `8901fb78fe1ec5d333247221db056ade7c057dc2511633374434faa6813b9565`
- Actions artifact ID: `15346712420`

The release ZIP was downloaded and independently checked: archive integrity passed; 1,160 entries were present; `node_modules/` and environment files were absent; the original Signal SDK 14.7.0 tarball was present; and the main JS bundle, SQLite worker, WASM, and Supabase browser bundle matched byte-for-byte across `assets/`, `dist/`, and `cloudflare-pages/`.

No local `npm install`, `npm ci`, or registry retry was performed in the isolated environment.
