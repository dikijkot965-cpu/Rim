# RIM PostgreSQL SECURITY DEFINER and ACL audit

**Catalog snapshot:** 2026-12-06  
**Follow-up review and staged corrections:** 2026-12-07  
**Scope:** live Supabase PostgreSQL catalog, the repository migration chain on `main`, and Supabase Security Advisor.  
**Safety:** read-only production inspection. No production schema, grants, Auth settings, or user data were changed.

## Executive result

The live catalog snapshot contains **139** `SECURITY DEFINER` functions in `public`. **69** are executable by `authenticated`; **0** are executable by `anon`. All 69 authenticated-callable functions are enumerated below and grouped by purpose. Source-level review in this pass covered the administrative, E2E, channel/group, user-facing, and RLS-helper families and identified the concrete defects documented below. This is **not yet a completed exploit-driven, per-function security sign-off for all 69**: the remaining work is to record an explicit decision for every signature and run role-switched adversarial tests. This is not a blanket finding that all 69 are vulnerabilities: most are intended RPC endpoints and contain caller-derived checks. The Supabase Advisor warning is therefore a review queue, not a reason to revoke all grants.

All 69 functions have an explicit function-level `search_path`. No dynamic SQL was detected in the inspected function definitions. All 69 definitions reference `auth.uid()`; this alone is not sufficient proof of authorization, so role, owner, membership, and target-row predicates were also inspected by category.

## 69-function inventory

### Administrative RPCs — 17

These functions contain an explicit authenticated-caller check and a `superadmin` role check in the inspected definitions.

- `rim_admin_analytics_timeseries(integer)`
- `rim_admin_dashboard_stats()`
- `rim_admin_dashboard_stats_v2()`
- `rim_admin_get_global_welcome()`
- `rim_admin_list_channels(text,integer,integer)`
- `rim_admin_list_groups(text,integer,integer)`
- `rim_admin_list_sessions(uuid)`
- `rim_admin_list_users(integer,integer)`
- `rim_admin_list_users_v2(integer,integer)`
- `rim_admin_revoke_session(uuid)`
- `rim_admin_save_global_welcome(boolean,text,text)`
- `rim_admin_search_users(text,integer)`
- `rim_admin_search_users_v2(text,integer)`
- `rim_admin_send_notice(uuid,text,text)`
- `rim_admin_set_channel_controls(uuid,boolean,boolean,boolean,text,text)`
- `rim_admin_set_conversation_controls(uuid,boolean,boolean,boolean,text,text)`
- `rim_admin_update_user_role(uuid,text)`

### E2E scope and device RPCs — 7

Caller identity is captured from `auth.uid()`; functions are intended to operate on secret-scope invitations, membership, device readiness, and E2E activation state. These require dedicated adversarial tests for cross-user and cross-scope identifiers.

- `rim_e2e_accept_direct_invitation(uuid)`
- `rim_e2e_activate_scope(text,uuid)`
- `rim_e2e_get_direct_invitation_status(uuid)`
- `rim_e2e_get_scope_device_readiness(text,uuid)`
- `rim_e2e_request_scope_enable(text,uuid)`
- `rim_e2e_touch_conversation(uuid)`
- `rim_e2e_touch_scope(text,uuid)`

### Groups, channels, membership, invitations and moderation — 26

These functions are intended to enforce owner, member, moderator, invitation, or role constraints. Review focus: target-user binding, owner immutability, E2E membership transitions, invite expiry/replay, and serialization under concurrent changes.

- `app_can_manage_channel(uuid)`
- `app_can_post_channel(uuid)`
- `app_can_view_channel(uuid)`
- `app_is_channel_member(uuid)`
- `rim_channel_create_invite(uuid,integer,timestamp with time zone)`
- `rim_channel_join(uuid)`
- `rim_channel_join_invite(text)`
- `rim_channel_leave(uuid)`
- `rim_channel_moderate_member(uuid,uuid,text,text,integer)`
- `rim_channel_moderation_status(uuid)`
- `rim_channel_pin_post(uuid,boolean)`
- `rim_channel_revoke_invite(uuid)`
- `rim_channel_set_member_role(uuid,uuid,text)`
- `rim_create_group_chat_v2(text,uuid[],boolean,text,boolean)`
- `rim_group_add_member(uuid,text)`
- `rim_group_create_invite(uuid)`
- `rim_group_get_invite_code(uuid)`
- `rim_group_join_invite(text)`
- `rim_group_join_public(uuid)`
- `rim_group_leave(uuid)`
- `rim_group_remove_member(uuid,uuid)`
- `rim_group_revoke_invite(uuid)`
- `rim_group_set_member_role(uuid,uuid,text)`
- `rim_group_transfer_owner(uuid,uuid)`
- `rim_group_update_settings(uuid,text,text,boolean,text)`
- `rim_set_channel_discussion(uuid,uuid)`

