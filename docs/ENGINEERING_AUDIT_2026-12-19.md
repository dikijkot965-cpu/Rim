# RIM engineering audit — 2026-12-19

## Repository snapshot

- Repository: `dikijkot965-cpu/Rim`
- Default branch: `main`
- Branches enumerated: 104 (100 on first page, 4 on second page).
- Pull requests enumerated: 97, including closed and open entries.
- Local Git branches are not exposed by the connected GitHub interface.
- Tag and release enumeration could not be completed with the available GitHub connector operations; no claim is made that tags/releases were audited.
- Current `main` snapshot when this document was committed: see the commit history; the branch is actively receiving concurrent updates.

## Branch and PR disposition

### Marketplace / finance

- PR #95, `feat(finance): channel securities market and marketplace foundation`, is merged. It delivered the staged channel-securities migration, application/domain/repository layers, UI, and PostgreSQL integration fixtures.
- The finance iteration 246 branch is 89 commits ahead and 749 behind `main`; it is a heavily diverged historical snapshot. Do not merge it wholesale. Its channel-securities and marketplace baseline is already represented in merged mainline work.
- The finance iteration 244 central-bank-policy branch is 60 commits ahead and 1,584 behind `main`. Its RCB policy code and staged migration require a separate file-by-file compatibility review; whole-branch integration is unsafe.
- The finance iteration 245 branch is 1,578 commits behind with no unique commits in the comparison result.
- The current marketplace SQL is intentionally staged under `supabase/archive/unapplied`; it is not production-applied. Production rollout remains blocked on schema/RLS/function parity review and an explicit deployment decision.

### Telegram / mobile

- PR #96 is closed but not merged. The related Telegram settings branch is 22 commits ahead and 743 behind `main`; it is not safe to merge as a snapshot. The current mainline already contains the reviewed channel-settings controller work identified in the earlier UI audit. Retain the newer main settings shell and selectively compare any remaining unique changes.
- The mobile navigation branch is 54 commits ahead and 1,168 behind `main`; its broad changes overlap later conversation, forwarding, read-receipt, and workspace implementations. Do not merge wholesale.

## Critical defect found and corrected

The staged marketplace migration `supabase/archive/unapplied/20261219120000_rim_market_v1.sql` contained a duplicated SQL tail after its first `COMMIT`. PostgreSQL 17 failed while parsing the orphaned `END IF` fragment, before the marketplace integration fixture could run.

Correction:
- Removed the duplicated tail, retaining the complete first migration transaction and its RPC grants.
- Added a regression assertion in `tests/marketplace-migration.test.js` requiring exactly one `COMMIT` token and requiring it to be the final SQL statement.
- The next mainline commit also simplified image URL validation to an explicit HTTPS-prefix check.

The first failed run proved that the financial ledger setup and channel-securities PostgreSQL integration passed, while the marketplace integration failed at the malformed migration tail. The SQL security integration passed. A subsequent financial integration run was triggered after the migration repair; its final result must be checked before declaring the repaired migration verified.

## Validation boundary

- No local `npm test`, build, lint, or SQL command was run in this environment.
- PostgreSQL 17 validation was executed by GitHub Actions, not locally.
- The failed run is recorded as a real failure; the repaired run is not called passing until its workflow conclusion is successful.
- No production migration was applied and no production deployment was performed.

## Follow-up priorities

1. Confirm the post-fix PostgreSQL 17 marketplace integration run is green.
2. Confirm the current build-and-verification workflow, including required browser smoke tests and the full unit suite.
3. Review the central-bank-policy branch against current finance APIs and staged migrations; selectively port only code that remains compatible and passes integration tests.
4. Continue a focused audit of current E2E, auth, RLS, and mobile navigation contracts. Branch snapshots must not replace newer mainline implementations.
5. Complete tag/release inventory when a supported GitHub operation is available.


## Chat reliability follow-up — 2026-12-19

### Branch/PR disposition relevant to this task

