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

## Additional findings from the live production database

### RLS and function security

- Supabase Security Advisor reports 53 RLS-enabled tables without policies. The read-only privilege check confirmed the application-private tables are generally not selectable by `anon` or `authenticated`; service-only tables remain behind RLS. A few internal tables have authenticated SELECT grants but no policies, which still results in deny-by-default row access.
- Security Advisor flags 67 `SECURITY DEFINER` functions callable by authenticated users. A preliminary static scan found an explicit `auth.uid()` or authorization-helper reference in all 67; sampled admin RPCs also check the superadmin role. The generic advisor warning remains and does not replace a function-by-function authorization review.
- Leaked-password protection is disabled in Supabase Auth. This is a dashboard/project-auth configuration item, not a SQL migration; it remains a security hardening task.

### Profile data constraints

- The existing database contract limits `display_name` to 40 characters, while the UI allowed 48. Iteration 195 aligned the client limit to 40.
- Added and validated database checks for `bio <= 500` and `name_color` matching a six-digit hexadecimal color. The controller rejects invalid values before issuing writes.
- Both constraints were verified in production with `convalidated=true`.

### Additional profile and function hardening

- `profiles.last_seen_at` was readable by authenticated peers while `show_online=false`; the client only hid the display. Iteration 193 added a SECURITY INVOKER trigger that forces `last_seen_at=NULL` whenever online visibility is disabled. A production transaction smoke test confirmed the trigger rewrites a heartbeat update to NULL; the transaction was rolled back.
- The `profiles` table granted broad table-level privileges to `anon` and `authenticated`. Iteration 194 revoked those grants, retained authenticated SELECT, limited INSERT to `id, username, display_name`, and limited UPDATE to user-editable fields. Live privilege checks confirm authenticated cannot update `id`, `member_number`, or `created_at`, and cannot insert an explicit `member_number`; anonymous SELECT is denied.
- Production has **166 SECURITY DEFINER functions**; all 166 explicitly set `search_path`, **0** are executable by `anon`, and 67 are executable by `authenticated`. A preliminary static scan found an `auth.uid()` or authorization-helper reference in all 67 authenticated-callable functions. This does not replace manual review of each authorization path.
- Leaked-password protection remains disabled in Supabase Auth and requires project-level configuration.

### Performance advisor

After Iteration 191, the `auth_rls_initplan` warning count fell from **3 to 0**. Iteration 192 removed the weaker `reports_create_own` INSERT policy, fixing a real OR-composition bypass of the self-target restriction in `user_reports_insert_own`; the multiple-permissive-policy count fell from **39 to 38**. Remaining advisor findings:
- 97 foreign keys without covering indexes;
- 143 indexes currently reported unused;
- 38 cases of multiple permissive policies.

These are not blindly auto-fixed. Index removal requires workload and write-amplification review; multiple permissive policies require predicate-equivalence analysis before consolidation.

## Findings requiring further work

### Critical: production migration source drift

The live Supabase migration ledger was queried read-only and compared with the tracked Git tree:
- Production ledger: **123 applied migrations**.
- Repository after filename reconciliation: **74 SQL migration files**.
- **70** repository filenames now match a production version exactly.
- **54** production migration versions still have no corresponding local SQL file.
- Four local migration files still need one-to-one reconciliation: channel admin workflows, bot platform, bot runtime RPCs, and E2E device registry. Their corresponding tables/functions exist in production, but the original migration boundaries cannot be safely inferred from names alone.
- Duplicate version prefixes have been eliminated.
- Two non-canonical source snapshots that are not safe to treat as deployable migrations were moved to `supabase/archive/unapplied/`.

The root cause is not just the former duplicate prefix: many local filenames had synthetic timestamps that did not match the live migration ledger. Forty-four filenames were corrected where the migration name matched exactly. Additional files were reconciled only where the production migration name and SQL purpose matched unambiguously.

**Do not run `supabase db push` against production yet.** The 54 missing historical SQL sources must be recovered from earlier backups/artifacts or reconstructed from a verified schema baseline. Inventing replacement migration contents or marking versions repaired without proving equivalence could make fresh installations diverge from production. The four ambiguous files are archived outside the executable migration directory to prevent accidental replay.

Production migrations `20261130050850` (RLS InitPlan), `20261130052235` (user-report self-target guard), `20261130053215` (presence privacy), and `20261130053545` (profile column privileges) were applied and verified. Their SQL sources are committed under the exact production versions.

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

`RIM_MODULE_MAP.json` still contains historical verification notes that predate the current production E2E state; Iteration 191 handoff now records the live migration ledger and the outstanding source-recovery work.

### Medium priority: generated build trees

The repository intentionally retains `assets/`, `dist/`, and `cloudflare-pages/`. Their generated JS/WASM assets are large and duplicated. This is not automatically a reason to delete any tree: the root assets support GitHub Pages, while the other directories are deployment/build outputs. Before any cleanup, compare file hashes, cache/version markers, worker/WASM paths, and the exact deployment target. The packaging workflow excludes `.git`, `node_modules`, and environment files while retaining the project source, SQL, tests, vendor SDK archive, and build outputs.

### Medium priority: browser and Android acceptance

The current verification workflow does not run a real Android browser session. Playwright was skipped because `@playwright/test` is absent; this is not a passing browser test. Group/channel creation, voice preview/send/cancel, auth, mobile keyboard/viewport behavior, and feed attachment recovery still need reproducible browser/device acceptance.

## Verification status

Final GitHub Actions verification and packaging completed successfully:
- RIM verification run **893**: success.
- Unit/regression suite: **840 passed, 0 failed**.
- Signal relay integration suite: **2 passed, 0 failed**.
- Project/migration-fixture check, syntax check, SDK entrypoint/browser stores, Cloudflare build, architecture checks and public-output exclusion: passed.
- GitHub build/package run **369**: success; generated browser bundle, complete source ZIP, SHA-256 and Actions artifact published.
- GitHub Pages deployment run **510**: success.
- Main generated-bundle commit: `250925c047b156a3f8362c9bde26c4ebf0f1cead`.

Published archive:
- `RIM_4.1.8_ITERATION_189.zip`
- 1,170 entries; ZIP integrity verified; no `node_modules/` or environment files; original SDK tarball retained; Iterations 191–194 migrations and regression tests included.

Playwright/browser E2E was **SKIPPED** because the runner does not have `@playwright/test`. Real Android UI acceptance and production two-account E2E remain open.

No local `npm install`, `npm ci`, or registry retry was performed in the isolated environment.