### Other user-facing RPCs — 7

- `app_cancel_friend_request(uuid)`
- `app_record_spam_event(text,jsonb)`
- `app_respond_friend_request(uuid,text)`
- `rim_bot_request_runtime(uuid,text)`
- `rim_create_secret_direct_chat(uuid)`
- `rim_get_direct_peer_profiles(uuid[])`
- `start_direct_chat(uuid)`

### Policy predicates and caller-scoped helpers — 5

These return authorization or visibility predicates derived from the caller identity. Their boolean result can reveal limited membership/visibility information, but they are not automatically unsafe; their callability and use in RLS policies must remain intentional.

- `app_can_view_feed_post(uuid)`
- `app_can_view_user_content(uuid,text)`

- `app_is_conversation_member(uuid)`
- `app_is_imperator()`
- `is_conversation_member(uuid)`

### RLS-bypass helpers — 5

These five functions explicitly set `row_security = off`. They are sensitive because they are SECURITY DEFINER and are intended to make authorization decisions against underlying tables without relying on caller RLS. The inspected predicates are caller-scoped; retain only if required by current policies and verify with role-switched tests.

- `can_access_channel(uuid)`
- `can_access_music_track(uuid)`
- `can_manage_channel(uuid)`
- `can_post_to_channel(uuid)`
- `has_app_permission(text)`

### Session self-service — 2

- `rim_user_list_sessions()`
- `rim_user_revoke_session(uuid)`

## Confirmed input-contract defects and staged corrections

PostgreSQL three-valued logic means `NULL NOT IN (...)` is `NULL`, not `TRUE`. A PL/pgSQL `IF` does not enter its branch when the condition is NULL. Explicit NULL checks are required before action/role branches.

1. **`app_respond_friend_request(uuid,text)`** — `p_action NOT IN ('accept','reject')` did not reject NULL. The later CASE expression treated every non-`accept` value as rejection, so NULL could reject a pending request. The staged replacement adds caller, request-id, and NULL-safe action checks.
2. **`rim_channel_moderate_member(uuid,uuid,text,text,integer)`** — NULL action bypassed the allowed-action check and reached no action branch, returning successfully without an operation. The staged replacement rejects NULL identifiers and action.
3. **`rim_admin_update_user_role(uuid,text)`** — NULL role bypassed the `NOT IN` validation. The staged replacement rejects a NULL target and role before the upsert.
4. **`rim_channel_set_member_role(uuid,uuid,text)`** — NULL role bypassed the `NOT IN` validation. The staged replacement validates channel, target user, and role before updating.
5. **`rim_bot_request_runtime(uuid,text)`** — NULL desired state bypassed the `NOT IN` validation. The staged replacement rejects NULL bot ID and state before lookup or mutation.

These changes are staged under `supabase/archive/unapplied/` in PR #49. They are deliberately **not** in `supabase/migrations/` and have **not** been applied to production. They require isolated PostgreSQL replay, behavior comparison, grant/owner/search_path comparison, and regression tests before promotion.

## Membership identity hardening: UPDATE policy and trigger

The live trigger is already declared as `BEFORE INSERT OR UPDATE OF channel_id, user_id`, and its current function explicitly rejects changes to `channel_id`. Therefore the earlier hypothesis that a `channel_id`-only update skipped the E2E guard was incorrect; there is no demonstrated channel-ID trigger-event bypass. The `app_channel_members_update` policy also checks the caller's own identity and subscriber role in its self-service branch.

A narrower integrity issue remains: the trigger fires for `user_id` changes but its current function does not reject them. The manager branch of the UPDATE policy permits channel managers to update membership rows, so a manager can potentially reassign a row's `user_id` directly rather than using the intended membership lifecycle. This can bypass INSERT/DELETE side effects such as discussion membership synchronization and welcome dispatch. The pending/required E2E gate separately rejects an unauthorized new member, so this is not reported as an E2E membership bypass.

The staged replacement preserves the existing trigger event, channel-row lock, channel-ID immutability, and E2E join gate, while adding an explicit `user_id` immutability check. It does not drop or recreate the existing trigger. The proposal remains archived and unapplied pending isolated RLS tests.

## Confirmed E2E group privacy invariant gap

