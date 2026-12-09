# ADR-0004: Bank directory and product catalogue boundary

- **Status:** Accepted and deployed
- **Date:** 2026-12-09
- **Scope:** Closed-loop RIM virtual economy; bank registration, staff permissions and deposit/loan product definitions only

## Context

RIM already has a private double-entry virtual-currency ledger and pure deterministic deposit/loan calculation functions. It did not have persistent bank entities, bank staff roles, or server-authorized product catalogues.

## Decisions

1. Banks are records in the non-exposed `rim_private` schema. Browser clients never receive direct table grants.
2. Every bank starts in `pending_review`; only a platform administrator can activate, pause, place into resolution, or close it.
3. Bank owners are created atomically with the bank and receive the immutable `owner` role.
4. Staff permissions are explicit: owner, chair, director, credit manager, cashier, analyst and auditor. Product creation is role-gated in PostgreSQL.
5. Deposit and loan products use integer minor units, basis-point rates and bounded term/rate parameters. The existing pure domain module remains the calculation authority.
6. Every management mutation writes an append-only bank audit event.
7. All public RPCs pin `search_path`, derive identity from `auth.uid()`, revoke PUBLIC/anon execution and grant only authenticated execution.
8. This release does not accept deposits, originate loans, accrue interest, move balances, or connect external payment rails. Those operations require a separate transactional settlement design against the existing Ledger.

## Consequences

- A bank can be created, reviewed, staffed and configured without changing the existing finance ledger or E2E code.
- Public users can discover only active banks and active products.
- Product status cannot become active until the bank itself is active.
- Next implementation milestone: bank deposit contracts and loan servicing with atomic Ledger postings, holds, idempotency, due-date processing and rollback tests.

## Verification

- Production migration `20261209063034_rim_banking_directory_v1` applied to PostgreSQL 17.11.
- Production catalog query: 5/5 bank tables have RLS; 12/12 bank RPCs are executable by authenticated; 0/12 by anon; 12/12 SECURITY DEFINER RPCs pin `search_path`.
- Full application tests and browser acceptance are pending the GitHub source commit and CI run.
