# RIM 4.1.8 — Iteration 230

Date: 2026-12-08

## Mainline financial-domain foundation

- Merged PR #76 directly into `main`. Added deterministic financial-account primitives, banking product calculations, bounded overdraft logic and a pure limit-order matching engine for closed-loop virtual units.
- Added `FinancialCoreService` as the authenticated application boundary for account reads, wallet opening, internal transfers, holds, currency definitions and administrator-authorized issuance.
- Added `FinancialLedgerRepository`, which calls explicit Supabase RPC endpoints only. The browser does not insert journal entries or mutate balances directly.
- Added service/adapter tests for fail-closed authentication, exact integer-string serialization, self-transfer rejection, amount/key validation, hold expiry and Supabase error propagation.
- Added a staged PostgreSQL contract under `supabase/staged/financial-core-v1.sql`: private-schema tables, deny-by-default API table access, append-only journal entries, deferred balanced-ledger validation, idempotency, row locking, owner-scoped wallet operations and administrator-gated currency issuance.
- Added implementation and architecture documentation; updated the module map.

## Accounting and production boundary

- This increment is limited to closed-loop virtual units. It does not implement cash deposits, withdrawals, external payment rails, real-world securities, brokerage, custody, redemption, or any mechanism for bypassing financial laws or identity checks.
- The issuer-side asset account is an internal balancing control account, not proof of reserves, collateral, cash backing or a real-world peg.
- The SQL remains staged outside `supabase/migrations/`. The Messenger production database has 157 applied migrations matching the repository ledger, but the existing release gate still requires isolated PostgreSQL 17 replay and full live-schema/security parity review before any production DDL is applied.
- No production financial tables, user accounts, balances, currency supply, or RPCs were created or modified.

## Verification

- Main build run #1570 passed: 1,257/1,257 unit/regression tests and 2/2 Signal Relay integration tests.
- Browser smoke tests, architecture/syntax checks, browser and Cloudflare builds, source packaging, and release-input staging passed.
- GitHub Pages deployment for the matching main commit succeeded.
- The subsequent release-publication step initially failed because this iteration's release-notes file was missing. This file supplies the required release input; the new release workflow run must confirm publication.
