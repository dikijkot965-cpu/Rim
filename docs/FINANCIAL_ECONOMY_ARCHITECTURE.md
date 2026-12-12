# RIM digital economy — architecture baseline

Date: 2026-12-08  
Baseline: `main`; financial-domain implementation is additive. RIN/model orchestration is excluded.

## Decision

RIM's economy is a separate modular domain inside the existing messenger. Its production source of truth is the private append-only double-entry journal, not independently mutable wallet balances. The production baseline includes internal currencies, user accounts, transfers, holds, issuance, currency order-book trading, bank directory and bank product catalogues. Customer deposit/loan contracts are implemented in a staged PostgreSQL proposal and wired application/UI code, but are not production-enabled until the migration is generated, replayed and approved.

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
- Future `src/application/financial-core-service.js`: command orchestration, authorization context and idempotent repository calls.
- Future `src/infrastructure/supabase/financial-ledger-repository.js`: RPC adapter; no direct balance mutation.
- Future additive SQL migrations: accounts, currencies, transactions, entries, holds, constraints, indexes, grants and narrowly scoped RPCs.
- `tests/financial-domain.test.js`: deterministic unit coverage.

The existing Zladen wallet/ledger is a separate game-points subsystem and remains unchanged.

## Release gates for persistence

- Reconcile local migrations with live schema; no blanket `db push`.
- PostgreSQL tests prove atomicity, rollback, idempotency and concurrent-spend behavior.
- RLS, table grants, function EXECUTE grants and service-role boundaries are reviewed.
- A reconciliation query detects per-account/per-currency imbalance.
- Compensating-entry reversal is tested.
- Browser and Android acceptance cover wallet screens before enabling them.

## Current limitations

Production already contains the private ledger, currencies, accounts, transfers, holds, issuance, internal FX order book, bank directory and product catalogues. The bank contract v1 work adds deposit opening/closure, loan applications, manager review/disbursement, installment schedules and repayments to the application layer, with corresponding SQL staged outside the executable migrations directory. These contract RPCs are not live in production until the migration gate is cleared. External cash funding/withdrawal, payment providers, bank settlement/reconciliation, securities, RCB policy, username marketplace and channel monetization remain unimplemented. No economy throughput or overall RIM capacity claim is made.


## Financial core application boundary — 2026-12-08

The application service and Supabase repository adapter are now implemented. The service validates authenticated context and canonical integer-string payloads; the repository uses named RPCs only and never writes account balances directly. The corresponding SQL is staged under `supabase/staged/financial-core-v1.sql`, outside the executable migration directory until isolated replay and live-schema parity review pass. The SQL proposal uses a private schema, default-deny table grants, owner-scoped authenticated RPCs, administrator-gated issuance, deferred balanced-journal checks, immutable entries, idempotency and account row locks. It is not production-applied.
## Banking, treasury and risk calculation models — 2026-12-09

`src/domain/banking-operations.js` adds pure domain calculations for affordability screening, payment calendar status, reserve adequacy, collateralized central-bank refinancing capacity, treasury bond cashflows, exchange fees, deterministic dividend apportionment, interbank net positions and bank risk metrics. Money remains integer minor units and ratios are returned in basis points. The functions do not imply that contracts, automatic accrual, payments, settlement or securities custody are already live: those require transactional persistence, database-side authorization, idempotency, append-only journal postings, scheduled execution, reconciliation and operational controls.


## Operational banking contracts — 2026-12-11

The current branch adds authenticated customer flows for opening/closing virtual deposits, submitting loan applications, bank-staff review and disbursement, persisted installment schedules, late-fee assessment and partial installment repayments. Amounts remain bigint minor units; postings use the existing immutable financial journal and idempotency keys. Bank staff and audit controls are exposed in the bank workspace, and public active bank products can be browsed by customers rather than only by bank owners.

The SQL is staged at `supabase/staged/bank-contracts-v1.sql`, with a disposable PostgreSQL 17 integration fixture at `tests/sql/bank-contracts.integration.sql`. It is deliberately not in `supabase/migrations/`: the repository's Supabase CLI migration-generation prerequisite and production schema parity gate have not been satisfied. Do not treat the new contract RPCs as deployed. The current installment repayment path supports full or partial payment of the next scheduled installment; full early payoff/re-amortization is not implemented. Deposit interest is settled on close; there is no background daily accrual worker.

The same branch adds issuer-owned private virtual currencies: an authenticated user can create up to ten currencies, choose 0–6 fractional digits and an optional supply cap, view their own issued-currency catalogue, and issue units to another account. Issuer ownership, supply caps, idempotency and double-entry postings are enforced by PostgreSQL; ordinary users cannot issue another user's currency. The SQL proposal is staged at `supabase/staged/user-currencies-v1.sql`, with a disposable PostgreSQL 17 integration fixture at `tests/sql/user-currencies.integration.sql`. The user-currency controls also fail closed when these RPCs are missing.

This remains a closed-loop virtual banking simulation. It does not move real funds or represent a licensed deposit-taking or lending institution.


### Deposit contract term immutability — 2026-12-12

