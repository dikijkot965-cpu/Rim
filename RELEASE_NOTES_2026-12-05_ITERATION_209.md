# RIM 4.1.8 — Iteration 209

Date: 2026-12-05

## Production-read-only security audit

- Connected to production PostgreSQL 17.11 using read-only catalog queries.
- Confirmed RLS enabled on 188/188 public tables and found no anon/PUBLIC RLS policies in the inspected public schema.
- Found anonymous privileges on 76 public tables and all 23 public sequences.
- Found default ACLs for postgres and supabase_admin that automatically grant anon broad access to new tables/sequences and EXECUTE on new functions; future functions also default to authenticated and service_role EXECUTE.
- Confirmed the three currently anon-executable public functions are trigger-only invoker functions; no anon-executable SECURITY DEFINER functions were found.
- All 67 authenticated-executable SECURITY DEFINER functions have pinned search_path and textual auth.uid() references, but this does not prove their authorization logic is correct.

## Changes

- Added staged migration to revoke current anon table/sequence grants and harden default privileges for both object owners.
- Future public RPC functions require explicit EXECUTE grants for anon, authenticated and service_role.
- Added four regression tests for the SQL hardening contract and staged-only status.
- Updated release/build markers and security audit documentation.

## Safety and verification

- The SQL remains under supabase/archive/unapplied/ and has NOT been applied to production.
- No production data, schema, Auth configuration, or Supabase settings were changed.
- GitHub Actions verification is pending; no passing test count is pre-claimed.