The live `rim_e2e_request_scope_enable` and `rim_e2e_activate_scope` functions only allow private groups, but the live `rim_group_update_settings(uuid,text,text,boolean,text)` SECURITY DEFINER function can later set `conversations.is_private = false` without checking `e2e_mode`. The inspected `conversations` trigger set guards trusted E2E activation and secret-direct-chat mode, but contains no invariant preventing a `pending` or `required` E2E group from becoming public. This does not by itself prove plaintext message disclosure. The `Public groups are discoverable` SELECT policy exists, but `authenticated` currently has no direct SELECT privilege on `public.conversations`, so direct REST metadata disclosure through that table is not established by this finding. The confirmed defect is that an authenticated group manager can violate the E2E private-scope invariant through the SECURITY DEFINER settings RPC; downstream RPC-based discovery exposure remains unverified.

The staged fix adds a database trigger that rejects inserts or updates where a group is not private while its E2E mode is `pending` or `required`. It is intentionally database-level so the invariant also applies to SECURITY DEFINER RPCs. The trigger is archived and unapplied pending isolated replay and regression testing.

## Additional schema-contract finding: channel member roles

The live `channel_members_role_check` constraint permits only `subscriber`, `editor`, and `admin`. The live `rim_channel_set_member_role(uuid,uuid,text)` body instead accepts `admin`, `moderator`, and `subscriber`. As a result, the RPC rejects the valid `editor` role at its own allowlist and attempts to write the unsupported `moderator` role, which then fails at the table constraint. The staged replacement aligns its allowlist with the actual production constraint (`admin`, `editor`, `subscriber`) while retaining owner/superadmin authorization and NULL guards. This is a confirmed correctness defect, not a grant-revocation recommendation. The same unreachable `moderator` channel-role check appears in `rim_channel_moderate_member`, `rim_channel_moderation_status`, `rim_channel_pin_post`, `rim_set_channel_discussion`, `rim_e2e_request_scope_enable`, and `rim_e2e_activate_scope`. The `moderator` value is valid in the separate global `app_user_roles` table, but not in `channel_members`; therefore these channel-level checks currently grant the relevant path to `admin` members, not to `editor` members. The staged role-setter now accepts the table's actual values (`admin`, `editor`, `subscriber`). No `editor` moderation/pinning/E2E privilege has been added; that would require an explicit product permission decision.

## Additional defense-in-depth: E2E channel invite path

The live `rim_channel_join_invite(text)` definition does not itself inspect `e2e_mode` before attempting membership insertion. However, inspection of the production trigger catalog found that `rim_guard_e2e_channel_member_add` fires before every insert/update of channel membership, locks the channel row, and rejects new members while the channel is `pending` or `required` (apart from the narrowly scoped owner bootstrap case). A separate `rim_guard_e2e_private_channel_member_removal` trigger also blocks deletion from required private E2E channels unless an atomic key-rotation path is used. Therefore the invite RPC omission is **not a confirmed E2E membership bypass** in the current database.

The staged replacement adds an explicit channel-row lock and an RPC-level `pending`/`required` guard before consuming the invite. This is defense in depth and makes the boundary visible at the RPC itself; it does not replace either database trigger. The change remains archived and unapplied, pending isolated replay and integration tests.

## Default ACL findings

The catalog contains exactly **three** default-ACL records for owner `supabase_admin` in schema `public`: object types tables (`r`), sequences (`S`), and functions (`f`). Those defaults grant API roles broad privileges on objects that `supabase_admin` creates there.

Important distinction:

- The three records are platform-owned defaults, not three grants on existing RIM tables.
- The live catalog currently has **no** `supabase_admin`-owned relations or functions in `public`.
- `anon`, `authenticated`, and `service_role` do not have CREATE on `public`.
- The repository already revokes broad future defaults for objects created by `postgres` and revokes non-CRUD table privileges from API roles.
- Supabase documents that `postgres` cannot alter `supabase_admin` default privileges. Do not attempt to force membership, `SET ROLE`, or broad REVOKE against platform-owned objects. The supported mitigation is to avoid installing extensions into `public` when another schema is supported and continue explicit grants/RLS for application-owned objects.

