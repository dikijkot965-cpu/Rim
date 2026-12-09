# RIM Financial Core — implementation boundary

Date: 2026-12-08. Target: the Messenger Supabase project `xxvcsaomkyknudoaixbs`.

## Delivered to main

- Deterministic deposit/loan product calculations, exact minor-unit arithmetic, capped overdraft rules and pure limit-order matching.
- `FinancialCoreService`: authenticated application boundary for account reads, wallet opening, transfers, holds, currency creation and authorized issuance.
- `FinancialLedgerRepository`: RPC-only Supabase adapter. No browser-side inserts or balance updates.
- Service and adapter tests cover authentication fail-closed behavior, integer-string serialization, idempotency-key validation, self-transfer rejection, hold expiry and error propagation.

## Staged database contract

The SQL in `supabase/staged/financial-core-v1.sql` is a proposed additive schema and RPC contract. It is intentionally outside `supabase/migrations/`: the production migration ledger requires exact parity with the live applied history, and the repository's release gate blocks an unverified `db push`.

The staged design includes private-schema currency definitions, accounts, immutable transactions, append-only entries and holds; deferred per-currency journal-balance validation; RPC-only mutations; idempotent transfers; owner-scoped reads/holds; administrator-gated currency creation and issuance; explicit function grants; and row locking before balance checks.

## Live database verification

- The Messenger project was identified by its existing profiles, conversations, E2E and RIM tables. The other connected project is a separate Studio/render-queue database and must not receive Messenger financial schema.
- The Messenger project reports PostgreSQL 17.11 and 157 applied migrations, matching the repository ledger's 157 source files.
- Live table inventory confirms `profiles.id` and `app_user_roles.user_id` reference `auth.users.id`; `app_user_roles.role` supports `admin` and `superadmin`.
- Supabase security issues query returned no warning-level findings at this check.
- No production DDL, seed data, balances, or user accounts were changed in this implementation pass.

## Database hardening added in this validation pass

- Added a deferred transaction-row constraint trigger so a transaction cannot reach or be inserted as `posted` without a balanced journal.
- Transfers and holds now fail closed when the user's account is frozen or closed.
- Issuance verifies the target exists in `auth.users`, checks that both control accounts exist, and rejects frozen recipient accounts.
- Hold idempotency fingerprints use epoch time rather than session-dependent timestamp text.
- Added a disposable PostgreSQL 17 integration fixture covering authenticated RPCs, idempotency, ledger balances, holds, role grants, immutable journal rows, account-state enforcement and supply caps.

## Remaining release gates

1. Run the PostgreSQL 17 CI fixture and fix any SQL/runtime failures it exposes.
2. Add true multi-session concurrency coverage for transfers competing with transfers and holds.
3. Run Supabase security/performance advisors and inspect every new function's owner, search_path and effective EXECUTE ACL.
4. Compare the exact proposed schema against production and only then promote the staged SQL to a timestamped migration.
5. Update the migration ledger only after the migration is actually applied and independently verified.
6. Wire wallet UI only after the RPC contract has passed the database release gates.

## Accounting and safety notes

Amounts are signed 64-bit PostgreSQL minor units and cross the JavaScript boundary as decimal strings. The issuer-side asset account is an internal balancing control account, not proof of cash reserves, collateral, redemption or a real-world peg. All units remain closed-loop virtual units. No real-money deposits, withdrawals, payment providers, external settlement, brokerage or custody are part of this design.
## Banking operations domain models — 2026-12-09

Added deterministic, exact-minor-unit domain functions for loan affordability screening (policy check only, not an approval), installment status calendars, reserve requirements, collateral-haircut refinancing capacity, treasury coupon/redemption cashflows, bounded exchange fees, largest-remainder dividend allocation, zero-sum interbank netting, and bank risk indicators (liquidity coverage, capital adequacy, NPL and depositor concentration). These functions are pure calculations and do not post journal entries, create legal contracts, move funds, or schedule database jobs. They are intended as tested building blocks for the later RPC-backed contract and settlement workflows.

The banking product preview now offers only active products; draft, paused and retired products remain visible in the bank catalogue but cannot be selected for customer calculations. The full unit suite previously exposed a stale RIN feedback contract test after the handler was extracted into `feedback.js`; the test now follows the extracted implementation instead of asserting obsolete inline code.
