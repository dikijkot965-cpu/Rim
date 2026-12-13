# RIM internal bank credit contracts — staged v1

## Scope and activation state

This implementation is deliberately staged at:

- `supabase/archive/unapplied/20261213170000_rim_bank_loan_contracts_v1.sql`
- `tests/sql/bank-loan-contracts.integration.sql`
- `tests/bank-loan-contract-migration.test.js`

It is **not applied to the production database** and the customer UI must not advertise loans as active until the schema is reviewed and deployed through the normal migration process.

The implementation models credit inside RIM's existing internal ledger. It does not represent a regulated credit institution, a cash loan, a payment-provider settlement, a credit bureau decision, or an external bank transfer. The current v1 has no underwriting/scoring, no liquidity/capital adequacy limit, no external cash payout, and no collection against a real bank account.

RUB and legacy RUB-RIM are rejected by the loan product trigger and by loan origination. The internal ledger cannot create the impression that a real-ruble loan has been paid out.

## Production activation gate

Keep this migration under `archive/unapplied` until all of the following are complete:

- a reviewed production-schema diff and a clean replay against a production-shaped database;
- bank liquidity, reserve and capital limits with an auditable funding source;
- borrower eligibility/underwriting rules and product-level exposure limits;
- early principal repayment with an exact payoff quote and future-schedule recast;
- customer-facing RPC integration, including the first-payment date and clear confirmation of internal-only settlement;
- operational monitoring, reconciliation and rollback procedures.

The current staged engine is a tested internal ledger prototype, not a production-ready lending service. Passing the disposable PostgreSQL fixture does not authorize applying this migration to the live database.

## Contract lifecycle

1. A borrower selects an active loan product of an active bank.
2. The server validates product bounds, currency, fee, and the request's idempotency key.
3. The server creates/locks the borrower's internal wallet and the bank's loan-receivable asset account.
4. A single pending financial transaction posts the principal receivable and credits the borrower with principal less the origination fee. The fee is posted to bank income.
5. The server validates and snapshots the first payment date (from today through one month ahead), then generates all monthly installments from that date.
6. Each installment separates principal and interest. The final installment absorbs integer-rounding remainder so the schedule principal totals exactly to the contract principal.

## Repayment allocation

Repayment is accepted only against installments due on or before the current date. The v1 intentionally rejects amounts above the currently due total; it does not yet execute early principal prepayment or recast future installments. Loan products that set early repayment to true are rejected by the staged product guard, so the catalogue cannot promise a feature that the repayment engine does not yet implement.

For a payment against due installments, allocation order is:

1. assessed late fees;
2. scheduled interest;
3. scheduled principal.

Late fees are assessed once per overdue installment, use integer minor units with half-even rounding, and are bounded by the contract's remaining maximum late-fee allowance. Partial payments retain paid-to-date amounts per installment. The borrower cannot pay more than the current due total or spend funds reserved by active wallet holds.

## Ledger model

- Loan origination: debit bank loan-receivable asset; credit borrower wallet liability for net proceeds; credit bank income for any origination fee.
- Repayment: debit borrower wallet liability; credit bank loan-receivable asset for principal; credit bank income for interest and any assessed late fee.
- Every transaction is required to balance by currency before commit.
- Posted transactions and financial entries remain append-only under the existing ledger guards.
- Contract terms and scheduled principal/interest/due dates are immutable after origination; paid-to-date amounts can only increase, late-fee assessments cannot be rewritten, and contract/schedule rows cannot be deleted. These guards also protect against accidental privileged-service updates.
- Contract and installment tables are private. Authenticated access is only through owner-scoped RPCs.

## RPC surface

- `rim_bank_open_loan(product_id, principal_minor_units, first_payment_due_date, idempotency_key)`
- `rim_bank_my_loans(limit)`
- `rim_bank_loan_schedule(contract_id)`
- `rim_bank_repay_loan(contract_id, amount_minor_units, idempotency_key)`

All RPCs use a pinned search path, authenticate the caller, and are granted to `authenticated` only. Open and repayment calls serialize same-key retries with transaction-scoped advisory locks.

## Validation

The PostgreSQL 17 integration fixture uses disposable schemas and test users. It verifies:

- internal currency and bank/product setup;
- RUB loan product rejection;
- net disbursement after origination fee;
- exact principal reconciliation across amortization schedule;
- borrower-only history and schedule access;
- overdue fee assessment and payment allocation;
- repayment idempotency;
- wallet debit and balanced journal;
- lifecycle audit events and private table/RPC ACLs.

Production migration application, real cash settlement, underwriting, bank liquidity controls, and early repayment remain out of scope.
