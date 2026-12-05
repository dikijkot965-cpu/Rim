# RIM production security audit — 2026-12-05

## Scope and method

Read-only catalog inspection was run against Supabase project `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11. The current Supabase project status was `ACTIVE_HEALTHY`.

The repeatable SQL is in `supabase/diagnostics/rim_security_catalog_audit.sql`. It contains SELECT statements only. One additive production RPC migration was subsequently applied and its source committed as `supabase/migrations/20261205074505_rim_group_invite_code_manager_rpc.sql`. No existing grants, default privileges, RLS policies, or data were changed.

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

These are owner-specific defaults for objects created in the future. They do not retroactively grant privileges on existing objects. The grants are explicit to `anon` and `authenticated`; this query did not show a direct `PUBLIC` grantee for these six records.

**Why this matters:** a newly created table in the exposed `public` schema can inherit broad table grants. Table grants are separate from RLS. If a future migration also forgets to enable RLS and add correct policies, the table may become accessible through the Data API. New functions can inherit EXECUTE for API roles and become RPC endpoints. New sequences inherit read/update/use privileges.

Iteration 212 correctly removed existing anonymous grants on current tables and sequences, but its source comment explicitly says default ACL changes were excluded because the migration executor received SQLSTATE 42501 for owner-managed defaults. The live catalog confirms the remaining default-ACL configuration still exists.

**Current boundary:** `anon` and `authenticated` do not have CREATE on `public`, so these roles cannot themselves plant objects in the schema. That does not remove the future-object privilege risk for trusted migration/deployment owners.

**Remediation plan:** change defaults separately for each actual object owner, after confirming the intended service-role workflow and the deployment role's authority. Preserve only required grants. The `supabase_admin` owner is a platform superuser and is not a member of the current `postgres` role; do not try to alter platform-owned defaults through an ordinary migration. Coordinate that owner-level change through the supported Supabase administrative path. Afterward, re-run the diagnostic and create a disposable test table/function/sequence under each owner to verify effective defaults. No default ACL was changed in this run.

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

### P1 — 67 SECURITY DEFINER functions are executable by authenticated users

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

The initial definition review showed expected identity-scoped predicates in representative helpers such as `app_is_channel_member`, `app_is_imperator`, `app_can_manage_channel`, `can_access_channel`, and the admin analytics RPCs. This is not a full manual review of all 67 definitions.

All 68 functions have an explicit `search_path` setting. The 25 functions whose path begins with `public` need a focused review of every unqualified object reference. Live schema checks showed neither `anon` nor `authenticated` has CREATE on `public`, which reduces schema-object shadowing risk, but explicit qualification remains preferable for privileged functions.

**Remediation plan:** inventory all 68 signatures; classify each as intended user RPC, policy helper, internal-only, or obsolete. For intended RPCs, test anonymous rejection and cross-user/cross-group denial with distinct authenticated identities. For internal-only functions, revoke API-role EXECUTE and move them to a non-exposed schema where feasible. Do not blanket-revoke all 67: that could break RLS policies and application workflows.

### P2 — 53 RLS-enabled tables have no policies

The advisor reports 53 tables with RLS enabled and no policies. Live catalog inspection found:

- zero of these tables have table privileges for `anon`;
- two have SELECT privilege for `authenticated`: `public.rim_feed_moderation_queue` and `public.rim_feed_ranking_config`;
- neither table has INSERT, UPDATE, or DELETE granted to authenticated;
- no anonymous table privilege was found for either.

PostgreSQL's default-deny behavior means an RLS-enabled table with no applicable policies returns no rows to ordinary roles. The two SELECT grants therefore do not, by themselves, expose rows. They are still worth resolving: either document why the grants are intentionally inert or remove them if unused. Do not add broad policies just to silence the advisor.

### P2 — Leaked-password protection is disabled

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
3. Resolve the six default-ACL records owner by owner through an authorized administrative path.
4. Review why the two no-policy tables grant SELECT to authenticated.
5. Enable leaked-password protection in Supabase Auth after UX compatibility review.
6. Re-run `supabase/diagnostics/rim_security_catalog_audit.sql` and Supabase security issues after every accepted change.

## Explicitly not done

- Two production migrations were applied: the manager-checked invite-code RPC and the column-level restriction.
- No conversation rows, messages, profiles, or other user data were modified.
- No existing function EXECUTE grants were revoked.
- No default privileges were altered.
- No RLS policy was added or removed.
- No Auth setting was changed.
- No claim is made that all 67 functions have completed a full manual security review.
