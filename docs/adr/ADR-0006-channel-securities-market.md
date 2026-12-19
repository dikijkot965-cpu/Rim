# ADR-0006: Channel securities use a dedicated position journal and the existing cash Ledger

- **Status:** Proposed; pending isolated PostgreSQL integration and production review
- **Date:** 2026-12-17

## Context

RIM already has a double-entry cash Ledger and a virtual-currency order book. Channel equity and bonds require a second quantity domain: a share/bond unit is not a currency amount and must not be stored as a cash balance.

## Decision

1. Reuse rim_private.financial_accounts, financial_holds, financial_transactions and financial_entries for cash reservations and settlement.
2. Add a dedicated append-only double-entry securities journal for instrument units.
3. Couple cash and securities journal postings inside one PostgreSQL transaction per trade fill.
4. Keep all private position, order and journal tables outside the exposed API surface; expose narrow authenticated RPCs only.
5. Publish only public-safe trade ticks through a SELECT-only Realtime table.
6. Treat channel ownership, issuance rights, order authorization, available cash and available units as server-side decisions.
7. Use integer minor currency units and whole security units. No floating-point money or fractional securities in v1.
8. Keep this virtual economy separate from real-world brokerage, custody and payment systems.

## Consequences

- Existing currency wallets and FX markets remain unchanged.
- Cash and security positions reconcile independently but commit atomically.
- Market depth and trade tape can update in real time without disclosing trader identities.
- Bond coupon schedules, ACT/365 accrual, record-date entitlements, issuer-funded Ledger payouts, maturity principal redemption, order cancellation and security-unit retirement are implemented in a separate staged extension. The extension is not production-applied; underfunded obligations remain queued and retry through pg_cron.

## Rollout

The migration is staged under supabase/archive/unapplied and remains unapplied to production until it passes PostgreSQL 17 replay, two-account integration tests, concurrent-order tests, Supabase advisors and a reviewed production schema diff.
