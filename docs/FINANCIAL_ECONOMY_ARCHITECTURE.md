# RIM digital economy — architecture baseline

Date: 2026-12-20  
Baseline: `main`; financial-domain implementation is additive. RIN/model orchestration is excluded.

## Current implementation status — 2026-12-20

The 2026-12-08 section below records the original design baseline; it is not a statement that the current repository still lacks persistence or RPCs.

- The repository now contains the financial core, currency/account/ledger domain modules, Supabase repositories and authenticated financial RPCs.
- Versioned migrations exist for the financial core, exchange and bank directory. The exact deployed Supabase state must still be checked against the production migration ledger before any release or schema promotion.
- The banking workspace currently supports bank discovery and bank-product management.
- Deposit and loan contract RPCs and private contract tables are being added as a staged proposal in `supabase/staged/bank-contracts-v1.sql`. The application/repository adapters and PostgreSQL 17 lifecycle fixture are documented in [FINANCIAL_BANK_CONTRACTS_STAGED.md](FINANCIAL_BANK_CONTRACTS_STAGED.md).
- The staged bank-contract SQL is not a production migration and is not included in the executable `supabase/migrations/` directory. CI applies it only to a disposable database.
- Customer-facing contract forms, bank review controls and production migration promotion remain outstanding.
- The economy remains a closed-loop virtual ledger. No real-money funding, cash-out, payment-provider settlement or external securities custody is implemented.

## Original decision (2026-12-08)

RIM's economy is a separate modular domain inside the existing messenger. Its source of truth will be an append-only double-entry journal, not independently mutable wallet balances. The initial code increment implements pure exact-arithmetic and journal invariants only; it does not yet create persistent accounts, issue currencies, expose financial RPCs, or alter production Supabase.

## Scope

Included in the broader workstream: internal currencies, ledger, wallet projections, internal transfers, fee accounts, central-bank and treasury simulation, private-bank simulation, virtual deposits and credit contracts, virtual securities and exchange matching, channel revenue, donations, subscriptions, dividends, administration, audit, analytics, notifications, developer API and separately scoped MCP authorization.

Excluded: RIN, model providers, prompts, inference, training, real-world bank accounts, real-money funding or cash-out, card processing, payment-provider credentials, brokerage/custody, real securities and promises of returns.

`RUB-RIM` and `LUNA` are internal units only. A displayed ratio such as 1 LUNA = 1 RUB-RIM is a nominal in-app reference, not a peg, reserve guarantee or redemption promise. Shares and bonds are virtual simulation instruments inside RIM.

## Non-negotiable invariants

1. Store amounts as PostgreSQL `bigint` minor units; serialize as base-10 strings. Never use floating point for money.
2. Every posted journal balances debits and credits independently for each currency.
3. Idempotency claim, funds check, journal posting and balance projection update are one database transaction.
4. Every mutating command has a unique idempotency key; retries cannot post twice.
5. Client roles cannot insert/update/delete ledger rows or account balances.
6. Posted entries are immutable. Corrections use linked compensating transactions.
7. FX uses explicit clearing accounts and separately balanced currency legs.
8. Concurrent posting locks accounts in deterministic ID order and rechecks available funds.
9. Central bank, treasury, commercial banks, issuers and platform fee accounts are distinct principals.
10. Privileged actions record actor, authority, reason, request ID, before/after values and linked journal IDs.
11. Financial services cannot access E2E keys or protected message content.
12. The initial system is closed-loop; no external settlement or real-money conversion.

## Module boundaries

- `src/domain/money.js`: currency-code validation, integer minor units, exact decimal parsing/formatting, arithmetic and rational rounding.
- `src/domain/ledger.js`: journal validation and balanced internal transfer construction.
- `src/domain/financial-account.js`: account metadata, normal-side balances, spendable-balance calculation, overdraft policy and hold lifecycle transitions.
- `src/domain/currency.js`: currency definitions, issuer-only capped issuance, independent transfer/trading flags and exact expiring FX quotes.
- `src/application/financial-core-service.js`: implemented command orchestration, authenticated context and idempotent repository calls.
- `src/infrastructure/supabase/financial-ledger-repository.js`: implemented RPC adapter; no direct balance mutation.
- `src/application/banking-service.js` and `src/infrastructure/supabase/banking-repository.js`: bank directory/product operations plus the staged deposit/loan contract API described in `FINANCIAL_BANK_CONTRACTS_STAGED.md`.
- `supabase/migrations/`: versioned financial-core, exchange and banking-directory schema. The separate bank-contract proposal remains in `supabase/staged/` pending promotion gates.
- `tests/financial-domain.test.js`: deterministic unit coverage.

