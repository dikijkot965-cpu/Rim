# RIM production SECURITY DEFINER inventory — 2026-12-17

Project: xxvcsaomkyknudoaixbs  
Database: PostgreSQL 17.11  
Method: read-only catalog query and Supabase Security Advisor.

## Snapshot

- 103 public SECURITY DEFINER functions are executable by authenticated.
- 0 of these functions are executable by anon.
- 101 function definitions reference auth.uid().
- 2 are catalog readers without auth.uid(): rim_bank_list() and rim_exchange_list_markets(). They return active bank / active-or-paused market catalog rows and must remain intentionally public or have access narrowed by an explicit product decision.
- 0 definitions contain the scanned dynamic EXECUTE marker.
- All 103 have an explicit search_path setting. Some deliberately use an empty path and schema-qualify objects; an empty path is not the same as a missing path.

## Interpretation

The Supabase advisor warning is a permission-surface inventory, not proof that all 103 functions are vulnerable. Do not revoke all grants in bulk: several functions are intended RLS helpers or authenticated RPCs. The next audit must classify every function by purpose, inspect the full body and callers, and exercise positive and negative authorization cases using two distinct users.

Priority groups:
1. Admin and superadmin functions: verify role lookup is based on trusted server-side state and every branch fails closed.
2. Group/channel membership mutations: verify owner/admin/moderator hierarchy, target membership, E2E restrictions and transaction locking.
3. E2E scope/device functions: verify caller identity, device proof, scope epoch, revocation and no plaintext fallback.
4. Finance RPCs: separately audit ledger atomicity, authorization, idempotency and exact integer arithmetic before enabling financial functionality.
5. Catalog functions: verify only intended public fields are returned.

Reproduction query: supabase/diagnostics/rim_production_security_function_inventory.sql.

No production grants, functions or policies were changed as part of this inventory.
