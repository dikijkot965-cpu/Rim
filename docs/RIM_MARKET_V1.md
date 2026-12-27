# RIM Market v1 — production release chain


## Seller-provided shipment tracking

The seller marks an escrowed order as shipped only after supplying a carrier name and tracking number. An HTTPS tracking link is optional. The order history exposes these fields to the buyer and seller. The UI explicitly identifies the information as seller-provided; RIM does not claim that a carrier API has verified the shipment or delivery. The legacy no-metadata shipment RPC is revoked from API roles by the shipment release migration. The historical source copy remains under `supabase/archive/unapplied`.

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

All five RIM Market production migrations are applied to the connected RIM Messenger Supabase project and recorded in `supabase_migrations.schema_migrations`:

1. `20261227062836_rim_market_catalogue_v1.sql` — private seller, product, order and review tables plus moderated catalogue and checkout RPCs.
2. `20261227062842_rim_market_escrow_v1.sql` — buyer-funded Ledger holds, cancellation, disputes and double-entry seller settlement.
3. `20261227062847_rim_market_completion_v1.sql` — seller inventory, per-currency seller dashboard, verified review discovery and private order review state.
4. `20261227062849_rim_market_shipment_tracking_v1.sql` — seller-provided carrier/tracking metadata and revocation of the legacy no-tracking shipment RPC.
5. `20261227063022_rim_market_fk_indexes_v1.sql` — 12 supporting indexes for marketplace foreign keys.

Post-deployment checks confirm all six marketplace tables have RLS enabled, browser roles have no direct table grants, authenticated RPC execution is granted while anon execution is denied, and age-restricted products are filtered from catalogue and checkout. The production performance advisor no longer reports unindexed marketplace foreign keys. No sellers, products, orders or reviews were seeded; the public catalogue starts empty until real sellers are approved and publish real listings.

The original source SQL remains in `supabase/archive/unapplied` as provenance. Cloudflare Workers Builds is configured to run `npm run build:cloudflare` and `npm run deploy:wrangler`; `wrangler.jsonc` targets the existing production Worker `rim`. The current GitHub repository grant is missing (`grant_id: null`), so Cloudflare skips both preview and production builds. Reauthorize the Cloudflare GitHub App before declaring the frontend deployed. Checkout settles only internal RIM Ledger units; seller-provided tracking metadata is not carrier verification. Multi-item carts, product questions/returns, external payment/shipping providers and real-money settlement remain deferred.

## Verification

Run the marketplace service contract tests with:

```sh
node --test tests/marketplace-service.test.js
```

The base catalogue and escrow fixture previously passed on main commit `b4914c23`, covering seller approval, product moderation, checkout, insufficient funds, idempotency, stock changes, order transitions, review eligibility and RPC ACLs. PR #115 adds the completion migration and extends the same disposable PostgreSQL 17 fixture with seller inventory authorization, seller dashboard aggregates, public-safe review discovery and review state in private order history. The updated CI run is the acceptance gate for those additions; no passing result is claimed until GitHub reports it. Concurrency stress, rollback fault injection and live schema parity remain additional rollout gates.
