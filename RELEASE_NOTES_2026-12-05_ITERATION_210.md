# RIM 4.1.8 — Iteration 210

Date: 2026-12-05

## Production rollout — database Iterations 211–221

- Applied `20261205062828_rim_iteration_216_group_role_mutation_serialization`: group role changes now share the parent-row lock with ownership transfer/removal operations, lock the target member row, and reject null or unsupported roles.


- Applied `20261205062548_rim_iteration_215_group_membership_serialization`: owner transfer, member removal and self-leave now lock the parent group before authorization and target-role checks, preventing stale-role races between concurrent group mutations.


- Applied `20261205062300_rim_iteration_213_e2e_group_membership_removal_guard` and `20261205062405_rim_iteration_214_e2e_private_channel_removal_guard`: database-level `BEFORE DELETE` triggers prevent removing members from E2E-required groups and private channels until atomic device-aware key-rotation workflows exist. This is intentionally fail-closed; ordinary non-E2E membership changes are unaffected.


- Applied `20261205055458_rim_iteration_211_production_rpc_hardening`: six RPCs updated for serialized/idempotent channel joins, E2E membership guards, bounded spam-event writes, and single-pass admin analytics aggregation.
- Applied `20261205055739_rim_iteration_212_anon_grant_revoke`: revoked existing `anon` table and sequence privileges in `public`. Catalog verification reports 0 remaining anon table-grant rows and 0 anon sequence grants (previously 532 and 23).
- Three `supabase_admin`-owned default-ACL records remain unresolved because the connected database role cannot alter defaults owned by `supabase_admin` (`42501`). The attempted change rolled back. PostgreSQL-owned defaults were hardened separately; the remaining platform-owned defaults require an authorized Supabase administrative path.
- Production migration ledger is reconciled: 147 applied versions / 147 local migration files; all versions match exactly.
- GitHub Actions passed: 1020/1020 unit/regression tests, 2/2 Signal relay tests, architecture/syntax checks, Cloudflare build, browser smoke, source packaging and release publication.

## Additional production hardening — database Iterations 217–221

- `20261205074505_rim_group_invite_code_manager_rpc` and `20261205075103_rim_conversations_invite_code_column_restriction`: group invite codes are now read through a manager-authorized RPC; the `invite_code` column is excluded from ordinary authenticated conversation reads.
- `20261205075215_rim_postgres_public_default_acl_revoke_api_roles`, `20261205082200_rim_revoke_non_app_table_privileges`, and `20261205082213_rim_revoke_api_sequence_setval`: PostgreSQL-owned defaults and unnecessary API-role table/sequence privileges were narrowed. `service_role` administrative privileges were preserved.
- `20261205083315_rim_direct_chat_block_guard`: `start_direct_chat()` now rejects a new direct conversation when either participant has blocked the other, before creating the conversation.
- `20261205085253_rim_remove_redundant_rls_policies`: four redundant permissive RLS policy branches were removed after comparing their predicates with retained policies. The Supabase `multiple_permissive_policies` warning count fell from 38 to 35.
- Seed-only session RLS was re-audited: all 90 deployed session-gate policies (88 public, one Storage, one Realtime) are `RESTRICTIVE`; zero are permissive. A regression test and read-only catalog diagnostics now protect this invariant.
- Added a read-only catalog audit for the five authenticated `SECURITY DEFINER` helpers that set `row_security=off`. Production inspection confirms all five reference `auth.uid()`, none are executable by `anon`, and their complete definitions are included in the diagnostic output. The regression suite now protects the presence of this audit.
- `app_user_roles` direct authenticated DML grants were reviewed against RLS: write policies require `has_app_permission('manage_roles')`, and the seed-session gate is restrictive. No grant or policy change was needed.

Post-Iteration-221 verification: 1020/1020 Node tests, 2/2 Signal Relay tests, browser smoke tests, 444 JavaScript files checked, Cloudflare build, generated browser bundle, source package, GitHub Release upload, and Actions artifact upload all succeeded. The applied production migration ledger and repository SQL sources reconcile at 147/147.

Remaining limitations: two-account acceptance and Android-device testing have not been completed; 68 authenticated-callable SECURITY DEFINER functions still require full manual review; three `supabase_admin`-owned default-ACL records require platform-authorized remediation; leaked-password protection remains disabled pending Auth UX compatibility review. `db push` remains blocked pending full schema diff and replay validation.
## Channel invite redemption

Production-read-only review found that the existing `rim_channel_join_invite()` increments invite usage before checking whether the caller is already a channel member. The database trigger already blocks active channel bans; the staged RPC repeats that guard for defense-in-depth.

