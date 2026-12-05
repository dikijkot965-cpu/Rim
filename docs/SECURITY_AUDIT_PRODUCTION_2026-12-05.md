# RIM production security audit — 2026-12-05

## Scope and method

Read-only catalog inspection was run against Supabase project `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11. The current Supabase project status was `ACTIVE_HEALTHY`.

The repeatable SQL is in `supabase/diagnostics/rim_security_catalog_audit.sql`. It contains SELECT statements only. Six production migrations have now been applied and their source files committed: the manager-only invite-code RPC, the conversation invite-code column restriction, postgres-owned public default-ACL hardening, API-role table-privilege hardening, and API-role sequence setval hardening, and the direct-chat block guard. No conversation rows, messages, profiles, or other user data were changed.

Supabase security issues were also read from the project advisor API. Findings below distinguish an advisor warning from a confirmed exploit.

## Findings

### P1 — Six default-ACL records grant broad privileges to API roles for future public objects

Live `pg_default_acl` inspection found six explicit records in schema `public`:

| Owner | Object class | Defaults granted to anon and authenticated |
|---|---|---|
| `postgres` | tables | all table privileges |
| `postgres` | sequences | SELECT, UPDATE, USAGE |
| `postgres` | functions | EXECUTE |
| `supabase_admin` | tables | all table privileges |
| `supabase_admin` | sequences | SELECT, UPDATE, USAGE |
| `supabase_admin` | functions | EXECUTE |

These are owner-specific defaults for objects created in the future. They do not retroactively grant privileges on existing objects. The initial six records granted broad API-role defaults under both owners.

**Change applied for `postgres`:** migration `20261205075215_rim_postgres_public_default_acl_revoke_api_roles` removed automatic grants to `anon` and `authenticated` for future tables and sequences created by `postgres`, and removed default EXECUTE for future functions from PUBLIC, anon, and authenticated. The existing `service_role` defaults were preserved. A rollback-only production dry run was completed first; the migration was then applied and catalog results verified.

**Remaining platform-owned defaults:** the three `supabase_admin` records still grant all table privileges, SELECT/UPDATE/USAGE on sequences, and EXECUTE on functions to anon and authenticated. The current database role is not a member of `supabase_admin`; that owner is platform-controlled. Do not attempt to bypass this boundary. The remaining change must be coordinated through a supported Supabase administrative path.

**Why this matters:** new objects created by `supabase_admin` in the exposed `public` schema can still inherit broad table, sequence, or function privileges. Table grants are separate from RLS. If a future table also omits RLS, it may become accessible through the Data API.

**Current boundary:** `anon` and `authenticated` do not have CREATE on `public`, so they cannot themselves create objects in the schema. Future-object risk remains for trusted platform/deployment owners until the `supabase_admin` defaults are corrected.

### P1 — API roles had table-maintenance and DDL-adjacent privileges across the public schema (mitigated)

A separate effective-privilege scan found that `authenticated` had `TRUNCATE`, `TRIGGER`, `REFERENCES`, and PostgreSQL 17 `MAINTAIN` on **123 of 188** public tables. The ACLs showed direct grants on ordinary application tables, not just the two no-policy feed tables. These capabilities are not needed for normal PostgREST CRUD. Most importantly, `TRUNCATE` is not constrained by row-level security, so RLS does not protect table contents from a role that can truncate the table.

**Mitigation applied:** migration `20261205082200_rim_revoke_non_app_table_privileges` revoked only `TRUNCATE`, `TRIGGER`, `REFERENCES`, and `MAINTAIN` from `anon` and `authenticated` on all existing tables in `public`. It deliberately preserved ordinary `SELECT/INSERT/UPDATE/DELETE` grants and all `service_role` privileges. Live catalog verification across all 188 public tables now reports zero such privileges for both `anon` and `authenticated`; `service_role` retains its administrative grants.

A companion migration, `20261205082213_rim_revoke_api_sequence_setval`, revoked sequence `UPDATE` from API roles. Across 23 public sequences, authenticated retains `USAGE` (needed for `nextval()` on serial/identity inserts) but has no `UPDATE` (needed for `setval()`). `service_role` retains sequence UPDATE.

The change does not remove row policies or ordinary CRUD privileges. Main CI on merged commit `75f45810c869d188a0069f2b8300f986fa8b2cba` passed the preceding snapshot: 990/990 Node tests, 2/2 Signal Relay integration tests, required browser smoke tests, architecture/syntax checks, Cloudflare build, source packaging, and GitHub Release publication. The source artifact is `RIM_4.1.8_ITERATION_210` (13.5 MB). The sixth migration, `20261205083315_rim_direct_chat_block_guard`, was applied after that earlier CI run. It has since been included in merged main commit `91369652558aa968b66b556a7822ec9fdc98b7de`, with 992/992 Node tests and 2/2 Signal Relay tests passing. Future objects created by the platform-owned `supabase_admin` role may still inherit broad defaults until Supabase provides a supported way to correct those owner-specific defaults.

### P1 — Group invitation bearer-code exposure (database restriction applied; acceptance test pending)

Live catalog checks confirmed:

- `authenticated` has table-level SELECT on `public.conversations`;
- `authenticated` has effective SELECT on the `invite_code` column;
- the `conversations` RLS policy `Members can view conversations` allows a member to read their conversation row;
- the code is a bearer credential accepted by `rim_group_join_invite`, while the UI exposes invite management only to managers.

This means a non-manager who belongs to a group can retrieve that group's current invitation code through a direct Data API query. Hiding the button in the UI is not a security boundary. This is a confirmed authorization mismatch.

**Mitigation applied:** production migration `20261205074505_rim_group_invite_code_manager_rpc` created `public.rim_group_get_invite_code(uuid)`. It is SECURITY DEFINER with an empty search_path, requires `auth.uid()`, delegates manager authorization to `public.rim_group_can_manage`, revokes EXECUTE from PUBLIC and anon, and grants EXECUTE to authenticated. Live privilege checks confirmed anon cannot execute it and authenticated can. Its source is committed in the repository.

**Database restriction applied:** migration `20261205075103_rim_conversations_invite_code_column_restriction` revoked table-level SELECT from `authenticated` and granted column-level SELECT on the 14 non-secret columns. Live catalog checks now show:

- `has_table_privilege(authenticated, public.conversations, SELECT) = false`;
- `has_column_privilege(authenticated, public.conversations, invite_code, SELECT) = false`;
- `has_column_privilege(authenticated, public.conversations, title, SELECT) = true`;
- `has_table_privilege(service_role, public.conversations, SELECT) = true`;
- `has_table_privilege(anon, public.conversations, SELECT) = false`.

The modular repository and reviewed legacy chat/group paths now request explicit non-secret columns. Manager-only code retrieval uses the new RPC. A real two-account acceptance test is still required to prove that an ordinary member cannot retrieve the code, a manager can retrieve it, and joining with a valid code continues to work.

### P1 — 68 SECURITY DEFINER functions are executable by authenticated users

Live catalog summary after adding the manager-only invite-code RPC:

| Check | Result |
|---|---:|
| SECURITY DEFINER functions in `public` | 125 |
| Executable by `authenticated` | 68 |
| Executable by `anon` | 0 |
| Authenticated-executable functions with a `search_path` setting | 68 |
| Authenticated-executable functions containing `auth.uid()` in their definition | 68 |
| Those using `public` as the first configured search-path schema | 25 |

This is a review queue, not a claim that 67 vulnerabilities exist. Many are intended RPCs or RLS helper functions. The Supabase advisor flags their execution because SECURITY DEFINER code runs with its owner's privileges and may bypass RLS. Each function must be classified by its actual authorization predicate, object access, mutation scope, and return values.

The initial definition review showed expected identity-scoped predicates in representative helpers such as `app_is_channel_member`, `app_is_imperator`, `app_can_manage_channel`, `can_access_channel`, and the admin analytics RPCs. This is not a full manual review of all 68 definitions.

All 68 functions have an explicit `search_path` setting. The 25 functions whose path begins with `public` need a focused review of every unqualified object reference. Live schema checks showed neither `anon` nor `authenticated` has CREATE on `public`, which reduces schema-object shadowing risk, but explicit qualification remains preferable for privileged functions.

**Remediation plan:** inventory all 68 signatures; classify each as intended user RPC, policy helper, internal-only, or obsolete. For intended RPCs, test anonymous rejection and cross-user/cross-group denial with distinct authenticated identities. For internal-only functions, revoke API-role EXECUTE and move them to a non-exposed schema where feasible. Do not blanket-revoke all 68: that could break RLS policies and application workflows.

### P2 — 53 RLS-enabled tables have no policies

The advisor reports 53 tables with RLS enabled and no policies. Live catalog inspection found:

- zero of these tables have ordinary CRUD table privileges for `anon`;
- two have SELECT privilege for `authenticated`: `public.rim_feed_moderation_queue` and `public.rim_feed_ranking_config`; the later privilege-hardening migration removed their API-role TRUNCATE/TRIGGER/REFERENCES/MAINTAIN rights as part of the schema-wide revocation;
- neither table has INSERT, UPDATE, or DELETE granted to authenticated;
- no anonymous table privilege was found for either.

PostgreSQL's default-deny behavior means an RLS-enabled table with no applicable policies returns no rows to ordinary roles. The two SELECT grants therefore do not, by themselves, expose rows because there are no applicable RLS policies. The direct SELECT grants remain under review; no broad policies were added. They are still worth resolving: either document why the grants are intentionally inert or remove them if unused. Do not add broad policies just to silence the advisor.

### P2 — Direct-chat creation did not enforce the existing block list (mitigated)\n\nThe message insert trigger already rejected direct messages when either participant had blocked the other, but the `start_direct_chat` RPC could still create the empty conversation and add both participants. The production migration `20261205083315_rim_direct_chat_block_guard` now checks `public.user_blocks` in both directions before inserting the conversation and raises the stable `DIRECT_MESSAGE_BLOCKED` error. The function retains `SECURITY DEFINER`, an empty `search_path`, authenticated-only execution, and no anon execution. A static contract test passed locally (2/2). Main CI on merged commit `91369652558aa968b66b556a7822ec9fdc98b7de` passed 992/992 Node tests, 2/2 Signal Relay tests, browser smoke tests, architecture/syntax checks, Cloudflare build, source packaging and GitHub Release publication. Two-account acceptance for both block directions remains pending.\n\n### P2 — Leaked-password protection is disabled

The Supabase security advisor reports leaked-password protection disabled. This is an Auth configuration setting, not a SQL migration. Enabling it should be scheduled as an Auth configuration change after checking the project's password sign-in behavior and user-facing error handling.

## Positive findings

- The database is PostgreSQL 17.11 and the project was healthy during inspection.
- No `anon`-executable `SECURITY DEFINER` functions were found in `public`.
- `authenticated` no longer has direct SELECT on `conversations.invite_code`; service_role table-level SELECT is preserved.
- All 68 authenticated-executable `SECURITY DEFINER` functions have a function-level `search_path` setting.
- All 68 contain `auth.uid()` in their definitions. This is a useful signal but not proof of a correct authorization check.
- The new group invite-code RPC is callable by authenticated only, and its live privilege check confirms anon execution is denied.
- `anon` and `authenticated` have no CREATE privilege on `public` or `private`.
- All 53 no-policy tables have RLS enabled; none grants anon table access.

## Important PostgreSQL/Supabase distinctions

1. SQL object grants decide whether a role can reach an object; RLS decides which rows it can access once table access is granted.
2. RLS enabled with no applicable policy is default-deny for ordinary roles, not equivalent to a public-read policy.
3. SECURITY DEFINER is not automatically unsafe, but it elevates the function's execution context. A callable function must enforce authorization internally and disclose only intended data.
4. `ALTER DEFAULT PRIVILEGES` is scoped to the role that creates future objects. Changing defaults for one owner does not change defaults for another owner or privileges on existing objects.

## Next safe sequence

1. Complete two-account acceptance for invite-code access, group joining, and the existing conversation-list paths.
2. Review each of the 68 callable SECURITY DEFINER functions and test authorization with two distinct users.
3. Resolve the three remaining supabase_admin default-ACL records through an authorized administrative path.
4. Review why the two no-policy tables grant SELECT to authenticated.
5. Enable leaked-password protection in Supabase Auth after UX compatibility review.
6. Re-run `supabase/diagnostics/rim_security_catalog_audit.sql` and Supabase security issues after every accepted change.

## Explicitly not done

- Six production migrations were applied: manager-checked invite-code access, column-level conversation restriction, postgres-owned default-ACL hardening, API-role table privilege revocation, API-role sequence setval revocation, and bidirectional direct-chat block enforcement.
- No conversation rows, messages, profiles, or other user data were modified.
- No existing function EXECUTE grants were revoked.
- Existing API-role table privileges were narrowed without changing ordinary CRUD grants; the postgres-owned default ACL change remains recorded above.
- No RLS policy was added or removed.
- No Auth setting was changed.
- No claim is made that all 68 functions have completed a full manual security review.

## Follow-up review — seed-only session RLS and role table

A focused review of `app_user_roles` found direct INSERT/UPDATE/DELETE grants for `authenticated`. These grants are not, by themselves, an authorization bypass: the table has RLS enabled, and its write policies require `has_app_permission('manage_roles')`. The additional `rim_seed_only_session_gate` policy is **RESTRICTIVE**, so it is ANDed with permissive policies rather than ORed with them.

Live catalog verification on 2026-12-05 found 90 seed-session gate policies: 88 in `public`, one in `storage`, and one in `realtime`. All 90 are `RESTRICTIVE`; zero are permissive. The helper intentionally returns true for ordinary non-seed-only accounts, so retaining RESTRICTIVE semantics is essential. No production policy or grant was changed during this review.

A regression test now asserts that the source migrations create the gate as restrictive for public tables, Storage, and Realtime. The read-only catalog diagnostic also reports any non-restrictive gate and checks the role-table invariant. Full CI for this follow-up test is pending.
## Follow-up — redundant permissive RLS policy cleanup

Applied production migration `20261205085253_rim_remove_redundant_rls_policies` after reviewing policy expressions and the `has_app_permission(text)` implementation.

Four redundant permissive policy branches were removed without changing effective access:

- `ad_campaign_targets`: removed the active-campaign-only SELECT policy because the retained `ad_targets_read` already allows active campaigns and adds the required `manage_ads` administrator path.
- `bulletin_posts`: removed a duplicate UPDATE policy with the same owner-pending-or-superadmin predicate as the retained `bulletin_update` policy.
- `user_reports`: removed superadmin-only SELECT and UPDATE policies because the retained `has_app_permission('review_reports')` policies already include superadmins (`has_app_permission` returns true for role `superadmin`).

Supabase's `multiple_permissive_policies` performance warning count decreased from 38 to 35. Other multi-policy cases remain because their predicates provide distinct access paths and have not been proven redundant. The migration did not alter any RLS-enabled flag, restrictive seed-session policy, table grant, or row data.

A static migration-contract test was added and passed. Main CI on merged commit `0a7b622413e4d7c7eb31729a6c56b10929efd987` passed 995/995 Node tests, 2/2 Signal Relay tests, browser smoke tests, architecture/syntax checks, Cloudflare build, generated browser bundle publication, source packaging, GitHub Release upload, and artifact upload. The production migration ledger and repository sources reconcile at 140/140. Supabase's `multiple_permissive_policies` warning count is 35, down from 38.

### E2E activation epoch stability (migration 141)

A production review found that repeated calls to `rim_e2e_activate_scope(text, uuid)` incremented `e2e_epoch` even when the scope was already in `required` mode. This could rotate the logical epoch on a retry without an accompanying membership or key transition.

**Mitigation applied:** migration `20261205092105_rim_e2e_activation_idempotency` locks the parent conversation/channel row with `FOR UPDATE`, returns the existing epoch for an already-required scope, and permits the state transition only from `pending`. The existing active-device completeness check remains required for the initial transition. Execution remains restricted to `authenticated`; PUBLIC and anon grants are revoked.

**Residual limitation:** this migration does not make the client-side cryptographic scope exchange server-verifiable. Device registration/readiness is not equivalent to a cryptographic proof that all participants completed the exchange. That protocol work remains open and no stronger security claim is made.

The production migration ledger now records 141 applied migrations and 141 matching repository sources. `db push` remains blocked pending full schema diff and replay validation.


### E2E scope transition and membership-removal serialization (migration 142)

A concurrency review found that E2E request/activation and membership removal did not all lock the same parent row. The previous removal triggers read `e2e_mode` without a row lock, so a concurrent transition could race with a membership delete. The request RPC also read `off` before updating to `pending` without serializing concurrent requests.

**Mitigation applied:** migration `20261205092609_rim_e2e_scope_transition_locking` adds `FOR UPDATE` to the request RPC's group/channel parent-row reads, rechecks the caller's membership after acquiring the lock, and makes the `off → pending` update conditional on the current `off` state. Both membership-removal trigger functions now lock the same parent conversation/channel row before checking whether E2E is `required`. The activation RPC from migration 141 already uses that same lock.

**Resulting lock protocol:** request, activation, and membership removal serialize on the parent scope row. This is intended to prevent an activation from racing with a membership removal or multiple concurrent requests from incrementing the epoch repeatedly. No live concurrency stress test or two-account acceptance test has yet been run.

The migration preserves the existing rule that member removal from an E2E-required scope is rejected until atomic key rotation exists. The server-verifiable cryptographic exchange proof remains an independent open requirement.


### Private-channel E2E membership insertion boundary (migration 143)

Production review of all public functions inserting into `public.channel_members` found that `rim_channel_join_invite()` and `rim_channel_review_join_request()` could insert members without checking the channel's E2E mode. That could add a participant to a pending/required E2E channel without a device-aware verification/rekey procedure.

**Mitigation applied:** migration `20261205092854_rim_e2e_channel_member_add_guard` installs a SECURITY DEFINER `BEFORE INSERT` trigger on `public.channel_members`. It locks the parent channel row and rejects new non-owner memberships when E2E is `pending` or `required`. The sole bootstrap exception is the channel owner inserted as the first member during channel creation; an existing owner membership may be idempotently reinserted. The trigger function uses an empty search_path and is not directly executable by anon or authenticated.

**Live verification:** catalog inspection confirms the trigger is attached to `public.channel_members`, the function locks the parent channel row, the guard condition is present, and direct execution by anon/authenticated is false.

This is a database-level guard across invite joins, approved join requests, ordinary joins, and future RPCs. It intentionally blocks member addition until a verified device-aware join/rekey workflow exists. No real invite acceptance test or concurrent multi-session stress test has been run.


## CI verification for E2E hardening

The combined E2E state-transition and channel membership-guard changes passed main CI on commit `04ea037bef765be80dc5e7528133c136f40fe503`: 1005/1005 Node/regression tests, 2/2 Signal Relay integration tests, browser smoke tests, architecture/syntax checks, Cloudflare build, source packaging, GitHub Release publication, and artifact upload. This is CI verification only; no live two-account or concurrent-session stress test has been performed.


### Private-channel E2E membership identity updates (migration 144)

The `channel_members` table also permits authenticated channel managers to UPDATE membership rows. An insert-only E2E guard would not prevent a manager from changing an existing row's `user_id` to move a new participant into an E2E-required channel.

**Mitigation applied:** migration `20261205093655_rim_e2e_channel_member_identity_guard` extends the same internal trigger to `BEFORE INSERT OR UPDATE OF channel_id, user_id`. A channel membership cannot be moved to another channel by updating its identity, and user identity changes are subject to the same E2E pending/required checks and parent-row lock as inserts. Role-only updates are unaffected because the trigger does not fire for role changes.

**Live verification:** the trigger catalog confirms both INSERT and UPDATE events. The function remains SECURITY DEFINER with an empty search_path and is not directly executable by anon or authenticated.

This closes the UPDATE-based path around the prior insert guard. It does not implement the still-missing device-aware join/rekey flow.


### E2E activation trigger capability (migration 145)

A live review of `auth.role()` confirmed it reads the JWT role claim. The existing `private.rim_guard_e2e_activation()` trigger allowed a transition to `required` only when that claim was `service_role`, while the intended `rim_e2e_activate_scope()` RPC is granted to authenticated users. Consequently, the ordinary authenticated activation RPC would be rejected by the trigger after its membership/device checks.

**Mitigation applied:** migration `20261205094140_rim_e2e_activation_capability_context` creates a private transaction-scoped capability table. The SECURITY DEFINER activation RPC inserts a capability bound to the current transaction, exact scope type/id, and `auth.uid()` immediately before updating the scope, then deletes it immediately after. The trigger permits the transition only for service_role or a matching private capability. Direct API roles have no SELECT/INSERT/UPDATE/DELETE privileges on the private table, and the trigger function retains an empty search_path.

**Live catalog verification:** the activation RPC uses the private context, the trigger uses the private context, anon cannot execute either function, authenticated can execute the activation RPC, and authenticated has no privileges on the capability table.

This removes the role-claim mismatch without granting authenticated users a direct way to satisfy the trigger. A transactional runtime simulation and real two-account activation test remain outstanding. The server-verifiable cryptographic exchange proof is still a separate open protocol requirement.


### Private-group E2E membership insertion boundary (migration 146)

A live RLS review found that `authenticated` has INSERT on `conversation_members` under `conversation_members_group_owner_insert`. The policy allows a group creator to add members directly, bypassing the RPC-level E2E check in `rim_group_add_member()`. An E2E-required group could therefore gain a new member without the device-aware join/rekey path.

**Mitigation applied:** migration `20261205094512_rim_e2e_group_member_insert_guard` installs a SECURITY DEFINER `BEFORE INSERT` trigger on `public.conversation_members`. It locks the parent conversation row and rejects new members when a group is `pending` or `required`; idempotent inserts for an existing member remain allowed.

To preserve atomic secret-group creation with its initial invitees, `rim_create_group_chat_v2()` is now SECURITY DEFINER with an empty search_path and explicit authenticated identity/input checks. It creates the group as `off` inside the same transaction, inserts the initial owner/invitees, then uses the private transaction capability from migration 145 to mark the group `required` before commit. Other sessions never observe the intermediate state. Execute is revoked from PUBLIC/anon and granted to authenticated.

This closes the direct-table insert path while preserving the existing initial group-creation contract. A real two-account test and full secret-group activation test remain outstanding.


## Transactional E2E acceptance simulations

Two rollback-clean production-database simulations were completed after migrations 145–146:

1. With a test JWT identity, a direct authenticated-style `UPDATE e2e_mode='required'` without a private capability was rejected. A matching transaction/scope/user capability allowed the same transition. The capability row was deleted before the test completed.
2. The real `rim_create_group_chat_v2()` RPC created a secret group with two initial members and committed it as `required`. A direct third-member INSERT was rejected by the new membership trigger. The test then downgraded and deleted its fixture group.

A separate simulation called `rim_e2e_activate_scope()` with two temporary active device records: the first call transitioned pending to required at epoch 2; the second returned the same epoch with `already_active=true`. Test groups, device rows, and capability rows were confirmed absent after cleanup.

These are transactional database simulations using existing test profiles, not a real two-device Signal handshake or end-to-end two-account product acceptance. The production E2E path still requires real-device verification.


## Final verification snapshot

Main verification run `47506419573` and build/package run `47506419541` completed successfully on commit `20b82f3980909233ebcd96fe327111e52b0bf67a`. Results: 1015/1015 Node/regression tests, 2/2 Signal Relay tests, browser smoke, architecture/syntax, Cloudflare build, source packaging, release publication, and artifact upload all passed.

The latest production migration ledger has 146 applied versions, 146 repository migration files, 146 exact version matches, and zero missing sources. `db push` remains blocked pending full schema diff and local replay validation.
