# SECURITY DEFINER review — 2026-12-06

## Scope

This review adds read-only catalog inventories for public SECURITY DEFINER functions callable by Supabase API roles. It complements `supabase/diagnostics/rim_security_catalog_audit.sql`; it does not replace manual review of each function.

## Diagnostics

- `supabase/diagnostics/rim_security_definer_inventory.sql` returns exact signatures, owners, settings, effective execute availability, lexical auth markers, and full function definitions.
- `supabase/diagnostics/rim_rpc_null_action_audit.sql` checks two known RPCs for NULL-sensitive action validation and caller-identity guards.

Lexical markers are triage hints, not authorization proofs. A function may delegate authorization to another audited function, use a table-backed permission check, or legitimately be service-oriented. Conversely, the presence of auth.uid() alone does not prove that every read or mutation is bound to the caller.

## Live production inventory — read-only snapshot

The inventory was executed against production project `xxvcsaomkyknudoaixbs` using SELECT only. It returned 69 public SECURITY DEFINER functions executable by authenticated and none executable by anon. All 69 referenced auth.uid() in their definitions. Settings:

| Function-level settings | Count |
|---|---:|
| Empty search_path | 44 |
| search_path=pg_catalog, public, auth | 10 |
| search_path=public | 10 |
| search_path=public plus row_security=off | 5 |

The 25 functions with non-empty search_path have explicit pinned values. This is not equivalent to an empty path; their use of public/auth schemas should be progressively normalized after dependency review and integration replay.

The ten functions with search_path=public were triaged separately. All ten reference auth.uid(); the lexical scan found no dynamic EXECUTE or user_metadata authorization references. Their reviewed definitions use schema-qualified public table/function references. This is a candidate set for future normalization, not authorization to alter production without dependency and RLS replay tests.

The ten functions pinned to pg_catalog, public, auth include bot runtime and E2E scope/device RPCs. Preserve the explicit auth schema dependency if normalizing them; prefer schema-qualified auth.uid()/auth.jwt() and pg_catalog built-ins.

The five row_security=off helpers were individually inspected: can_access_channel(uuid), can_access_music_track(uuid), can_manage_channel(uuid), can_post_to_channel(uuid), and has_app_permission(text). Each references auth.uid() and checks caller ownership, membership, or role/permission before returning a boolean. Their bypass is deliberate to avoid recursive RLS evaluation; retain only while calling policies and grants remain scoped as inspected.

## Live NULL-action review — read-only

The production definitions and effective grants were queried directly:

| RPC | SECURITY DEFINER | anon EXECUTE | authenticated EXECUTE | search_path |
|---|---:|---:|---:|---|
| app_respond_friend_request(uuid,text) | yes | no | yes | public |
| rim_channel_moderate_member(uuid,uuid,text,text,integer) | yes | no | yes | empty |

Two input-contract defects are confirmed in the live definitions:

1. `app_respond_friend_request(uuid,text)` checks `p_action NOT IN ('accept','reject')` without a preceding NULL guard. A NULL value bypasses that IF condition and the CASE expression treats it as rejection. The function also lacks an explicit `auth.uid() IS NULL` guard. The receiver ownership comparison is present, and the function is not executable by anon; nevertheless, an explicit caller guard is the correct fail-closed contract for SECURITY DEFINER code.
2. `rim_channel_moderate_member(uuid,uuid,text,text,integer)` checks `p_action NOT IN (...)` without a NULL guard. A NULL action bypasses validation and reaches the end without performing an action, producing a silent no-op. It does explicitly reject a NULL auth.uid() and uses an empty search_path.

Recommended implementation in a future migration:
- reject NULL action and NULL required identifiers before authorization or mutation;
- explicitly reject NULL auth.uid() in app_respond_friend_request;
- preserve existing authorization and transaction semantics;
- test NULL, unknown, valid, unauthorized, and repeated requests against an isolated PostgreSQL/Supabase environment.

No production function, grant, policy, schema, Auth setting, or user data was changed during this review. The SQL diagnostic and its Node regression test are read-only. The production private.rim_e2e_activation_context RLS issue remains open; do not enable RLS or alter its SECURITY DEFINER call path until the transaction-scoped capability flow has been exercised in an isolated environment.

## Review checklist

For every returned function, inspect:

1. Whether callers should execute it, including inherited PUBLIC execution.
2. Whether caller identity comes from trusted server claims, not user-editable metadata.
3. Whether every requested object/row is authorized (ownership, membership, role, state transition).
4. Whether returned data reveals secrets or cross-user metadata.
5. Whether dynamic SQL is parameterized and identifiers allow-listed.
6. Whether search_path is empty or otherwise constrained, with schema-qualified references.
7. Whether membership changes, invite redemption, and E2E transitions are serialized.
8. Whether error paths fail closed and grants match the intended API surface.
