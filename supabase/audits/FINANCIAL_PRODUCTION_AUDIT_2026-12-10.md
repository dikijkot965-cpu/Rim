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

The live catalog check identified 13 foreign keys in `rim_private` without a covering leading-column index. A candidate additive index set is staged in `supabase/staged/financial-fk-indexes-v1.sql`. It is not applied to production. Review plans and workload impact, then apply only through a versioned migration after the existing schema release gate is satisfied.

## Explicit non-claims

- No real-money deposit or withdrawal rail, payment-provider integration, external cash reconciliation or external settlement.
- No customer deposit contracts, accrual scheduler, loan origination/disbursement/repayment or bank balance sheet.
- No Perm securities exchange, bonds, RCB monetary-policy system, username marketplace or channel dividends.
- The current private-currency exchange is an internal closed-loop virtual-currency order book and ledger settlement system only.