- PR #93 / `fix/mobile-chat-navigation-20261216`: still open and heavily diverged (54 commits ahead, 1,490 behind `main`). It contains useful historical chat-navigation work, but its service and composition contracts are older than current mainline. It was not merged wholesale. Current main already has the modular conversation opener and a same-DM reload regression; this follow-up adds serialization of same-topic Realtime teardown.
- `fix/lazy-load-e2e-app-bundle` and `fix/publish-split-app-chunks`: no unique commits ahead of main; current main already contains the split-chunk output and the publication workflow stages the complete `assets/js/` tree.
- `fix/telegram-fetch-and-module-readiness`: 28 commits ahead and 3,446 behind. Current main already has the no-fixed-timeout module-readiness barrier, app-module error capture, and early auth entrypoint. No wholesale merge.
- `fix/auth-entrypoint-load-order-2026-11-25`: 3 commits ahead and 3,456 behind. Current `index.html` already loads the modular auth entrypoint before the main app bundle.
- PR #97 / `refactor/remove-dead-creation-fallback-20261219`: stale branch snapshot; the fallback script is already absent from main and the retirement is recorded in `docs/LEGACY_INVENTORY.md`, `CHANGELOG.md`, and its regression test.

### Implemented

- Removed the second classic microphone click binding. `ComposerChromeController` is now the sole visible mic/attachment event owner.
- Added a dedicated `Отменить запись` control that is available while microphone permission is pending and while recording. Cancellation invalidates pending permission requests, discards MediaRecorder output, and cleans up on the asynchronous `onstop` boundary.
- Serialized Realtime channel teardown before same-DM re-subscription.
- Added the full searchable emoji picker with category filters and more than 200 emoji choices; retained the quick reaction row.
- Bumped browser asset query keys for the bootstrap, stylesheet, auth entrypoint and app bundle to avoid stale cached assets after publication.

### Validation evidence

- RIM E2E verification run #148: passed.
- RIM E2E verification run #144: passed after correcting the expanded reaction-sheet escaping assertion.
- An earlier platform-hardening run #919 failed in the full unit suite (21 failing tests, including the then-outdated fixed-count reaction assertion); the reaction assertion was corrected. A later platform-hardening run and the full build workflow are being checked separately.
- The full build workflow is the publication gate. Source commits alone do not prove the generated browser bundle was rebuilt or deployed.
- No Supabase schema or production data was changed. No physical Android acceptance test was performed in this session.


## Addendum — later mainline and production reconciliation (2026-12-19)

The repository continued receiving concurrent mainline work after the initial audit. The earlier statements above about the then-current PR state and absence of production migration changes are historical snapshots, not the current state.

- The same-DM Realtime teardown serialization, voice-recording cancellation, expanded/custom emoji reaction picker, reaction badge refresh, and channel owner-settings guard are committed on `main`.
- The full browser bundle still requires the verified release-publish workflow; changing the HTML cache key alone does not publish the source bundle.
- E2E verification run `50500985457` passed. A later build run passed architecture/syntax checks and required browser smoke tests; its full suite exposed two stale cache-key assertions, which were generalized. The newest full build is still pending, so full-suite success is not yet claimed.
- Read-only Supabase verification now reports **214 applied migrations**. Versions `20261219143743` and `20261219143747` are the exact-theme-preference and admin-notification-campaign migrations. Read-only catalog checks confirmed the preference column, both campaign tables, and the claim RPC.
- The two applied migrations have been restored as versioned SQL sources in `supabase/migrations/`; the production ledger and module map now target 214/214 parity. No migration was applied by this chat session; these schema changes were applied by concurrent RIM work and reconciled here.
- `db_push_allowed=false` remains. No broad `supabase db push` was run.
- The exact-theme and admin-campaign schema features are now represented by applied production migrations; do not retain their former staged copies.
- Physical Android acceptance and a real two-account live chat acceptance remain outstanding.
