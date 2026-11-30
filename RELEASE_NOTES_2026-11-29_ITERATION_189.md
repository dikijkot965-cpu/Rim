# RIM 4.1.8 — Iteration 189

Date: 2026-11-29  
Status: published to `main`; post-release hardening was applied on 2026-11-30; production browser build and Pages deployment passed.

## Post-release hardening — 2026-11-30
## Iteration 195 — profile data validation

- Applied migration `20261130053932_rim_iteration_195_profile_data_constraints`: database-enforced `bio <= 500` and six-digit hex `name_color` constraints, both validated.
- Aligned profile editor display-name validation with the database's 40-character limit (previous UI limit was 48).
- Invalid name colors and overlong display names now fail before database writes.
- Added three regression tests. Latest CI: **840 passed, 0 failed**; Signal relay **2 passed, 0 failed**.

## Iterations 193–194 — presence privacy and profile privilege hardening

- Iteration 193: added a SECURITY INVOKER trigger that clears `profiles.last_seen_at` whenever the owner disables online visibility. A transactional smoke test confirmed heartbeat writes are nulled and rolled back.
- Iteration 194: removed broad `anon`/`authenticated` grants on `profiles`; authenticated can read profiles, insert only its own identity/name fields, and update only editable profile/presence columns. System `id`, `member_number`, and `created_at` cannot be updated by authenticated users; explicit `member_number` insertion is denied.
- Both production migrations are applied and committed: `20261130053215` and `20261130053545`.
- Latest CI: **840 passed, 0 failed**; Signal relay **2 passed, 0 failed**. Browser E2E remains skipped because Playwright is not installed.

## Iteration 192 security hardening — 2026-11-30

- Found and fixed a production RLS bypass on `public.user_reports`: permissive policy `reports_create_own` ORed with `user_reports_insert_own`, nullifying the latter's self-target restriction.
- Dropped the legacy permissive policy via migration `20261130052235_rim_iteration_192_user_report_self_target_guard`; verified the stricter remaining policy in `pg_policies`.
- Multiple permissive policy Advisor findings decreased from 39 to 38.
- Added a migration regression test. Latest verification: **837 passed, 0 failed**; Signal relay: **2 passed, 0 failed**.
- Refreshed archive SHA-256: `ac1773f53ea830b01b32cc61cac362c9a58d9b3c35cb8812487eca352e359dac`.

## Iteration 191 follow-up — 2026-11-30

- Older feed pages now receive signed media URLs; the controller uses an explicit database cursor that is independent of locally merged E2E history.
- Pagination requests are scoped to channel identity and request epoch. Switching channels resets the old lock and stale results cannot contaminate the next feed.
- Added regression tests for signed media on older pages and stale pagination after channel switches.
- Project checks now detect duplicate migration versions and missing SQL fixture references before unit tests.
- Production RLS InitPlan optimization applied as migration `20261130050850`; Advisor warnings reduced from 3 to 0.
- Migration reconciliation found 127 production versions vs 73 executable repository SQL files: all 73 local files match production versions; 54 applied historical SQL sources are missing locally. Four ambiguous snapshots were archived outside `supabase/migrations/`; two non-deployable snapshots remain under `supabase/archive/unapplied/`. No duplicate or unregistered local versions remain. Do not use `supabase db push` until the 54 historical sources are recovered and schema equivalence is verified.
- CI: 834 unit/regression tests and 2 relay integration tests passed. Playwright/browser E2E was skipped (dependency absent); real Android and production two-account acceptance remain open.
- Full source archive published with SHA-256 `55a3b78fc16de30e6f924d1d34be8b74f046dc6d50214f01ebd65f84f5caf41b`.


- Feed attachment rollback now scopes metadata deletion to the exact storage paths uploaded by the current attempt, preserving previously successful attachments on the same post.
- Feed metadata, Storage, and post cleanup now inspect returned error objects as well as thrown exceptions, so failed compensation is observable.
- Recovery-code login now calls the shared current-user bridge before application initialization, keeping classic and modular session state synchronized.
- CI no longer regenerates the lockfile before `npm ci`; the committed lockfile is the dependency graph under test.
- Added regression tests for attachment rollback isolation and recovery-code session synchronization.
- Detailed findings and deferred risks: [ENGINEERING_AUDIT_2026-11-30.md](docs/ENGINEERING_AUDIT_2026-11-30.md).

