# RIM Channel Securities Market v1

## Scope

This iteration adds the server-side foundation for channel-issued virtual equity and bonds, limit-order trading, positions, market depth, trade history and realtime quote ticks. It reuses the existing RIM cash Ledger and its financial_holds, financial_transactions and financial_entries; it does not create a second cash ledger.

All instruments are closed-loop virtual assets inside RIM. This is not a real-world securities exchange, broker-dealer, custodian, payment system or investment product.

## Instrument issuance

A channel owner may issue an equity or bond instrument for a channel they own. A platform administrator may perform the same operation under the existing app_user_roles authorization model. The initial issued units are credited to the channel owner's RIM securities account. The ticker is globally unique (case-insensitive).

- Equity: total units, initial reference price and quote currency.
- Bond: total units, face value, coupon rate in basis points, supported coupon period and maturity date.
- Quote currency must be active and permit transfers. This deliberately allows private RIM currencies to denominate instruments without confusing currency-pair trading permission with the ability to settle a payment.

## Trading and settlement

- Limit orders only; quantity is a whole number of units in v1.
- Limit price is quote-currency minor units per one whole security unit.
- Price-time priority; execution occurs at the resting order's limit price.
- Self-trading is prevented by cancelling the incoming order and releasing its remaining reserve.
- Buy orders reserve quote-currency funds in the existing cash Ledger. Sell orders reserve units in the securities journal.
- Each fill posts cash debit/credit entries and security debit/credit entries in the same PostgreSQL transaction.
- Idempotency keys protect both issuance and order placement.
- Orders expire within 30 days; cancellation releases the unfilled reservation.
- Posted security journal entries and trades are append-only.

## Realtime and reads

The public rim_security_quote_ticks table contains only market, instrument, trade, price, quantity and timestamp fields. Authenticated clients have SELECT-only access and can subscribe through Supabase Realtime. Private user IDs, order IDs, account IDs and balances are not present in the event stream.

RPCs:
- rim_security_issue_instrument
- rim_security_list_markets
- rim_security_market_snapshot
- rim_security_place_limit_order
- rim_security_cancel_order
- rim_security_my_positions
- rim_security_my_orders

All direct access to private securities tables is revoked from anon and authenticated; all mutations go through server-side RPCs.

## Important boundaries

- Coupon payment scheduling, record-date snapshots and coupon distribution are not part of this iteration. Bond terms are recorded, but coupons are not yet paid automatically or manually by this migration.
- No dividends, voting rights, transfer agent, legal shareholder register, external pricing feeds, real money, external custody or fiat settlement.
- There is no market-making or guaranteed liquidity. An order can remain unfilled.
- This migration is staged at supabase/archive/unapplied/20261217150000_rim_channel_securities_market_v1.sql and has not been applied to production. It must first pass isolated PostgreSQL 17 migration replay and two-account integration tests. Do not db push it directly into production.

## Verification

Run:
- node --test tests/channel-securities-service.test.js tests/channel-securities-migration.test.js
- npm test
- npm run check
- npm run check:syntax
- npm run build:cloudflare

Then run the SQL integration suite against a disposable PostgreSQL 17/Supabase branch:
1. Owner issues equity and bond; unrelated user is denied.
2. Buyer without funds is rejected.
3. Seller without units is rejected.
4. Two-account crossing orders settle cash and units atomically.
5. Price-time priority and partial fills are deterministic.
6. Repeated idempotency key replays the original order; changed payload is rejected.
7. Cancellation/expiry release both cash and security reservations.
8. Self-trade is prevented.
9. Realtime quote events contain no private user or account data.
10. Concurrent orders cannot overspend or oversell.