A deposit contract snapshots its annual rate, term length, day-count basis, compounding mode, early-withdrawal permission and penalty basis points at opening. Maturity settlement reads only these contract fields; subsequent edits to the bank's public deposit-product catalogue cannot retroactively alter an accepted customer's contract. The disposable PostgreSQL integration test mutates the source product after opening and verifies settlement still uses the original terms. The schema and settlement change remain staged with the rest of bank-contract v1 until the migration-generation and production-parity gates pass.


### Loan offer and contract term immutability — 2026-12-12

Loan applications snapshot the rate, term, repayment method, origination fee and late-fee limits displayed when the application is submitted. Approval builds the amortization schedule from that application snapshot and copies the accepted terms into the resulting loan contract. Repayment uses the contract's stored late-fee rules, not the current catalogue row. This prevents a bank product edit between application, approval and repayment from silently repricing an existing applicant or borrower. The PostgreSQL integration fixture changes the loan product after application and verifies that the original schedule, origination fee and late-fee rules remain effective.


### Exact deposit maturity boundary — 2026-12-12

Deposit maturity is measured using complete elapsed 24-hour periods capped at the contract's stored maturity timestamp. Calendar-date changes no longer count as elapsed term: a one-day deposit opened one second before midnight cannot be closed as matured one second after midnight. Early-withdrawal eligibility and interest day-count use the same elapsed-time basis. A PostgreSQL integration case creates this boundary condition and verifies that the attempted early close fails without changing contract state.


### Zero-interest deposit settlement — 2026-12-12

The ledger enforces strictly positive entry amounts. Deposit closure now writes principal and payout entries unconditionally but writes interest-expense and penalty-income entries only when their amounts are positive. This supports zero-rate deposits and small balances whose rounded interest is zero without attempting an invalid zero-value posting. A PostgreSQL integration case opens and closes a 0% deposit and verifies the principal payout.


### Banking command replay after catalogue changes — 2026-12-12

Deposit-opening and loan-application idempotency checks now run before current product-availability validation. A retry of an already accepted command returns its original contract/application result even if the bank has since paused the catalogue product. New commands still require an active bank and product. PostgreSQL integration coverage pauses each product after the first successful command, retries with the same key and payload, and then restores product availability for subsequent lifecycle tests.


### Deposit-open replay state accuracy — 2026-12-12

An idempotent retry of the original deposit-opening command now returns the contract's current persisted status. Replaying the opening key after the deposit has already been closed reports `closed`, not a stale hard-coded `active` status. The PostgreSQL lifecycle test closes a deposit and then replays its opening command to verify the response remains consistent with the contract row.


### Concurrent banking retries — 2026-12-12

Deposit opening and loan application now lock the referenced product row and repeat the idempotency lookup after acquiring that lock. This closes the race where two identical requests begin together and the second waits behind the first: after the first commits, the second observes and returns the original record before a concurrent product pause can reject the retry. Bank status is checked under a share lock for new commands, preventing status changes from racing the availability decision.


### Early loan payoff — 2026-12-12

The staged bank-contract proposal now includes a borrower-only payoff quote and atomic early-settlement RPC. The quote includes outstanding principal, scheduled interest already due (through the current date), and late fees due under the accepted contract terms. Future scheduled interest is explicitly waived rather than charged as if earned. Settlement locks the contract, installments and ledger accounts; checks spendable funds after active holds; posts one balanced journal transaction; closes the contract and installment states; reduces currency supply by repaid principal; and records the waived future interest in the audit event. The payoff command is idempotent and does not accept a client-supplied amount. These RPCs remain staged and are not production-enabled.

The payoff path also preserves the bank product's early-repayment permission as an immutable application and contract snapshot. A product catalogue edit after application cannot revoke or grant the accepted borrower's payoff right; quote and settlement both enforce the stored contract flag.

The payoff operation records future unearned interest as an explicit per-installment waiver, with a database check preventing interest paid plus interest waived from exceeding the scheduled amount. The borrower schedule exposes the waived amount separately; the aggregate waiver also remains in the audit record. The quote is indicative only: the payoff RPC recomputes all amounts under the contract and installment locks at settlement time.


### Private issuer account classification — 2026-12-12

Private virtual-currency issuance uses an account whose owner principal is `issuer`, not `central_bank`. The issuer UUID remains the owner ID, while the central-bank principal is reserved for the actual RCB institution. This distinction is required for correct central-bank balance aggregation, institutional reporting and future issuer controls. The disposable PostgreSQL integration test asserts both the expected issuer account and the absence of a central-bank account for that issuer/currency pair.

### Local migration replay blocker — 2026-12-12

The current full-history replay is not yet reproducible from an empty local Supabase stack. The first tracked migration attempts to alter `public.profiles` and `public.user_settings`, but those base tables predate the tracked migration history and are not created by any earlier migration. They exist in the live project. Reconstruct the initial production schema baseline (including constraints, indexes, triggers, grants and RLS) before allowing the full-history migration-generation workflow to promote staged finance SQL. This does not authorize applying a reconstructed baseline to production; production schema parity and the existing deployment gate remain mandatory.
