# SECURITY DEFINER review — 2026-12-06

## Scope

This review adds a read-only catalog inventory for public SECURITY DEFINER functions that can be executed by Supabase API roles (anon or authenticated). It complements supabase/diagnostics/rim_security_catalog_audit.sql; it does not replace manual review of each function.

## Diagnostic

Run supabase/diagnostics/rim_security_definer_inventory.sql with a privileged inspection role. For each exposed function it returns:

- exact signature and owner;
- SECURITY DEFINER status and volatility;
- function-level settings and whether a search_path override is explicitly present;
- effective execute availability for anon and authenticated;
- lexical markers for auth.uid(), auth.jwt(), and current_user;
- the complete pg_get_functiondef result.

The lexical markers are triage hints, not authorization proofs. A function may delegate authorization to another audited function, use a table-backed permission check, or legitimately be service-oriented. Conversely, the presence of auth.uid() alone does not prove that the function binds every read or mutation to the caller.

## Live production inventory — read-only snapshot

The diagnostic was executed against production project xxvcsaomkyknudoaixbs using SELECT only. It returned 69 public SECURITY DEFINER functions executable by authenticated and none executable by anon. All 69 referenced auth.uid() in their definitions. The settings were:

| Function-level settings | Count |
|---|---:|
| Empty search_path | 44 |
| search_path=pg_catalog, public, auth | 10 |
| search_path=public | 10 |
| search_path=public plus row_security=off | 5 |

The 25 functions with a non-empty search_path still have an explicit pinned value. This is not equivalent to an empty path; their use of public/auth schemas should be progressively normalized to an empty path with schema-qualified references, after checking dependencies and replaying integration tests. The production catalog check also confirmed authenticated has no CREATE privilege in public, reducing the risk of object shadowing there, but this is not a reason to skip hardening.

The five row_security=off helpers were individually inspected: can_access_channel(uuid), can_access_music_track(uuid), can_manage_channel(uuid), can_post_to_channel(uuid), and has_app_permission(text). Each references auth.uid() and checks the caller's own ownership, membership, or role/permission row before returning a boolean. Their bypass is deliberate to avoid recursive RLS evaluation; retain them only while their calling policies and grants remain scoped as inspected. This review did not establish a reason to change their behavior in production.

## Review checklist

For every returned function, inspect:

1. Whether callers should be able to execute it, including inherited PUBLIC execution.
2. Whether the caller identity is derived from trusted server claims rather than user-editable metadata.
3. Whether every requested object and row is authorized for that caller (including ownership, membership, role, and state transitions).
4. Whether returned columns/data reveal secrets or cross-user metadata.
5. Whether dynamic SQL is parameterized and identifiers are allow-listed.
6. Whether search_path is empty or otherwise constrained, with schema-qualified object references.
7. Whether concurrent membership changes, invitation redemption, and E2E transitions are serialized correctly.
8. Whether error paths fail closed and whether grants match the intended API surface.

## Safety boundary

This artifact is a SELECT-only diagnostic plus a static regression test. It does not change grants, policies, functions, schema, Auth settings, or production data. The production private.rim_e2e_activation_context RLS issue remains open; do not enable RLS or alter its SECURITY DEFINER call path until the transaction-scoped capability flow has been exercised in an isolated Supabase/PostgreSQL environment.
