# ADR-0001: closed-loop financial core and double-entry ledger

- **Status:** Accepted as the implementation baseline
- **Date:** 2026-12-08
- **Scope:** RIM digital economy; RIN excluded

## Context

The economy specification includes multiple currencies, wallets, central-bank and treasury accounts, private banks, channel revenue and a virtual exchange. If each feature mutates a balance independently, the system becomes difficult to reconcile and vulnerable to duplicate or concurrent writes. The existing Zladen wallet/ledger is a points subsystem using signed deltas and balance snapshots; it must not be repurposed as the general financial ledger.

## Decision

1. Create a separate financial domain with a double-entry journal.
2. Represent monetary values as integer minor units and use BigInt in JavaScript.
3. Balance journal entries per currency; FX uses explicit clearing accounts and balanced currency legs.
4. Enforce idempotency and transaction atomicity in PostgreSQL.
5. Treat account balances as projections, never client-writable source-of-truth values.
6. Keep central-bank, treasury, commercial-bank and issuer identities separate.
7. Treat currencies and securities as internal virtual simulation objects, not real-world bank deposits or investments.
8. Keep the initial system closed-loop: no real-money funding, cash-out or payment processor.
9. Preserve the existing Zladen economy unchanged.
10. Do not implement RIN, model APIs or inference in this workstream.

## Consequences

The first code increment is pure domain logic and can be tested without Supabase. Persistent schema, RPCs, RLS and UI remain gated until migration history and live schema are reconciled. Posted entries are corrected through linked compensating transactions, never edited.
