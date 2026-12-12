# RIM financial production audit — 2026-12-10

## Scope and target

Read-only audit of the production Messenger Supabase project `xxvcsaomkyknudoaixbs` (PostgreSQL 17.11). The separate `rmfjdzlybnuxywnqhcaj` project is the Studio/render-queue project and is not the RIM Messenger database.

No production DDL, DML, auth settings, Edge Functions, E2E paths or migration ledger entries were changed during this audit.

## Migration parity

- Live migration inventory: 172 applied migrations.
- Repository production ledger: 172 source migrations, 172 exact version matches, zero applied migrations missing local source.
- `db_push_allowed`: false. The repository gate still requires full live-schema diff, local migration replay, and function/RLS/policy equivalence checks before a bulk push.

## Financial implementation present in production

- Private schema: `rim_private`.
- 28 public RPC endpoints across finance, exchange and bank domains.
- Private ledger, journal-entry, hold, currency, exchange market/order/trade, bank, bank-member, bank-product and bank-audit tables.
- Two active currencies: `LUN` and `RUB-RIM`.
- Current row counts: 2 financial accounts; 0 financial transactions; 0 journal entries; 0 holds; 1 bank; 1 deposit product; 0 loan products; 0 exchange markets; 0 exchange orders; 0 exchange trades.
- Currency supply for both current currencies is zero. No actual cash reserve or external settlement backing is established by these internal records.

## Finance RPC privilege review

All 28 finance/bank/exchange RPCs are `SECURITY DEFINER` with a pinned function `search_path`. Effective grants show `anon` cannot execute them; `authenticated` can execute the public RPC interface. The 26 user-scoped or mutating functions reference `auth.uid()`; the two exceptions are authenticated-only catalog reads (`rim_bank_list` and `rim_exchange_list_markets`). Admin-sensitive operations include server-side role checks; bank product operations use bank membership/permission checks.

All `rim_private` finance tables have RLS enabled. The authenticated and anon API roles have no direct SELECT/INSERT/UPDATE/DELETE grants on these tables; access is through the guarded RPC surface. The private tables intentionally have no end-user RLS policies because direct API table access is not granted.

## Supabase advisors

- Critical findings: 0.
- Warnings include leaked-password protection disabled, 95 authenticated-executable public SECURITY DEFINER functions across the whole application, and one duplicate permissive SELECT policy on `public.rim_e2e_diagnostics`.
- The 28 finance RPCs were individually checked for ACL, pinned search_path and auth guards as described above. The remaining application-wide SECURITY DEFINER inventory still requires function-by-function review; do not blanket-revoke the RPC interface.
- The E2E diagnostic policy warning is outside this finance change and must not be modified as part of this work.

## Financial foreign-key index gap

The live catalog check identified 16 foreign keys in `rim_private` without a covering leading-column index. A candidate additive index set is staged in `supabase/staged/financial-fk-indexes-v1.sql`. It is not applied to production. Review plans and workload impact, then apply only through a versioned migration after the existing schema release gate is satisfied.

## Explicit non-claims

- No real-money deposit or withdrawal rail, payment-provider integration, external cash reconciliation or external settlement.
- No customer deposit contracts, accrual scheduler, loan origination/disbursement/repayment or bank balance sheet.
- No Perm securities exchange, bonds, RCB monetary-policy system, username marketplace or channel dividends.
- The current private-currency exchange is an internal closed-loop virtual-currency order book and ledger settlement system only.
\n## Follow-up verification — 2026-12-12\n\nA second read-only catalog review confirmed:\n- 28 finance, exchange and bank RPCs; each has a pinned search_path, is callable by authenticated, and is not callable by anon.\n- All 13 rim_private finance/bank/exchange tables have RLS enabled and no direct table privileges for the API roles.\n- Current ledger data remains empty of posted activity: 2 currencies, 2 financial accounts, 0 entries, 0 transactions and 0 holds.\n- Staged bank contract objects are still absent from production: no deposit contract, loan application, loan contract or installment tables.\n- Supabase critical issue count is zero. Warnings remain for leaked-password protection being disabled, the application-wide authenticated SECURITY DEFINER inventory (95 findings), and a duplicate permissive SELECT policy on E2E diagnostics. The E2E policy is explicitly out of scope and was not changed.\n\n### Migration baseline reconstruction\n\nThe applied migration ledger contains CREATE TABLE statements for 138 current public tables. Another 64 current public tables have no matching CREATE TABLE statement in the tracked migration history and are therefore pre-migration baseline candidates. The earliest tracked migration records already ALTER or index six pre-existing public tables: profiles, user_settings, user_reports, conversations, chat_messages and chat_message_attachments. Other referenced tables in those early migration files are created by tracked migrations. A two-table shim would therefore be insufficient.\n\nA read-only inventory query is now committed at supabase/diagnostics/rim_migration_baseline_audit.sql. It classifies candidate tables and reports dependencies from the earliest migration records. It intentionally does not generate or apply a baseline. A real baseline must also capture table definitions, constraints, indexes, sequences, enums/domains, triggers and their functions, RLS policies, grants, storage metadata and extension dependencies. No baseline is promoted until it can be replayed and compared against production without destructive drift.\n\n## Follow-up — loan reviewer separation and latest CI (2026-12-12)\n\nThe staged bank contract proposal now prevents self-review of a loan application in two places: the review RPC rejects an actor whose UUID matches the applicant, and a table CHECK constraint rejects any non-null reviewed_by equal to applicant_user_id. PostgreSQL integration tests verify both paths. This is a separation-of-duties control, not a UI-only restriction.\n\nLatest exact finance branch head c425389362ab216086f64b8a98f51b41a8910447 passed all five required GitHub Actions workflows, including PostgreSQL bank-contract lifecycle, security SQL, non-E2E security regression, platform hardening, build, browser smoke, unit/regression, Signal relay integration and packaging.\n\nThe full migration-generation workflow still fails before migration replay because the first tracked migration alters the pre-existing public.profiles table, which is not created by any earlier tracked migration. A read-only catalog inventory was committed as supabase/diagnostics/rim_migration_baseline_audit.sql and all three queries were validated against production. The result is 64 pre-migration baseline candidate tables and 138 tables created by tracked migrations. No incomplete baseline shim was added.\n\nNo production database changes or deployments were performed.\n