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

The complete four-step RIM Market migration chain is now promoted into `supabase/migrations`:

1. `20261227062000_rim_market_catalogue_v1.sql` — private seller, product, order and review tables plus moderated catalogue and checkout RPCs.
2. `20261227062100_rim_market_escrow_v1.sql` — buyer-funded Ledger holds, cancellation, disputes and double-entry seller settlement.
3. `20261227062200_rim_market_completion_v1.sql` — seller inventory, per-currency seller dashboard, public-safe verified review discovery and review state in private order history.
4. `20261227062300_rim_market_shipment_tracking_v1.sql` — seller-provided carrier/tracking metadata and removal of the legacy no-tracking shipment RPC.

The original source SQL remains in `supabase/archive/unapplied` as historical staging material; the production migration copies are the release chain and the disposable PostgreSQL fixture now replays those exact files. Production rollout is gated on successful GitHub PostgreSQL 17 integration, exact live schema/RLS/function parity, empty-marketplace preflight and successful Supabase migration application. The connected RIM production project already contains the required Ledger tables, hold RPC, admin-role registry and active internal currencies. No external payment processor or carrier verification is implied: checkout settles only internal RIM Ledger units and tracking metadata is seller-provided.

The marketplace is an internal-Ledger MVP. Multi-item cart/order lines, product questions/returns, external payments/shipping providers, provider-verified delivery and real-money settlement remain deferred.

## Verification

Run the marketplace service contract tests with:

```sh
node --test tests/marketplace-service.test.js
```

The base catalogue and escrow fixture previously passed on main commit `b4914c23`, covering seller approval, product moderation, checkout, insufficient funds, idempotency, stock changes, order transitions, review eligibility and RPC ACLs. PR #115 adds the completion migration and extends the same disposable PostgreSQL 17 fixture with seller inventory authorization, seller dashboard aggregates, public-safe review discovery and review state in private order history. The updated CI run is the acceptance gate for those additions; no passing result is claimed until GitHub reports it. Concurrency stress, rollback fault injection and live schema parity remain additional rollout gates.