- Promoted the replacement into production migration Iteration 211; the original staged file remains as a historical proposal snapshot. It locks the invite row before evaluating the usage limit.
- Added a transaction advisory lock keyed by channel and actor to serialize redemptions across multiple invite codes for the same channel.
- Active channel bans are explicitly checked in the RPC as defense-in-depth; the existing database trigger already enforces this invariant.
- Existing members can retry idempotently without consuming an additional use.
- New membership consumes one use only after invite validity and moderation checks; the counter and membership insert remain in the same transaction.
- Added five regression tests for the SQL contract and operation ordering.

## Additional RPC hardening

Read-only review also found that `rim_group_join_invite()` and `rim_group_add_member()` did not enforce the E2E membership-readiness rule used by `rim_group_join_public()`. Existing database trigger `rim_zladen_block_banned_member` already rejects banned group-member inserts, so no ban bypass was demonstrated. The production migration duplicates that ban check for defense-in-depth, locks the group row, and blocks new members while E2E is pending or required until a device-aware join/rekey flow exists.

The authenticated `app_record_spam_event()` RPC accepted unbounded JSONB and had no per-user quota. The production migration caps metadata at 4 KiB, validates event-type length, and serializes a 60-events-per-minute per-user quota using the existing `(user_id, created_at DESC)` index.

## Admin analytics performance

The existing `rim_admin_analytics_timeseries()` ran multiple correlated aggregate subqueries for each day in the requested window. The production replacement performs one grouped scan per source table, uses half-open timestamp ranges and joins the daily aggregates. The response schema, superadmin authorization and 1–90 day limit are preserved. This is a query-shape optimization; production query-plan benchmarking remains required.

## Safety

- Original Iteration 210 SQL proposal files remain under `supabase/archive/unapplied/` as historical snapshots; the RPC logic was promoted to production migration Iteration 211. The separate broad default-privilege change remains unapplied.
- Production catalog checks confirm 0 current anon table grants and 0 anon sequence grants; API roles also have no TRUNCATE, TRIGGER, REFERENCES or MAINTAIN privileges on any of 188 public tables. Three `supabase_admin`-owned default-ACL records remain unresolved.
- GitHub Actions verification passed: 996/996 unit/regression tests and 2/2 Signal Relay tests; browser smoke tests, architecture/syntax checks, Cloudflare build, source packaging and release publication succeeded.


## Iteration 222 — E2E activation retry safety

- Applied production migration `20261205092105_rim_e2e_activation_idempotency`.
- Serialized group/private-channel activation by locking the parent scope row.
- Repeated activation on an already-required scope now returns the current epoch without incrementing it.
- Activation is now a pending-only state transition; authenticated-only RPC grants are preserved.
- Added regression coverage for row locking, idempotent retries, and pending-only transitions.
- Production migration ledger reconciled at 141/141. CI for this change is pending.
- Explicit residual: server-verifiable cryptographic scope-exchange proof is still required; registered device readiness alone is not that proof.


## Iteration 223 — E2E transition concurrency

- Applied production migration `20261205092609_rim_e2e_scope_transition_locking`.
- E2E request transitions now lock the parent group/channel row before reading or changing state.
- Caller membership is rechecked after the row lock is acquired.
- Group and private-channel membership-removal triggers now lock the same parent row before evaluating the required-E2E guard.
- Added regression coverage for the shared lock protocol and post-lock membership checks.
- Production migration ledger reconciled at 142/142; CI and live concurrency stress testing remain pending.


## Iteration 224 — private-channel E2E membership boundary

- Applied production migration `20261205092854_rim_e2e_channel_member_add_guard`.
- Added a parent-row-locking BEFORE INSERT guard on `channel_members` for E2E pending/required channels.
- Invite joins and approved join requests can no longer add unverified participants through an alternate RPC path.
- Preserved initial owner membership bootstrap when a secret channel is created.
- Live catalog confirms trigger attachment, row locking, and no direct API-role EXECUTE privilege.
- Production migration ledger reconciled at 143/143; CI passed on main: 1005/1005 Node tests, 2/2 Signal Relay tests, browser smoke tests, Cloudflare build, packaging, and release publication.


## Iteration 224 verification result

The merged main build passed with 1005/1005 Node/regression tests and 2/2 Signal Relay integration tests. Browser smoke, architecture/syntax, Cloudflare asset build, source packaging, GitHub Release publication, and artifact upload all succeeded.