The existing Zladen wallet/ledger is a separate game-points subsystem and remains unchanged.

## Release gates for persistence

- Reconcile local migrations with live schema; no blanket `db push`.
- PostgreSQL tests prove atomicity, rollback, idempotency and concurrent-spend behavior.
- RLS, table grants, function EXECUTE grants and service-role boundaries are reviewed.
- A reconciliation query detects per-account/per-currency imbalance.
- Compensating-entry reversal is tested.
- Browser and Android acceptance cover wallet screens before enabling them.

## Original limitations (2026-12-08)

The initial increment implemented only pure money, journal, account/hold, currency-definition, issuance-policy and FX-quote domain rules. Its limitations are historical and are superseded by the current implementation status at the top of this document. The economy remains virtual and closed-loop; no real-money payment flows or external settlement are claimed.


## Financial core application boundary — 2026-12-08 (historical snapshot)

The application service and Supabase repository adapter are now implemented. The service validates authenticated context and canonical integer-string payloads; the repository uses named RPCs only and never writes account balances directly. The corresponding SQL is staged under `supabase/staged/financial-core-v1.sql`, outside the executable migration directory until isolated replay and live-schema parity review pass. The SQL proposal uses a private schema, default-deny table grants, owner-scoped authenticated RPCs, administrator-gated issuance, deferred balanced-journal checks, immutable entries, idempotency and account row locks. It is not production-applied.
## Banking, treasury and risk calculation models — 2026-12-09

`src/domain/banking-operations.js` adds pure domain calculations for affordability screening, payment calendar status, reserve adequacy, collateralized central-bank refinancing capacity, treasury bond cashflows, exchange fees, deterministic dividend apportionment, interbank net positions and bank risk metrics. Money remains integer minor units and ratios are returned in basis points. The functions do not imply that contracts, automatic accrual, payments, settlement or securities custody are already live: those require transactional persistence, database-side authorization, idempotency, append-only journal postings, scheduled execution, reconciliation and operational controls.


## Central-bank monetary-policy domain — 2026-12-12

`src/domain/central-bank-policy.js` adds deterministic, exact-arithmetic policy decision snapshots, an interest-rate corridor, bounded policy-rate pass-through proposals for bank deposit/loan products, open-market liquidity direction calculations, and standing-facility interest quotes. All amounts use integer minor units and all rates use basis points. Product-rate proposals are sorted and immutable; they do not mutate product catalogues or existing customer contracts. This is a pure domain layer only: it does not persist RCB decisions, authorize issuance, post Ledger entries, or expose a central-bank administration UI. Those operations require separate server-authorized RPCs, append-only audit events, migration replay and production schema-parity gates.


## RCB authority and policy persistence proposal — 2026-12-12

`supabase/staged/central-bank-policy-v1.sql` defines a not-yet-deployed persistence proposal for RCB official appointments, a single active chair, immutable per-currency policy decision history, policy-rate corridor constraints, idempotent decision recording and append-only administrative audit events. The existing platform `superadmin` role is the only authority allowed to appoint/revoke RCB officials; only the separately appointed active RCB chair may record monetary-policy decisions. Authenticated users can read policy history through a bounded RPC, while direct table access is revoked and RLS is enabled. The SQL remains staged because the repository's complete migration replay is currently blocked by pre-migration baseline objects; it must not be copied into executable migrations or applied to production until a complete isolated replay and exact production schema/permission parity are established.


## RCB application and repository boundary — 2026-12-12

`CentralBankPolicyService` validates authenticated command input, currency codes, integer basis-point bounds, rate-corridor ordering, timezone-qualified effective timestamps, reasons and idempotency keys. `CentralBankPolicyRepository` uses only the two named RCB RPCs; it never writes private tables directly and never accepts a caller-supplied actor identity. PostgreSQL appointment checks remain authoritative. The adapter will return an RPC-unavailable error until the staged SQL is safely promoted through the migration process; no RCB UI currently exposes it.


