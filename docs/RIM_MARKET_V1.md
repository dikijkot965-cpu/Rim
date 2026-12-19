# RIM Market v1 — staged implementation

## Delivered in this iteration

- Seller registration with administrator approval/suspension.
- Product draft creation with strict category, integer minor-unit price, HTTPS image, stock, attribute and age metadata validation.
- Administrator-only product moderation.
- Authenticated catalogue RPC that returns only active, in-stock, non-age-restricted products.
- Atomic order placement: row-lock product stock, calculate total with PostgreSQL numeric overflow protection, create an indefinite Ledger hold, decrement stock and persist the order in one database transaction. Seller funds are not available before buyer delivery confirmation.
- Buyer/seller order history, seller shipment transition, buyer delivery confirmation and verified-purchase-only reviews.
- Pre-shipment buyer cancellation releases the hold and restores stock.
- Disputes include bounded reason/details, seller response, append-only event history and admin-only resolution. Refund releases the buyer hold; seller release captures the hold and posts a balanced Ledger transfer with the buyer as ledger actor, never the administrator.
- Escrow holds use PostgreSQL infinity expiry and are released only by an explicit order/dispute transition; no unattended timer can silently unlock funds.
- RPC-only JavaScript repository and authenticated application service.

## Security and accounting boundaries

- No client writes to marketplace or ledger tables.
- Seller and product activation require administrator review.
- Marketplace checkout uses the existing RIM ledger; it does not mutate balances or create a parallel wallet.
- Order payment, stock decrement and order insert roll back together on any failure.
- Idempotency is serialized with a transaction-scoped advisory lock and bound to the exact product/quantity request.
- No automatic refunds, chargebacks, shipping address storage, escrow, commissions or fiat settlement in v1.
- Age-restricted products are excluded from catalogue and checkout until a trusted age-verification contract exists.

## Rollout

Base migration: `supabase/archive/unapplied/20261219120000_rim_market_v1.sql`. Escrow extension: `supabase/archive/unapplied/20261220120000_rim_market_escrow_v1.sql`.

It is deliberately staged outside `supabase/migrations`. Isolated PostgreSQL 17 integration passed, and the live RIM schema was inspected for Ledger tables, function signatures, role vocabulary and private-table grants. It is still not production-applied: direct-to-seller settlement has no escrow/refund protection, and the live database does not yet expose these RPCs. A first customer-facing workspace is now wired into the Finance → Exchanges → RIM Market view: catalogue search, seller application, product draft creation, one-item checkout, seller shipment confirmation, buyer receipt confirmation and admin moderation queues. This is an MVP surface, not a finished marketplace: product detail pages, multi-item cart, seller analytics, shipping-provider integration, automatic dispute SLA/queue staffing and production deployment remain incomplete.

## Verification

Run the marketplace service contract tests with:

```sh
node --test tests/marketplace-service.test.js
```

The PostgreSQL 17 integration fixture passed on main commit `b4914c23`, covering seller approval, product moderation, checkout, insufficient funds, idempotency, stock changes, order transitions, review eligibility and RPC ACLs. Concurrency stress, rollback fault injection and live schema parity remain additional rollout gates.
