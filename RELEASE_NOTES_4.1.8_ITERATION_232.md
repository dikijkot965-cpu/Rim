# RIM 4.1.8 — Iteration 232

**Release date:** 2026-12-08  
**Source line:** `main`  
**Build:** `4.1.8-iteration.232`

## Highlights

### RIN trigger runtime

- Added the server-side RIN trigger/worker capability layer: short-lived hashed worker tokens, claim leases, guarded context retrieval, completion and failure-release RPCs.
- Deployed production migration `20261208230000_rim_rin_trigger_runtime` and activated `rim-rin` Edge Function version 2.
- Shared-chat trigger processing requires every non-RIN participant to grant read, write and trigger consent. The Edge Function checks consent before selecting message bodies; the guarded context RPC rechecks consent and the claim lease.
- Secret conversations and E2E conversations remain excluded. Worker capabilities are user-bound, limited to 240 seconds by the Edge Function caller, and the internal RPCs are service-role-only.

### E2E multi-device hardening

- Mainline includes RIM-native encrypted identity transfer and secondary Signal runtime slot selection for device slots 2–5.
- Device approval keys are locally non-exportable and bound to a specific server slot; transferred identity envelopes use X25519 + ML-KEM-768 key agreement and AES-256-GCM with bound request context.
- Added action-boundary feature-flag checks so direct invocation of begin/approve/redeem cannot bypass the production rollout gate.
- The production rollout remains disabled; see the limitations below.

### Music library privacy boundary

- Audited a private-track sharing path that could inherit access from secret/E2E conversation membership. Added a staged SQL guard and isolated PostgreSQL 17 integration fixture for both read and write paths.
- Production currently has zero conversation-scoped music-access rows; the staged guard is not a deployable migration and has not been applied. Do not share private music tracks into secret/E2E conversations until the migration is generated, reviewed and deployed.

### Financial workspace preview

- Added an authenticated-app finance workspace for account snapshots, wallet opening, peer transfers, 24-hour holds and admin-only currency creation through the RPC-backed application service.
- Major-unit decimal input is converted using each account's `fraction_digits`; balances use BigInt-safe minor-unit formatting to avoid precision loss.
- The interface reports backend/RPC availability and does not simulate successful financial operations.

### Engineering and verification

- Reconciled package, lockfile, HTML cache-busting markers, build label and module map at Iteration 232.
- Added regression coverage for secondary-device rollout gates, exact financial decimal parsing/formatting and RIN consent/worker-token contracts.
- Main verification run `48134821584` passed: 1,272/1,272 unit/regression tests, 2/2 Signal Relay integration tests, 3/3 Chromium smoke tests, architecture/syntax checks, browser and Cloudflare builds, source packaging and release-input staging.
- Security SQL integration run `48134821668` passed, including the new PostgreSQL 17 music-track secret/E2E access guard fixture.
- GitHub Pages deployment run `48134818252` succeeded.
- GitHub Pages build/deployment run `48131772369` succeeded.

## Production limitations — important

- **Finance is a UI/domain preview, not a deployed financial service.** Production currently has zero `rim_finance_*` tables and zero `rim_finance_*` RPCs. The SQL contract remains staged pending isolated PostgreSQL 17 replay, RLS/grant review and an explicitly gated migration.
- **E2E multi-device linking is not enabled in production.** The live `rim-e2e-device-link` Edge Function remains v1 and `rim-e2e-relay` v2; the production schema lacks the per-device approval-public-key columns. The feature flag remains off, and the live device catalog has no secondary slots. Do not enable the flag until the matching migration and Edge Functions are deployed and real two-device acceptance passes.
- Identity transfer does not copy local message history. Group master-key state is transferred where supported; message history remains device-local. Group delivery remains pairwise Signal fan-out, not native Sender Key group messaging.
- The E2E group-privacy invariant migration remains staged and unapplied.
- The music-track secret/E2E sharing guard is also staged only; production policies remain unchanged until its timestamped migration is generated and deployed. Existing E2E groups were private during the production read-only check; do not treat the missing invariant as resolved.
- No real-money deposits, withdrawals, payment rails, external settlement, securities or wagering are implemented.
- Real authenticated Android/browser acceptance for RIN and E2E multi-device flows remains outstanding.

## Database and security notes

- Production migration ledger: 158/158, latest applied version `20261208230000`.
- Current live inventory: 134 public `SECURITY DEFINER` functions; 69 executable by `authenticated`, zero executable by `anon`; all 69 authenticated-executable functions have explicit `search_path` settings and reference `auth.uid()`.
- The Supabase security re-audit identified future-object default ACL grants owned by `supabase_admin` in `public` and `graphql_public`. No current public objects are owned by `supabase_admin`; no blanket ACL remediation was applied during this release.
- The staged E2E primary-device-proof and group-privacy migrations were not applied by this release.
