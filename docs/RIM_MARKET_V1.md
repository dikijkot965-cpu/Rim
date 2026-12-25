# RIM Market v1 — staged implementation


## Seller-provided shipment tracking

The seller marks an escrowed order as shipped only after supplying a carrier name and tracking number. An HTTPS tracking link is optional. The order history exposes these fields to the buyer and seller. The UI explicitly identifies the information as seller-provided; RIM does not claim that a carrier API has verified the shipment or delivery. The legacy no-metadata shipment RPC is revoked from API roles by the staged migration. The migration remains under `supabase/archive/unapplied` until the marketplace rollout gate is approved.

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
- Escrow extension adds buyer-held funds, buyer delivery confirmation, pre-shipment cancellation, seller response and audited admin dispute resolution. No chargebacks, shipping address storage, commissions or fiat settlement.
- Age-restricted products are excluded from catalogue and checkout until a trusted age-verification contract exists.

## Rollout

Base migration: `supabase/archive/unapplied/20261219120000_rim_market_v1.sql`. Escrow extension: `supabase/archive/unapplied/20261220120000_rim_market_escrow_v1.sql`.

It is deliberately staged outside `supabase/migrations`. The base catalogue v1 has an isolated PostgreSQL 17 integration fixture; the escrow extension is now added to that fixture and must pass a fresh replay before rollout. The live RIM schema was inspected for Ledger table columns, hold statuses, transaction constraints and RPC signatures. No production DDL has been applied. A first customer-facing workspace is now wired into the Finance → Exchanges → RIM Market view: catalogue search, seller application, product draft creation, one-item checkout, seller shipment confirmation, buyer receipt confirmation, buyer cancellation, dispute opening and seller response, plus an admin dispute queue and resolution controls. The workspace now includes product detail/review discovery, seller inventory controls and seller performance summaries. This remains an internal-Ledger MVP, not a production marketplace: multi-item cart, external payment and shipping providers, delivery-provider verification, product questions/returns, automated dispute SLA/queue staffing and production deployment remain incomplete. The completion RPCs are staged in supabase/archive/unapplied/20261226120000_rim_market_completion_v1.sql and must pass the complete isolated PostgreSQL 17 replay and live schema/RLS/function parity review before rollout.

## Verification

Run the marketplace service contract tests with:

```sh
node --test tests/marketplace-service.test.js
```

The base catalogue and escrow fixture previously passed on main commit `b4914c23`, covering seller approval, product moderation, checkout, insufficient funds, idempotency, stock changes, order transitions, review eligibility and RPC ACLs. PR #115 adds the completion migration and extends the same disposable PostgreSQL 17 fixture with seller inventory authorization, seller dashboard aggregates, public-safe review discovery and review state in private order history. The updated CI run is the acceptance gate for those additions; no passing result is claimed until GitHub reports it. Concurrency stress, rollback fault injection and live schema parity remain additional rollout gates.
