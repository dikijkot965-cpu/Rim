# Supabase live audit — 2026-12-20

**Mode:** read-only inspection. No migrations were applied, no database rows were changed, and no deployment was performed.

## Project selection

Two connected Supabase projects were visible. They were not interchangeable:

- The project whose migration history matches the messenger repository contains 220 migrations and ends at `20261220112534 rim_profile_realtime_publication`.
- The similarly named `Русский Императорский Мессенджер` project has a Studio-oriented migration history (render queue, cloud project sync and MCP/Studio objects).

The messenger database was identified by its applied migration history, not by project name alone. No write operation was issued to either project.

## Repository-to-live migration comparison

A version comparison was made between the repository's executable `supabase/migrations/*.sql` files and the live messenger migration history:

- Repository executable migration files: **221**.
- Live applied migrations: **220**.
- Applied live versions missing from the repository: **0**.
- Repository versions not yet applied live: **1**.

The single pending repository migration is:

`20261220003600_rim_telegram_channel_bridge_bidirectional.sql`

It adds the RIM-to-Telegram outbound delivery ledger and service-role-only claim/finish RPCs. The migration is not present in the live history. It was not applied during this audit; its associated Edge Function rollout and end-to-end behavior must be checked before promotion.

## Applied financial migrations

The messenger project's migration history includes:

| Version | Migration |
|---|---|
| `20261209024610` | `rim_financial_core_v1` |
| `20261209043314` | `rim_exchange_v1` |
| `20261209063034` | `rim_banking_directory_v1` |
| `20261209184013` | `rim_bank_admin_directory` |
| `20261209184720` | `rim_currency_catalog_and_rubrim` |
| `20261213044742` | `rim_financial_cash_requests_v1` |

The staged deposit/loan contract proposal `supabase/staged/bank-contracts-v1.sql` is not present in the live migration history. The live private schema contains financial accounts, currencies, entries, holds, transactions, cash requests, bank directory/products and exchange tables, but no deposit-contract, loan-application, loan-contract or installment tables. This confirms that the new contract migration must remain staged until separately reviewed and authorized.

## Security advisor snapshot

The Supabase security advisor returned these findings:

| Check | Level | Count | Interpretation |
|---|---:|---:|---|
| RLS enabled, no policy | INFO | 90 | Includes private/internal tables designed for RPC-only access; each public-schema finding still needs intended-access review. |
| Extension in public | WARN | 1 | `pg_net` is installed in `public`; moving it requires checking Edge Function and SQL references first. |
| Authenticated SECURITY DEFINER execution | WARN | 105 | Broad advisor warning; requires object-by-object review of grants, identity checks and authorization. |
| Leaked password protection disabled | WARN | 1 | Supabase Auth is not checking passwords against the compromised-password corpus. |

A read-only sample of financial and banking functions confirmed pinned search paths and actor/role checks on privileged examples:

- `rim_finance_create_currency` and `rim_finance_issue_to_user` require `auth.uid()` and an `admin/superadmin` role.
- `rim_finance_admin_review_cash_request` and `rim_finance_admin_set_payment_instructions` require a platform financial-admin role.
- `rim_bank_add_member` requires bank-owner permission.
- `rim_bank_create_deposit_product` requires owner/chair/director permission.
- `rim_bank_set_status` and `rim_exchange_create_market` require platform admin/superadmin.

This sample is not a complete audit of all 105 functions. The advisor warnings remain open until each function is classified as an intentional authenticated API, changed to `SECURITY INVOKER`, or moved behind a non-exposed private helper with the appropriate execute grants.

## Performance advisor snapshot

| Check | Level | Count |
|---|---:|---:|
| Unindexed foreign keys | INFO | 25 |
| Unused indexes | INFO | 259 |
| Multiple permissive policies | WARN | 2 |