Reference: [Supabase KB — Can't change the default privileges of supabase_admin in the public schema](https://supabase.com/kb/troubleshooting/cant-change-the-default-privileges-of-supabase_admin-in-the-public-schema-448af9).

## Migration ledger reconciliation

The production migration ledger contains **156** entries. The repository `supabase/migrations/` directory contains **156** SQL files. The two sets match exactly by timestamp and migration name. The latest applied migration and latest repository migration are both:

`20261206085934_rim_fk_supporting_indexes_high_value.sql`

This establishes migration-ledger/file parity. It does **not** prove the live schema is identical to the result of replaying those migrations: manual DDL, extension objects, platform-managed schemas, ACLs, and data/configuration state can still drift.

Therefore **do not run `supabase db push` as a substitute for schema reconciliation**. First produce and review a remote schema diff against a clean local replay, inspect ownership/ACL changes, and verify that the diff is empty or fully explained. Supabase's declarative schema documentation also warns that generated diffs have object-type and DML limitations; every generated migration must be reviewed.

Reference: [Supabase declarative database schemas](https://supabase.com/docs/guides/local-development/declarative-database-schemas).

## Public views and RLS default-deny cross-check (2026-12-07)

A follow-up read-only catalog query found **no views or materialized views in `public`**. Therefore there is no current public-schema view whose default owner-privilege execution could bypass underlying-table RLS.

The Advisor's `rls_enabled_no_policy` finding was cross-checked against actual table privileges:

- **52** tables in `public` have RLS enabled and no policies.
- **0/52** grant SELECT, INSERT, UPDATE, or DELETE to `anon`.
- **0/52** grant those privileges to `authenticated`.
- **51/52** grant those privileges to `service_role`; the remaining table is `public.rim_zladen_filter_settings`, which grants none of those privileges to `service_role` either.
- The one private-schema table in the same Advisor finding, `private.rim_security_config`, is also inaccessible to `anon` and `authenticated`; `service_role` has CRUD privileges.
- Auth and Storage schemas contain additional RLS/no-policy relations, but they are platform-managed and were not treated as application tables or changed.

**Assessment:** the 53 Advisor notices are not evidence of an exposed-table vulnerability in the current privilege state. For the 52 public tables, RLS plus no API-role table privileges produces a default-deny boundary. Do not add permissive policies just to silence the informational lint. The single `rim_zladen_filter_settings` service-role grant exception should be checked against its intended Edge Function/service access path before changing anything.

## Zlyden filter table access-path review (2026-12-07)

The follow-up catalog review resolved the apparent `service_role` privilege exception for `public.rim_zladen_filter_settings`:

- The table has RLS enabled, no policies, and no direct table privileges for `anon`, `authenticated`, or `service_role`. Only the owning `postgres` role has direct table privileges.
- The table is referenced by exactly two application functions in the private schema: `private.rim_zladen_filter_commands()` and `private.rim_zladen_filter_content()`. Both are trigger functions, owned by `postgres`, marked `SECURITY DEFINER`, and pinned to `search_path = 'pg_catalog', 'public', 'private'`. EXECUTE is granted only to `postgres`; they are not exposed as callable RPCs to API roles.
- `rim_zladen_filter_commands` is attached as an AFTER INSERT trigger on `chat_messages`. It writes settings only after checking the active bot, group type/E2E state, and sender's group owner/admin or configured rank. The INSERT policy on `chat_messages` requires `sender_id = auth.uid()` and conversation membership for `authenticated`.
- `rim_zladen_filter_content` is attached as a BEFORE INSERT trigger. It reads settings under the table owner's privileges and rejects matching non-admin group messages. It skips non-group and pending/required E2E conversations.
- The table has a primary key on `conversation_id`, a cascading FK to `conversations`, and a CHECK limiting `blocked_terms` to 50 entries.

**Assessment:** the missing `service_role` grant is intentional trigger-only encapsulation, not an incomplete Edge Function grant. Direct API access remains denied, while the owning SECURITY DEFINER trigger functions provide the required internal access. No grant or RLS policy change is recommended.

**Residual verification gap:** catalog inspection does not replace an end-to-end test with real Supabase JWTs. Add integration coverage for authorized `/filter` configuration, unauthorized member attempts, blocked-content rejection, admin bypass, and E2E-group exclusion before changing this subsystem.

## E2E pending-mode and bot-trigger consistency review (2026-12-07)

The live RPC definitions establish that `pending` is **not an encrypted state**. `rim_e2e_request_scope_enable` moves a group from `off` to `pending` and explicitly returns the note: "Pending only. E2E remains inactive until a trusted deployment enables the complete encrypted message path." Activation later changes `pending` to `required`.

The `chat_messages` trigger inventory shows mixed handling while a group is pending:

- `rim_zladen_filter_content`, `rim_zladen_filter_commands`, `rim_zladen_handle_social_games`, and `rim_zladen_help_detail` explicitly skip both `pending` and `required`.
- `rim_zladen_before_message_controls`, `rim_zladen_handle_clan_commands`, `rim_zladen_handle_command_controls`, `rim_zladen_handle_games_economy_triggers`, `rim_zladen_handle_menu_message`, and `rim_zladen_handle_message` skip `required`, but not `pending`; they may continue parsing commands and performing bot actions before activation.
- `rim_zladen_enforce_group_mute` and `rim_zladen_track_member_message` do not inspect message text. They enforce metadata-based mute state and update per-member message counters, respectively.

The chat INSERT RLS policy requires `sender_id = auth.uid()` and conversation membership, so the trigger inputs are tied to the authenticated sender for normal API inserts. The trigger functions run as the table owner and have broad internal access; their E2E gating is therefore an important application-level privacy boundary.

**Assessment:** this is a consistency and user-expectation risk, not proof that E2E ciphertext is decrypted or that a required-mode group leaks plaintext. While `pending` is explicitly inactive, several bot handlers still process plaintext commands and can write bot replies or perform group actions. The product must not label pending as encrypted. Before changing behavior, decide whether pending groups should behave as ordinary plaintext groups until activation, or whether all content-reading bot handlers should be disabled as soon as the request enters pending. If the latter is intended, apply one shared E2E-state guard across every message-content trigger and add regression tests covering each handler family.

No production trigger or E2E setting was changed during this review.

## Supabase Security Advisor snapshot

- `authenticated_security_definer_function_executable`: WARN, count **69**. This is the same intentional RPC inventory above, not proof that all 69 are exploitable.
- `rls_enabled_no_policy`: INFO, count **53**. RLS with no policies is default-deny for ordinary API roles; verify table grants and service-role access rather than adding permissive policies automatically.
- `auth_leaked_password_protection`: WARN, count **1**. Leaked-password protection is disabled; enable it in Supabase Auth settings after reviewing product compatibility.
- Performance advisor reports multiple-permissive-policy and unused-index findings. Those need workload-aware review; do not drop indexes solely because they have not yet been used.

## Verification and limitations

Read-only catalog checks performed:

- Count of SECURITY DEFINER functions and per-role EXECUTE privileges.
- Function definition inventory, function-level `search_path`, `row_security`, auth identity references, dynamic SQL pattern scan, and function purpose classification.
- Default ACL records by owner/schema/object type.
- API-role CREATE privileges on `public`.
- Supabase migration ledger versus repository migration filenames.
- Supabase Security Advisor.

Completed verification:

- **PostgreSQL 17 isolated integration fixture passed** on the validated code commit `e62f443aa31ac6eab825313c72a0d14aa184a2fa` (the parent of this documentation-only refresh) (GitHub Actions run **47738402860**, workflow `RIM security SQL integration`). The fixture applied all four staged SQL files against a disposable PostgreSQL 17 database.
- The fixture executed the five NULL-validation RPC paths (`app_respond_friend_request`, `rim_channel_moderate_member`, `rim_admin_update_user_role`, `rim_channel_set_member_role`, `rim_bot_request_runtime`) and verified that invalid calls fail before creating or changing application rows.
- The fixture exercised the channel-membership trigger, including an authenticated database role using an `auth.uid()` claim stub and an RLS policy matching the production manager branch. It proved a normal manager role update is allowed while reassignment of the membership `user_id` is rejected. It also tested the existing `channel_id` immutability and E2E member-add gate.
- Invite-path tests proved that a pending E2E channel invite is rejected without consuming the invite code, while a regular non-E2E invite still creates one membership and consumes one use.
- Group privacy tests proved that pending/required E2E groups cannot become public, cannot change type while active, and cannot be downgraded to `off` in the same statement that makes them public. A private downgrade to `off` remains permitted.
- **Full application CI passed** on the same validated code commit (GitHub Actions run **47738402879**, workflow `RIM build and verification`). This run completed the dependency install, Signal SDK/browser-store verification, browser and Cloudflare builds, browser smoke tests, architecture/syntax checks, full unit/regression suite, Signal relay integration, and packaging.
- The validated code commit is followed only by this documentation-only refresh. Both successful workflow runs above are attached to the exact code commit `e62f443aa31ac6eab825313c72a0d14aa184a2fa`; the documentation-only commit does not change application code or the tested SQL fixture.

Remaining limitations:

- This is a minimal PostgreSQL 17 fixture, not a full Supabase branch replay against the exact production schema. The role-switch test uses a synthetic `authenticated` database role and a stub `auth.uid()` claim, not real Supabase JWTs or every production policy.
- A full remote schema dump and semantic schema diff have not been performed. Migration ledger/file parity (156/156) is not a substitute.
- The leaked-password protection Auth setting has not been changed.
- No production migration, grant, policy, Auth setting, or user data was modified.
**No production changes were made by this audit.**
