# RIM finance engineering continuation — 2026-12-24

## Scope and evidence

This is a read-only production audit plus a source/test change. It is not a production-readiness certification.

- Repository: `dikijkot965-cpu/Rim`, branch `main`.
- Live messenger Supabase project: `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11, status `ACTIVE_HEALTHY`.
- Live migration ledger: 220 applied versions; latest `20261220112534`.
- Repository migration sources: 221; 220 applied versions have exact local sources. The single pending source remains `20261220003600_rim_telegram_channel_bridge_bidirectional.sql`.
- No production SQL, Auth settings, data, or Edge Functions were changed in this session.

## Live financial inventory

A read-only PostgreSQL catalog/data-count inspection returned:

| Object | Live rows |
|---|---:|
| Financial currencies | 2 |
| Financial accounts | 3 |
| Financial transactions | 0 |
| Financial journal entries | 0 |
| Financial holds | 0 |
| Banks | 1 |
| Deposit products | 1 |
| Loan products | 0 |
| Exchange markets | 0 |
| Exchange orders | 0 |
| Exchange trades | 0 |

The private financial, exchange and bank directory tables inspected all have RLS enabled and no direct `anon` or `authenticated` table privileges. The live catalogue contains the ledger, currency, exchange, bank directory/product and cash-request structures. The read-only reserve-readiness diagnostic found only central-bank asset accounts for LUN and RUB-RIM plus one user LUN liability account; there are no bank reserve accounts and no posted ledger positions. The live `financial_accounts` schema also has no `account_subtype`/`account_purpose` field, so it cannot distinguish reserve assets from loan receivables; a bank reserve ratio must not be inferred from generic asset balances.

The production database does **not** contain the staged customer bank-contract tables (`bank_deposit_contracts`, `bank_loan_applications`, `bank_loan_contracts`, `bank_loan_installments`) or the staged RCB policy tables. Those remain absent from production. The application keeps bank contract actions disabled until the required RPCs are available; the RCB workspace likewise uses an RPC-readiness gate.

The selected public finance/bank/exchange RPC inventory has pinned `search_path` settings and no anonymous EXECUTE grants. The service-only cash-request push claim RPC is not executable by authenticated clients. The two catalogue-read functions without `auth.uid()` are `rim_bank_list` and `rim_exchange_list_markets`; they return catalogue data rather than account-owned data.

## Source and test change

Added a regression to the real PostgreSQL concurrency fixture:

1. Two separate PostgreSQL sessions submit the same deposit request with the same idempotency key and payload.
2. Both calls must succeed, with exactly one returning an idempotent replay.
3. A subsequent retry reuses that committed key with a different amount.
4. The changed payload must fail specifically with `idempotency_key_payload_mismatch`, even when the wallet has no remaining balance.
5. The final ledger/contract count assertions ensure the rejected retry did not create another transaction or contract.

The shell fixture accepts an optional amount argument for this negative case. The Node contract test now asserts that the SQL concurrency fixture includes the mismatch scenario.
The read-only reserve diagnostic was also extended to report generic bank asset accounts and whether the ledger schema can distinguish reserve assets from other assets. Executing the updated diagnostic against production returned 0 bank asset accounts and 0 reserve-classification columns; it remains SELECT-only.

Changed files:
- `tests/sql/bank-contracts-concurrency.integration.sh`
- `tests/bank-contract-concurrency.test.js`
- `supabase/diagnostics/bank_reserve_readiness_audit.sql`
- `tests/bank-reserve-readiness-audit.test.js`

## Verification

- Financial-ledger workflow: [run 51526487821](https://github.com/dikijkot965-cpu/Rim/actions/runs/51526487821) — **success**.
- Its PostgreSQL 17 job passed the staged bank-contract lifecycle, separate-session deposit idempotency/double-spend fixture, owner-issued currency fixture, hold-history fixture, username marketplace, RIM Market, deposit lifecycle, loan lifecycle, RCB policy integration and focused Market/securities contract tests.
- No production migration was applied. Passing disposable PostgreSQL integration tests does not promote staged SQL or make those RPCs available in production.

## Remaining activation boundaries

- Bank deposit/loan contracts: tested staged implementation; not deployed to production.
- Central-bank policy: staged tables/RPCs and domain/service code; not deployed to production.
- Bank liquidity/reserve limits: must be connected to the ledger and reviewed before any loan disbursement flow is activated.
- RIM Market and channel securities: staged backend contracts; do not activate against production until settlement, buyer protection, coupon/maturity and schema-equivalence gates are met.
- External payments, fiat deposits/withdrawals, custody and real-world securities are not implemented.
- Broad `supabase db push` remains blocked. Only reviewed, additive, versioned migrations may be considered after live-schema equivalence and isolated replay.

## Next engineering focus

1. Reconcile bank loan disbursement against bank reserve/liquidity policy and ledger account semantics.
2. Complete a function-by-function authorization review for the authenticated SECURITY DEFINER RPC inventory; do not bulk-revoke grants.
3. Add production-shaped tests for reserve limits, bank account freezing, and same-bank concurrent disbursement.
4. Keep production activation blocked until the above controls and the migration/RLS equivalence review are complete.