The two multiple-permissive-policy findings concern `public.rim_admin_notification_campaigns` and `public.rim_admin_notification_deliveries` for authenticated SELECT. Unused indexes were not removed: the advisor finding alone does not establish that an index is safe to drop, especially without a representative workload window.

## Recommended backlog

1. **P1 — Auth:** enable leaked-password protection after an authorized Supabase Auth configuration change and verify sign-in/recovery flows.
2. **P1 — Security:** classify all 105 authenticated SECURITY DEFINER functions; retain only intentional per-user/admin RPCs with explicit `auth.uid()`, role checks, pinned `search_path`, strict input validation and least-privilege grants.
3. **P1 — Extension placement:** inventory every `pg_net` reference and dependent function before planning a move out of `public`.
4. **P2 — RLS:** classify the 90 no-policy tables as intentionally private/RPC-only or missing policies; do not add permissive policies just to silence the advisor.
5. **P2 — Policies:** review and, where semantics permit, consolidate the two duplicate permissive SELECT policy sets.
6. **P2 — Indexes:** add covering indexes for measured hot foreign-key paths; evaluate unused indexes against query statistics and a representative observation window before dropping anything.
7. **P1 — Banking contracts:** review the staged SQL against the live migration head, then obtain explicit authorization before promoting it into a versioned production migration.

## Scope and evidence boundary

This audit used migration history, schema metadata, function definitions and Supabase advisor output only. It did not select application records, read secrets, alter Auth settings, change grants, execute DDL, or deploy. Advisor findings are review signals; they are not by themselves proof of exploitation.


## Addendum — LUN / LUNA code reconciliation (2026-12-22)

A read-only production query found that the active catalogue code for **Римская Луна** is currently `LUN`, while the target product specification and architecture use `LUNA`. The current live state is:

- `LUN`: active, zero supply, two accounts (one central-bank asset and one user liability).
- `RUB-RIM`: active, zero supply, one central-bank asset account.
- Zero financial entries, holds, cash requests, payment instructions, bank products or exchange markets reference `LUN`.

A staged, unapplied normalization migration now creates `LUNA` from the existing currency metadata, moves the two account rows without changing their UUIDs, and retires `LUN`. It refuses to run if any monetary history or external product/market reference exists, rather than rewriting history. The owner-currency proposal now uses and reserves `LUNA`. No production migration or data change was performed.


## Addendum — reserve-history release gate (2026-12-22)

The production financial core already supports creating and releasing a hold, but the live API did not expose a customer-scoped hold-history RPC. The wallet therefore could create a 24-hour reservation without displaying its individual lifecycle or offering a release control. A read-only `rim_finance_my_holds()` RPC and UI are now staged in the repository; the UI disables new reservations until the RPC is present. The migration is not applied to production. The production database had zero hold rows at the time of the read-only audit.


## Addendum — RCB workspace release gate (2026-12-22)

The RCB monetary-policy service and SQL domain existed in staged form, but there was no dedicated user interface and the production RPCs were absent. A separate RCB workspace is now implemented and wired to the existing service. It shows no fabricated policy values; it loads history from the database and disables decision/appointment controls until the versioned RPC migration and active LUNA catalogue entry are available. Appointment controls additionally require the server-side `rim_rcb_can_manage_officials()` result, while policy writes require the active-chair `rim_rcb_can_record_policy()` result; the mutation RPC performs its own authorization check. RCB is loaded on demand rather than together with the wallet, exchange and banking workspaces. The migration remains unapplied in production.


## Addendum — RCB workspace release gate (2026-12-22)

The RCB monetary-policy service and SQL domain existed in staged form, but there was no dedicated user interface and the production RPCs were absent. A separate RCB workspace is now implemented and wired to the existing service. It shows no fabricated policy values; it loads history from the database and disables decision/appointment controls until the versioned RPC migration and active LUNA catalogue entry are available. RCB is loaded on demand rather than together with the wallet, exchange and banking workspaces. The migration remains unapplied in production.
