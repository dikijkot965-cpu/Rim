# RIM Finance / Exchange / Marketplace — Iteration 246

## Scope and implementation boundary

This iteration adds independently testable domain contracts for:
- channel-issued equity and bond definitions;
- exact coupon and ownership calculations;
- username-handle listings with verified ownership and platform-reserved issuance;
- marketplace product drafts, structured characteristics, seller legal identity, secure image URLs and verified-purchase reviews;
- constrained RIN catalogue permissions.

These contracts are not a deployed securities exchange, live marketplace, payment processor or broker. They do not execute settlement, custody, coupons, escrow, fulfilment or external payments. Those operations must be implemented with server-authoritative PostgreSQL RPCs and the existing append-only financial Ledger before any UI enables them.

## Existing architecture reused

The current main branch already contains:
- integer-minor-unit money primitives in src/domain/money.js;
- a virtual-currency limit-order exchange and transactional settlement in migration 20261209043314_rim_exchange_v1.sql;
- authenticated exchange RPC adapters in FinancialCoreService and FinancialLedgerRepository;
- a finance workspace with order book, recent trades and active orders in src/composition/financial-surface.js;
- private currency catalogue and central-bank policy domains.

The existing exchange is a virtual-currency pair exchange. It is not yet a channel equity/bond exchange. Iteration 246 deliberately does not pretend that arbitrary currencies are securities.

## Domain rules

### Channel securities
- Equity units and bond units are integer quantities.
- All cash values are integer minor units.
- Coupon rates use basis points; supported schedules are annual, semiannual, quarterly and monthly.
- Coupon totals use exact integer arithmetic and half-to-even rounding.
- Tradability requires active channel, verified issuer and active market.
- Matured bonds cannot accept new buy orders.

### Username exchange
- Public listings require a verified account-handle or channel-handle association and seller control.
- Platform-reserved vanity handles may be listed without pre-binding, but only by a platform administrator.
- Occupied or policy-reserved handles cannot be issued over the current owner.
- A transaction transfers the handle assignment only. It never transfers login credentials, account ownership, message history, recovery codes or devices.

### RIM Market and RIN
- Product drafts are typed and category-bound, with bounded scalar characteristics and HTTPS-only media URLs.
- Legal seller identity is represented separately from the account ID.
- Reviews require a completed order belonging to the reviewer and containing the reviewed product.
- RIN may search, recommend and summarize catalogue data, and may add items to a cart. It cannot submit an order or bypass moderation; purchase requires explicit user confirmation.
- Restricted/adult product categories are not part of the supported catalogue.

## Design direction

The finance workspace should follow Sber's information architecture rather than copy branded assets: a concise overview, clear wallet/savings/investment workspaces, visible balances, compact transaction history, and persistent navigation across mobile and desktop.

The marketplace should use a blue-and-white Ozon-inspired palette and Wildberries-like dense product discovery patterns while preserving RIM's own design tokens. Product pages should separate media, title/rating, price/availability, seller/legal details, characteristics, description, reviews, questions and delivery/returns.

## Next engineering gates

1. Add server-authoritative channel-security issuance, supply accounting, order placement, settlement and bond coupon claim/record-date logic.
2. Add a dedicated channel-securities exchange RPC adapter and real-time invalidation/subscription for quotes and trades.
3. Add username listing, reserve, purchase, atomic handle transfer, cooldown and audit RPCs.
4. Add seller/store/product/order/review/return tables and moderation, RLS and storage policies.
5. Wire dedicated mobile-first UI surfaces into the existing finance and Tools navigation.
6. Add disposable PostgreSQL lifecycle tests and browser smoke tests for the full workflows.
7. Promote SQL only after isolated full migration replay and production schema/permission parity. Never push staged SQL directly to production.

## Validation

Run npm test, npm run check, npm run check:syntax and npm run build:cloudflare.

No test or deployment result is claimed by this document. CI must validate the branch head.