## RCB reserve compliance assessment — 2026-12-12

The RCB domain now aggregates reserve compliance for multiple banks against a single currency-scoped policy decision. It deliberately reuses the existing exact-arithmetic `calculateReserveRequirement` banking primitive, sorts results deterministically, reports per-bank and aggregate required/actual reserves, shortfalls and surpluses, and rejects duplicate bank IDs or mixed currencies. Input balances and deposit liabilities must come from posted ledger-derived positions; the calculation does not create reserves or persist regulatory reports.


## Production ledger boundary for RCB reserve reporting — 2026-12-22

The read-only production schema audit found one bank-directory record, but no bank-owned rows in `rim_private.financial_accounts`. The live database has three financial accounts: two `central_bank` asset accounts (legacy LUN and RUB-RIM) and one user liability account (legacy LUN). There are no posted Ledger entries. The target platform currency code is `LUNA`; a staged normalization migration preserves both account UUIDs, creates the canonical LUNA catalogue row, retires LUN, and aborts if any ledger entries, holds, cash requests, payment instructions, bank products or exchange markets still reference LUN. It has not been applied to production. Consequently, `assessBankReserveCompliance` is a tested exact-arithmetic domain calculation only; no live RCB reserve report or regulatory compliance claim is exposed. A server-side report must wait for bank chart-of-accounts creation and actual deposit/loan contract posting through the Ledger.


## Bank and RCB reserve-readiness diagnostic — 2026-12-13

`supabase/diagnostics/bank_reserve_readiness_audit.sql` is a read-only production diagnostic for the next bank-accounting integration. It reports posted Ledger normal-side balances by owner/account type/currency, bank-directory and posted-transaction counts, and whether the staged deposit, loan and RCB persistence tables exist. The matching static test prevents DDL/DML or permission changes from entering this diagnostic. It does not create reserve accounts or infer reserves from generic bank assets: an actual reserve report still requires a separately classified bank reserve asset and its corresponding central-bank liability/settlement postings. The diagnostic is not an executable migration and has not been applied to production.


## Owner-scoped reserve history — 2026-12-22

The wallet now has a read-only owner-scoped hold-history adapter and a reserve list/release UI. The corresponding `rim_finance_my_holds()` RPC is staged under `supabase/archive/unapplied/`, uses a pinned search path, derives ownership from `auth.uid()`, returns at most 100 records, and grants execution only to authenticated users. Direct table access remains denied. Until the migration is promoted through the full schema-parity gate, the wallet explicitly disables new reservations rather than allowing users to lock funds without a visible release path. The disposable PostgreSQL integration test verifies owner isolation, active/released states and non-owner release rejection.


## RCB workspace and activation boundary — 2026-12-22

A separate RCB workspace now exposes the existing monetary-policy service: policy history, key rate, reserve ratio, deposit/lending facility rates, effective time, reason, and superadmin-controlled official appointments. The appointment form is revealed only after the authenticated `rim_rcb_can_manage_officials()` capability RPC returns true. The policy decision form is separately revealed only to an active chair through `rim_rcb_can_record_policy()`; `rim_rcb_set_official()` independently rechecks the superadmin role on the server. The UI loads RCB only when its workspace is selected; wallet, exchange and bank data are no longer all refreshed on every open. Controls remain disabled until the versioned RCB migration and canonical LUNA currency are present. The RCB migration is staged/unapplied and is tested on disposable PostgreSQL 17; no production schema change has been made.


## RCB workspace and activation boundary — 2026-12-22

A separate RCB workspace now exposes the existing monetary-policy service: policy history, key rate, reserve ratio, deposit/lending facility rates, effective time, reason, and superadmin-controlled official appointments. The UI loads RCB only when its workspace is selected; wallet, exchange and bank data are no longer all refreshed on every open. Controls remain disabled until the versioned RCB migration and canonical LUNA currency are present. The RCB migration is staged/unapplied and is tested on disposable PostgreSQL 17; no production schema change has been made.
