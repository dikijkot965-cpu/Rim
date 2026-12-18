# RIM production SECURITY DEFINER inventory — 2026-12-18

Project: `xxvcsaomkyknudoaixbs`  
Database: PostgreSQL 17.11  
Method: read-only PostgreSQL catalog query plus Supabase Security Advisor.  
Reproduction: `supabase/diagnostics/rim_production_security_function_inventory.sql`.

## Live snapshot

| Signal | Count |
|---|---:|
| Public SECURITY DEFINER functions | 192 |
| Executable by `authenticated` | 105 |
| Executable by `anon` | 0 |
| Authenticated-executable definitions referencing `auth.uid()` | 103 |
| Authenticated-executable definitions without `auth.uid()` | 2 |
| Functions missing explicit `search_path` | 0 |
| Scanned dynamic `EXECUTE` markers | 0 |

The two authenticated catalog readers without `auth.uid()` are `rim_bank_list()` and `rim_exchange_list_markets()`. They expose catalog projections rather than user-owned records. Their authenticated-only grant and returned columns should remain an explicit product decision; they are not anonymous endpoints.

## Interpretation

The Supabase Advisor warning is a permission-surface inventory, not proof that all 105 functions are vulnerable. The 103 functions containing `auth.uid()` still require semantic review: a string reference does not prove correct ownership checks, role hierarchy, row locking, idempotency or tenant isolation.

Do not revoke EXECUTE from all functions in bulk. Several are intentionally authenticated RPCs or authorization helpers. Any grant change must be tied to a specific function contract, caller inventory and positive/negative authorization tests.

## Review queue

1. **Administrative functions:** confirm role data is server-controlled, deny by default, and cannot be escalated through user-editable profile fields.
2. **Group/channel mutations:** verify owner/admin/moderator hierarchy, protected-owner handling, membership checks, ban enforcement, E2E device enrollment and concurrency locks.
3. **E2E device/scope functions:** verify device proof, scope epoch, revocation, replay protection and absence of plaintext fallback.
4. **Financial RPCs:** separately verify ledger atomicity, idempotency-key binding, integer arithmetic, balance reservation and admin authorization before any financial feature is treated as production-ready.
5. **Profile and peer projections:** verify caller membership, field-level privacy settings and bounded input.
6. **Catalog readers:** retain only intended public fields and authenticated-only execution where required.

## Adjacent live findings

- Supabase Advisor reports 90 RLS-enabled relations without policies. Direct privilege checks found no direct `anon` or `authenticated` table DML/SELECT grants on those relations. This remains an intentional-deny surface to preserve and periodically recheck.
- Leaked-password protection remains disabled in Supabase Auth. The connected management tools expose read-only project diagnostics but no supported Auth configuration mutation; this setting remains a dashboard-level remediation.
- One extension-in-public warning remains. Do not move or revoke extension privileges without checking Supabase-managed event triggers and dependent objects.
- Production migration parity is 212 applied / 212 local SQL sources / 212 exact matches. Broad `db push` remains blocked pending full live-schema replay and function/RLS/policy equivalence.

No production grants, functions, policies or user data were changed by this inventory.
