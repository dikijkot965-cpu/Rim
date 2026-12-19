# Finance and marketplace engineering audit — 2026-12-19

## Repository coverage

- The GitHub branch listing returned 103 branches across two pages.
- The repository search returned 96 pull requests.
- The releases endpoint returned 33 releases.
- Financial branch families were inspected separately, including the original banking/exchange domain branches, iterations 239–246, the operational-banking PR branch and the channel-securities branch.
- The finance-specific branch family includes:
  - `finance/audit-2026-12-10-implementation-boundary`
  - `finance/iteration-001-banking-exchange-domain` and v2/v3
  - `finance/iteration-002-username-uuid-transfer`
  - `finance/iteration-239-tools-workspaces` through `finance/iteration-246-channel-assets-marketplace`
  - `feature/tools-finance-entry-20261209`

## Relevant pull requests and branch decisions

### PR #95 — channel securities and marketplace foundation

- State: merged.
- The merged change introduced the channel securities domain, service/repository contracts, workspace UI and a staged PostgreSQL migration for channel equity/debt instruments and order settlement.
- Current main contains these modules. The securities migration remains outside executable migrations and the workspace correctly reports the server-side activation boundary.
- The bonds UI explicitly reports that automatic coupon payouts are not yet connected. This must not be represented as completed bond servicing.

### PR #88 — operational banking contracts

- State: open; GitHub reported the PR as non-mergeable at inspection time.
- The branch head was `d3a06ea9978c12a94d0767cbe9f7a5074839be7b`, with 180 commits and 25 changed files in the PR metadata.
- Its work includes staged deposit/loan contracts, user-issued currencies, hold history, application/repository methods and PostgreSQL lifecycle tests.
- The branch is substantially behind/diverged from the current main history. A wholesale merge would risk replacing newer main-side financial workspace, securities, central-bank and migration work.
- The current main financial integration workflow already references separate staged deposit and loan contracts, user-owned currency work and hold-history fixtures. The PR is therefore not a safe blind merge candidate. Any remaining unique implementation should be cherry-picked by module only after a fresh current-main comparison and isolated replay.

### Older finance iterations

- The original iteration-001 branch is far behind main and contributes no commits unique to the current comparison; v2 has one unique commit, but its domain and tests are represented in current main.
- Iterations 239 and 240 contain a small number of commits around Tools workspace/navigation and financial pane hardening. They are highly divergent from current main; the corresponding workspace and navigation changes are already present in main.
- Iterations 241–246 were compared against main. Their histories are substantially divergent; no wholesale branch merge was justified. The latest channel-securities implementation was already integrated through PR #95.

## Current implementation state

### Already present in main before this iteration

- Internal Ledger and wallet RPCs with double-entry journal entries, holds, transfers and currency precision.
- Currency exchange order-book infrastructure.
- Banking directory, bank products and bank-management workspace.
- Channel securities application/domain/repository and a securities trading workspace.
- User-owned currency and bank contract work staged outside executable migrations.
- Username marketplace domain validation, but no authoritative global namespace registry or transfer service.

### Added in this iteration

- Staged RIM Market schema and server RPCs for seller registration, administrator approval, product drafts, product moderation, catalogue search, order placement, stock locking, Ledger-backed payment, shipment/receipt transitions, order history and verified-purchase reviews.
- RPC-only marketplace repository and authenticated application service.
- Finance → Exchanges → RIM Market workspace with catalogue search, seller application, product draft creation, single-item checkout, seller shipment confirmation, buyer receipt confirmation and admin moderation queues.
- Responsive marketplace workspace styles.
- Service, migration-contract and PostgreSQL integration tests, wired into the financial integration workflow.

## Live Supabase inspection

The connected production database was identified by its schema, not by guessing from project names: **Императорский Мессенджер**, PostgreSQL 17.11, healthy.

- Applied finance migrations include the Ledger, currency catalogue, exchange engine, bank directory/admin and cash requests.
- The live database contains the expected private financial tables: currencies, accounts, transactions, entries, holds, exchange markets/orders/trades, banks, deposit/loan product definitions and cash requests.
- These private financial tables have RLS enabled and no direct `anon` or `authenticated` table privileges; the application accesses them through RPCs.
- The live `rim_finance_transfer` RPC checks active sender/recipient accounts and available balance after active holds, uses an idempotency key up to 200 characters, and returns `transaction_id`. The Market v1 checkout calls this existing function rather than writing balances itself.
- The admin role table uses a `role` column; the current admin role vocabulary includes `superadmin`. Market moderation checks `admin` or `superadmin`.
- The live migration history does **not** contain the channel-securities migration or RIM Market migration. Corresponding tables and RPCs are not live yet.

### Existing Supabase warnings (not introduced by this work)

The live Supabase issue scan reports:
- Leaked-password protection is disabled.
- 105 public `SECURITY DEFINER` functions are executable by authenticated users.
- `pg_net` is installed in the public schema.

These are existing platform-wide findings, not claims that the Market migration created them. They need a separate, carefully scoped security-hardening pass; changing all existing RPC permissions in this iteration would be unsafe.

### Production activation decision

No production DDL was applied. The Market v1 checkout currently transfers funds directly to the seller and does not provide escrow, refunds or chargebacks; activating it against live users before those buyer-protection controls exist would be premature. The channel-securities migration also remains staged because automatic bond coupon servicing and maturity redemption are not complete.

The frontend Pages deployment succeeded after the workspace was added, but the live database does not yet expose the Market RPCs. The UI therefore reports that the server-side Market is not activated until a reviewed production migration is applied.

## Explicit non-deployment boundary

- RIM Market migration remains at `supabase/archive/unapplied/20261219120000_rim_market_v1.sql`.
- Channel securities, bank contracts and other staged finance migrations have not been promoted to `supabase/migrations` or pushed to production by this work.
- No production database DDL/DML, real-money payment rail or deployment is claimed.
- RIM Market v1 sends internal Ledger funds directly to the seller at checkout. It does not yet provide escrow, refunds, chargebacks, shipping-provider integration or fiat settlement.
- The username exchange remains blocked from activation by the audited cross-namespace collisions and the unresolved account-handle alias/replacement policy documented in `USERNAME_EXCHANGE_AUDIT.md`.

## Verification status at the time of this document

The financial PostgreSQL 17 integration workflow passed on main commit `b4914c23`, including the staged RIM Market migration and checkout lifecycle. The full build/regression workflow was still pending at the time of this update. Do not treat the feature as production-deployed: the migration remains staged and live schema parity has not been established.
