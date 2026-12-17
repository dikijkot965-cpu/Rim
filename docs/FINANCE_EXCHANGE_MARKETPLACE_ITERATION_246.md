# RIM Finance / Exchange / Marketplace — Iterations 246–247

## Scope and implementation boundary

Iteration 246 added domain contracts for channel-issued securities, username listings and marketplace product drafts. Iteration 247 advances channel securities into a server-authoritative PostgreSQL trading subsystem and wires it into the existing Exchanges workspace.

The channel securities migration is staged at supabase/archive/unapplied/20261217150000_rim_channel_securities_market_v1.sql and is not applied to production. The financial integration workflow applies it only to an isolated PostgreSQL 17 database.

The username exchange and full RIM Market remain domain foundations. They are not yet production marketplaces, payment processors, brokers or custody systems.

## Existing architecture reused

- Integer-minor-unit money primitives in src/domain/money.js.
- Existing virtual-currency limit-order exchange and transactional settlement.
- Existing cash Ledger, financial holds, currency catalogue and FX exchange.
- Authenticated exchange RPC adapters and the existing finance workspace.

The securities subsystem uses a separate integer-unit securities journal and reuses the existing cash Ledger. It does not create a second cash ledger.

## Channel securities — Iteration 247

Implemented:
- Channel-owner/admin equity and bond issuance with idempotency.
- Integer security-unit supply and append-only balanced journal.
- Limit orders with price-time priority and execution at the resting order's price.
- Cash and security-unit reservations.
- Atomic cash and security settlement for each fill.
- Self-trade prevention, expiry/cancellation release and account-state validation.
- Market depth, recent trades, positions, personal orders and public-safe Realtime quote ticks.
- Exchanges UI for market selection, issuance, order entry, cancellation and portfolio views.
- Market catalogue exposes each quote currency's actual fraction precision and bond coupon/maturity terms.

Limits:
- Coupon rate, interval, par value and maturity are stored and exact coupon arithmetic is covered by the domain module.
- Coupon accrual, record-date entitlement snapshots, actual coupon payouts and maturity redemption are not implemented.
- No dividends, voting rights, fractional units, market orders, short selling, margin or guaranteed liquidity.
- No external securities, brokerage, custody, fiat deposits/withdrawals or real-money settlement.

## Username exchange

The current domain contract defines:
- Verified account/channel association for ordinary seller listings.
- Platform-admin-only reservation of unoccupied vanity handles without pre-binding.
- Occupancy checks and fail-closed behavior when availability cannot be verified.
- Transfer of the handle assignment only; never credentials, account ownership, message history, recovery codes or devices.

Server persistence, global namespace reconciliation, atomic purchase/transfer, cooldowns and audit RPCs remain unimplemented. Existing profiles.username and channels.username need a global uniqueness/ownership migration before listings can be enabled.

## RIM Market and RIN

The current product domain foundation provides:
- Structured product drafts and bounded characteristics.
- Seller legal identity separated from account ID.
- HTTPS-only product media.
- Verified-purchase review eligibility.
- A bounded RIN catalogue permission contract.

RIN may search, compare and recommend only active, moderated, age-eligible products, summarize reviews and prepare a cart. It cannot bypass moderation or silently submit an order; purchase requires explicit user confirmation. Age-restricted products require verified age eligibility and are unavailable to minors. The supported category allowlist excludes adult-only and other prohibited product classes.

The full seller portal, product catalogue persistence, inventory, order lifecycle, payments, delivery, returns, comments/questions and marketplace UI are not yet implemented.

## Design direction

The finance workspace follows Sber-like information architecture rather than copying branded assets: concise overview, clear wallet/investment workspaces, visible balances, compact transaction history and persistent mobile navigation.

The planned marketplace uses an Ozon-inspired blue-and-white palette with dense product discovery patterns, while preserving RIM's own design tokens. Product pages will separate media, title/rating, price/availability, seller/legal details, characteristics, description, reviews, questions and delivery/returns.

## Validation

- The isolated PostgreSQL 17 financial integration suite passed on commit 5c32ecc: issuance, authorization, limit-order matching, resting-price execution, full/partial cash settlement, cash/security reservations, cancellation, self-trade prevention, insufficient-balance/position rejection, quote ticks, balanced journals and private-table/RLS restrictions.
- The PostgreSQL security-trigger integration suite passed on the same validation cycle.
- The full platform hardening suite still reports the same 25 Signal/E2E and secret-chat UI failures on the current main baseline and the earlier finance PR run. These are pre-existing mainline failures, not claimed as passing.
- The latest service/domain/UI refinements and the expanded bond metadata need a fresh CI run before merge.
- No production migration or deployment is claimed.

## Next engineering gates

1. Coupon lifecycle: record-date snapshots, exact entitlement calculations, issuer funding checks, atomic Ledger payouts and maturity redemption.
2. Username registry: reconcile profile/channel/bot/system namespaces, implement verified listings, admin reservations and atomic transfer.
3. RIM Market persistence: sellers, stores, products, inventory, orders, moderation, reviews, questions, returns and storage policies.
4. RIN catalogue integration with age-aware eligibility and explicit purchase confirmation.
5. Mobile-first marketplace UI and full browser workflow tests.
6. Production migration review only after isolated full replay and live schema/RLS/function parity. Never push staged SQL directly to production.
