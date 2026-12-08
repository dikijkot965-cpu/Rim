# ADR-0003: Deterministic banking and exchange domain engines

- **Status:** Accepted for pure-domain modeling; persistence and settlement remain deferred
- **Date:** 2026-12-08
- **Scope:** Closed-loop RIM virtual economy only

## Context

The existing financial domain already provides exact minor-unit arithmetic, currency definitions, double-entry journal invariants, account balance calculation, holds and FX quote calculation. It does not yet provide reusable bank-product calculations or deterministic securities order matching.

Financial calculations must not depend on JavaScript floating-point arithmetic. Exchange matching must be deterministic and must not be mistaken for settlement.

## Decisions

1. Monetary values remain integer minor units represented by BigInt.
2. Interest, fee and ratio calculations use integer rational arithmetic with deterministic half-even rounding.
3. Deposit products explicitly define rate, day-count basis, term and simple/daily compounding.
4. Loan products explicitly define nominal annual rate, term, repayment method, origination fee and late-fee limits. Monthly schedules use nominal APR divided by twelve; the final installment clears the exact remaining principal.
5. Loan repayments allocate to fees, penalties, interest and then principal. Any excess remains explicitly unapplied.
6. Overdrafts require a positive explicit cap. A boolean alone can no longer authorize an unlimited negative balance.
7. The order-book domain supports limit orders, price-time priority, partial fills, resting-order price execution, expiry and self-trade prevention.
8. The matcher is pure and deterministic. It does not settle trades, reserve funds, transfer securities, charge fees or persist orders.
9. No financial tables or production migrations are created by this change. Persistence and all financial mutations must later be implemented through audited server-side transactions against the Ledger.
10. The financial system remains a closed-loop virtual economy until separate legal, operational and security review authorizes any real-money integration.

## Consequences

- Banking calculations can be tested independently of database state and UI.
- The order matcher can be exhaustively tested before it is connected to account reservations and ledger settlement.
- The next integration step must provide database-backed idempotency, row locking, immutable journal entries, settlement atomicity and reconciliation.
- Market and bank interfaces must not expose these pure functions as a substitute for server-side authorization.

## Verification

- Focused local Node.js v22.16.0 run: 21/21 tests passed.
- GitHub CI, full repository tests, SQL integration, production schema changes and deployment are not claimed by this ADR.
