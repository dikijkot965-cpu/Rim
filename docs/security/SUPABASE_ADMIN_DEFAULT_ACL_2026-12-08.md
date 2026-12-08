# Supabase `supabase_admin` default-ACL audit — 2026-12-08

## Scope and evidence

This audit was run against the RIM Messenger production project `xxvcsaomkyknudoaixbs` (PostgreSQL 17.11), not the separate RIM Studio project. All statements below come from read-only catalog queries and Supabase Security Advisor output.

- 197 tables exist in `public`; all 197 have RLS enabled.
- 61 RLS-enabled tables have no policies and no table privileges for `anon` or `authenticated`. They are default-deny, not candidates for automatically generated permissive policies.
- 127 public `SECURITY DEFINER` functions exist; 69 are executable by `authenticated`, none by `anon` or `PUBLIC`. All 69 are owned by `postgres`, have an explicit function-level `search_path`, and reference `auth.uid()`. Five set `row_security=off`; their complete definitions still require semantic review, but blanket revocation would break intentional authenticated RPC/helper paths.
- The existing `postgres` default ACL in `public` is hardened by the earlier owner-specific default-privilege migration.
- No existing table, sequence, or function in `public` is owned by `supabase_admin`; the issue below affects future objects created by that owner.

## Confirmed default-ACL gap

The production `pg_default_acl` catalog contains explicit defaults for owner `supabase_admin` in `public`:

- Tables: all table privileges are granted by default to `anon` and `authenticated`, including `TRUNCATE`, `TRIGGER`, `REFERENCES`, and PostgreSQL 17 `MAINTAIN`.
- Sequences: `USAGE`, `SELECT`, and `UPDATE` are granted by default to both API roles.
- Functions: `EXECUTE` is granted by default to both API roles.
- `anon` and `authenticated` both have `USAGE` on `public`, so these object grants are not blocked at the schema boundary.

The same owner-specific grants are present in `graphql_public`, which also has API-role schema usage. The default grants to `service_role` and `postgres` are intentional and are preserved by the proposed remediation.

The production SQL execution identity is `postgres`, but it is neither a superuser nor a member of `supabase_admin`. PostgreSQL therefore rejects attempts by the ordinary migration executor to alter `supabase_admin` default privileges. This is a platform/role-ownership boundary, not a SQL syntax problem. Do not place this remediation in the normal migration chain and do not attempt to grant role membership automatically.

## Prepared remediation

`supabase/diagnostics/rim_supabase_admin_default_acl_remediation.sql` is a manual, transactional script that must be run by `supabase_admin`, a member of that role, or a PostgreSQL superuser.

It:
1. Revokes the implicit global default `EXECUTE` grant on new functions from `PUBLIC`. PostgreSQL schema-specific default ACLs are additive and cannot cancel this implicit global grant.
2. Revokes future table, sequence, and function grants to `anon` and `authenticated` in `public` and `graphql_public`.
3. Leaves explicit `service_role` defaults intact.
4. Verifies the effective default-ACL catalog state before committing.

The SQL integration fixture reproduces the observed broad defaults in isolated PostgreSQL 17, runs the exact remediation script as `supabase_admin`, creates new objects in both schemas, and verifies that API roles receive no privileges while `service_role` retains its defaults.

## Deployment status

- Production was inspected read-only; no grants, default ACLs, schema objects, migration history, or user data were changed.
- The remediation script has not been run in production.
- The current production migration ledger remains separate from this manual role-owned operation.
- Until an authorized role applies and verifies the script, avoid creating application tables, sequences, or functions as `supabase_admin`. Use the normal migration path owned by `postgres`, whose `public` defaults are already hardened.
