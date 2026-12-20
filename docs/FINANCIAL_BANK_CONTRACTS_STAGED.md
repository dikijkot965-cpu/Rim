# Bank deposits and loan contracts — staged implementation

**Status:** staged proposal; not a production migration.  
**Scope:** virtual, closed-loop RIM balances only. No real-money deposits, cash-out, payment rails, card processing, custody or external bank integration.

## Components

- `src/application/banking-service.js` validates customer and bank contract commands.
- `src/infrastructure/supabase/banking-repository.js` maps commands to authenticated Supabase RPCs.
- `supabase/staged/bank-contracts-v1.sql` defines private deposit, loan-application, loan-contract and installment tables plus the public RPC boundary.
- `tests/banking-contract-service.test.js` checks application-boundary validation and RPC mapping.
- `tests/banking-contracts-migration-contract.test.js` checks staged-only status, RLS, grants, pinned function search paths and role-separation invariants.
- `tests/sql/bank-contracts.integration.sql` exercises the full lifecycle in disposable PostgreSQL.

## Supported application operations

### Deposits

- Open a deposit from an active bank product.
- List the authenticated user's deposits.
- Close an eligible deposit and settle principal, interest and any configured early-withdrawal penalty.

### Loans

- Submit a loan application.
- List the authenticated user's applications.
- List applications for a bank where the caller has the required bank role.
- Approve or decline an application with a recorded review note.
- List a borrower's contracts and installment schedule.
- Request a payoff quote.
- Repay an installment or perform an eligible early payoff.

The service rejects non-canonical monetary inputs, floating-point values, booleans, zero/negative values and amounts above PostgreSQL's signed `bigint` limit. Amounts are passed to PostgreSQL as base-10 integer strings in currency-specific minor units. Writes require bounded idempotency keys. Loan due dates must be valid ISO calendar dates and cannot be in the past.

## Database and security invariants

The staged SQL is designed to preserve these boundaries:

1. Contract and installment tables remain in the private schema with RLS enabled and no direct table grants to API roles.
2. Public RPCs are `SECURITY DEFINER` with a pinned `search_path`; execute privileges are revoked broadly and granted only to `authenticated`.
3. Every command derives the actor from `auth.uid()`; client-supplied actor IDs are not authoritative.
4. Bank-side application review checks bank permissions and prevents an applicant from reviewing their own application.
5. Deposit and loan disbursement/repayment operations use the existing financial journal rather than directly editing wallet balances.
6. Idempotency records are bound to request payload hashes; conflicting reuse is rejected.
7. Account rows are locked in deterministic order and available funds account for active holds.
8. Deposit terms are snapshotted into the contract so later catalogue edits do not rewrite an existing agreement.
9. Currency supply caps and product limits are checked inside the database transaction.

## Validation

The financial integration workflow creates a separate disposable PostgreSQL 17 database, applies the financial-core and banking-directory test fixture, then applies the staged bank-contract SQL and runs the contract lifecycle assertions.

Focused JavaScript checks:

```bash
node --test tests/banking-contract-service.test.js tests/banking-contracts-migration-contract.test.js
```

The PostgreSQL lifecycle fixture is run by GitHub Actions through:

```bash
createdb --host 127.0.0.1 --username postgres rim_bank_contracts_test
psql --host 127.0.0.1 --username postgres --dbname rim_bank_contracts_test \
  --set ON_ERROR_STOP=1 --file tests/sql/financial-core-ledger.integration.sql
psql --host 127.0.0.1 --username postgres --dbname rim_bank_contracts_test \
  --set ON_ERROR_STOP=1 --file tests/sql/bank-contracts.integration.sql
```

Set `PGPASSWORD` or use another approved local PostgreSQL authentication method. These commands must run only against a fresh disposable PostgreSQL 17 database. The second fixture includes the staged SQL file.

## Deployment boundary and remaining work

- The SQL remains under `supabase/staged/`; it is not promoted into `supabase/migrations/`.
- CI validation does not imply that the migration has been applied to any Supabase project.
- No production database mutation or deployment is included.
- The banking workspace now exposes active-bank product discovery, deposit opening/closure, loan applications, borrower contract/application lists, installment schedules, partial/full next-installment repayment and server-quoted early payoff when the accepted contract permits it, plus a bank-side application review queue. Product-management controls distinguish deposit managers from credit managers. Review controls are shown only to the bank roles allowed by the database boundary; the applicant cannot review their own application. Contract actions remain disabled until the authenticated contract RPCs are detected.
- The customer-facing workspace calls the authenticated RPC adapters, but the staged SQL must still be promoted and deployed before these actions can work against production Supabase.
- Before production promotion, review the final SQL against the live migration ledger, obtain explicit deployment authorization, apply it through a versioned migration, verify RLS against the deployed schema and test rollback/recovery procedures.