Published source archive: [RIM_4.1.8_ITERATION_210.zip](https://github.com/dikijkot965-cpu/Rim/releases/download/v4.1.8-iteration.210/RIM_4.1.8_ITERATION_210.zip)

Release asset SHA-256: `e13025fe1e173e5dd4e0e269f60a899fe82283ce1d3d324ca506cf3539a94dda`.


## Iteration 225 — channel membership identity guard

- Applied production migration `20261205093655_rim_e2e_channel_member_identity_guard`.
- Extended the E2E channel membership trigger to cover identity-changing UPDATEs as well as INSERTs.
- Prevents channel managers from bypassing the insert guard by changing `user_id` or moving a row between channels.
- Role-only updates remain unaffected.
- Live trigger catalog confirms INSERT and UPDATE coverage, empty search_path, and no direct API-role EXECUTE.
- Production migration ledger reconciled at 144/144; CI passed: 1015/1015 Node/regression tests, 2/2 Signal Relay tests, browser smoke, Cloudflare build, source packaging, and GitHub Release publication.


## Iteration 226 — E2E activation capability

- Applied production migration `20261205094140_rim_e2e_activation_capability_context`.
- Replaced the service_role-only activation gate with a private, transaction-scoped capability tied to the authenticated user and exact scope.
- The capability is created and consumed only inside the SECURITY DEFINER activation RPC.
- Direct table updates remain blocked by the trigger; API roles have no privileges on the private context table.
- Live catalog and ACL checks passed. Transactional runtime simulation and two-account acceptance remain pending.
- Production migration ledger reconciled at 145/145; CI passed: 1015/1015 Node/regression tests, 2/2 Signal Relay tests, browser smoke, Cloudflare build, source packaging, and GitHub Release publication.


## Iteration 227 — private-group E2E membership boundary

- Applied production migration `20261205094512_rim_e2e_group_member_insert_guard`.
- Added a parent-row-locking BEFORE INSERT trigger on `conversation_members` for pending/required E2E groups.
- Closed the direct RLS insert path that bypassed the group-add RPC's E2E checks.
- Preserved atomic initial invitees: the SECURITY DEFINER create RPC inserts the initial member set while the new group is uncommitted/off, then uses the private transaction capability to mark it required before commit.
- Production migration ledger reconciled at 146/146; CI passed: 1015/1015 Node/regression tests, 2/2 Signal Relay tests, browser smoke, Cloudflare build, source packaging, and GitHub Release publication.


## Iterations 226–227 transactional verification

- The authenticated activation RPC now passes its database trigger through a private transaction-scoped capability; direct updates without that capability were rejected in a rollback-clean production simulation.
- The real secret-group creation RPC was exercised with two test profiles. It produced a required-E2E group with the initial member set; direct insertion of a third member was rejected.
- The activation RPC was exercised with two temporary active device records: pending → required advanced to epoch 2, and a repeated call returned epoch 2 with `already_active=true`.
- Temporary group/device/context fixtures were cleaned up and verified absent.
- Main verification CI passed: 1015/1015 Node/regression tests and 2/2 Signal Relay tests. Full build/release workflow is pending.


## Iteration 227 final CI and release result

Main verification and build completed successfully on commit `20b82f3980909233ebcd96fe327111e52b0bf67a`:
- 1015/1015 Node/regression tests passed
- 2/2 Signal Relay integration tests passed
- Browser smoke tests, architecture/syntax checks and Cloudflare build passed
- Generated browser bundle, complete source archive, GitHub Release and Actions artifact were published

Archive SHA-256: `d919a04e7523f053daa18806240fb0f0ad64eda747bd1271f646e03f7ef387dc`.


## Iteration 228 — secret-only direct-chat device readiness

- Applied production migration `20261206050357_rim_e2e_device_readiness_secret_direct_only`.
- Tightened `rim_e2e_get_scope_device_readiness`: direct scopes must now have `conversations.is_secret = true`; ordinary direct chats are rejected before peer device metadata is returned.
- Preserved authenticated membership checks for direct chats and groups, the two-member direct-chat invariant, and the existing private-channel membership/privacy checks.
- Confirmed production ACLs: `anon` cannot execute the RPC; `authenticated` can. The function retains `search_path = pg_catalog, public, auth`.
- Updated `E2EScopeRepository`: ordinary direct chats remain outside the E2E readiness path, and direct chats cannot be passed to the group/private-channel pending or activation RPCs. Secret direct chats continue to be created through the dedicated protected creation RPC.
- Added regression coverage for direct-scope privacy, group/channel guard preservation, RPC grants, and client-side rejection of direct conversion.
- Production migration ledger reconciled at 147/147. Main verification passed on commit `bcddd12a82ebc7e2a1fd04fcfa8e400721fc9f20`: 1020/1020 Node/regression tests, 2/2 Signal Relay tests, browser smoke, architecture/syntax checks and Cloudflare build. Full package/release workflow #877 also succeeded.

Production ZIP SHA-256: `7f9cfbba38f0955b7168784e316f129e7a07c666b2fab4bbe3e85d9d2039515e`.