- Local E2E content-key creation now uses IndexedDB `add()` as an atomic unique-key insert. Concurrent tabs adopt the first committed key instead of replacing a key already used to encrypt history.
- Added a two-tab regression test that writes from independent store instances and confirms both can decrypt the shared history.
- Failed or blocked IndexedDB opens now clear their rejected in-flight state so a transient failure does not poison later retries. A late success after a blocked event is closed rather than leaked. A dedicated regression test confirms the connection closes and a later retry succeeds.
- Direct/group voice sends now require an available E2E scope repository and an explicit boolean `enabled` result. Missing or incomplete policy checks stop before Storage upload.
- Added regression coverage for missing scope service and incomplete scope responses.

## Voice messages

- Recording stop no longer automatically sends the recording.
- A stopped recording is shown in a preview panel with audio playback, **Send**, and **Cancel** actions.
- Failed sends keep the recording available for retry.
- The recording is bound to the account and conversation active when recording began; navigating to another chat cannot redirect the recording.
- Concurrent microphone permission requests are prevented.

## Group, channel and feed creation

- Group and channel submit buttons now use stable modal-root event delegation rather than listeners attached to short-lived modal nodes.
- Secret group and secret channel creation are explicit modes in the existing forms.
- Secret communities are private and are created with `e2e_mode = required`, epoch 1 and the Signal protocol profile in the same database transaction.
- Public and ordinary private group/channel creation remains supported.
- The creation RPCs run as `SECURITY INVOKER` and rely on the existing RLS authorization boundary.
- Iteration 190 adds backward-compatible RPC overloads for clients that still send the previous argument lists.
- Feed publication persistence was moved to `FeedPostCommandService`. The existing composer button now routes to the modular service, which validates text/files, persists the post, uploads media, writes media metadata, rolls back partial uploads, and refreshes the feed.

## E2E and profiles

- Tapping the direct-chat peer avatar or title opens the peer profile.
- The profile exposes the separate secret-chat action; the direct-secret-chat RPC creates the protected conversation and adds both users.
- E2E is scoped to the exact conversation ID; verification in one chat does not activate another.
- Signal transport readiness is now distinct from peer identity verification. If every participant has an active compatible device and the production Signal relay is available, the client can send Signal-prekey ciphertext without waiting for every recipient to be online for a live challenge/ACK.
- The relay mailbox recovery path pulls queued ciphertext when a recipient device reconnects.
- Missing participant devices or an unavailable Signal relay still block sending. There is no plaintext fallback for an E2E-required scope.
- Identity verification remains an explicit additional check in chat information; it is not required for the cryptographic prekey send path.

## Startup and performance

- The static compatibility shell is hidden until the modular profile and conversation read models hydrate.
- A single startup overlay is shown during critical hydration; settings and channel directory load after the first chat shell is ready.
- Removed repeated delayed UI binding at 800/2500 ms and the 1.5-second channel-chip polling loop. The chip now updates on conversation-open events.
- The build cache keys and visible version marker now identify iteration 189.

## Database changes applied

- `20261129182110_rim_iteration_189_secret_scope_creation.sql`
- `20261129183535_rim_iteration_190_create_rpc_compatibility.sql`

Both were applied to the connected Supabase project. Live transactional smoke tests confirmed:
- the current secret group/channel RPC signatures create private records with E2E required;
- the legacy RPC signatures still create ordinary non-E2E records;
- no test records were committed (all smoke tests ended with ROLLBACK);
- all four RPC entrypoints are invoker-security and executable by authenticated users, not anon.

## Verification

- Full unit and regression suite: **835 passed, 0 failed**.
- Signal relay integration suite: **2 passed, 0 failed**.
- Architecture checks, syntax checks, locked dependency install, Signal SDK checks and browser/Cloudflare build: passed.
- GitHub Pages deployment: passed.

## Explicit remaining limitations

- Voice-message audio is not yet encrypted by the Signal message path. The voice controller fails closed in E2E-required conversations rather than uploading voice as plaintext.
- Secret-channel media attachments are not yet supported by the E2E fan-out path; text publication is encrypted.
- A participant must open RIM at least once to register a compatible Signal device before that participant can receive E2E messages. Unregistered devices are blocked, not silently downgraded.
- Peer identity verification is separate from encryption and is not automatically completed merely by creating a secret chat.
- The local Signal message store still reports that encryption at rest is not enabled. Transport E2E does not imply that plaintext already decrypted on a device is protected against someone with access to that device's browser storage.
- QAuth and Cloudflare R2 integration have not been implemented in this iteration.
