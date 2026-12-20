-- STAGED PERFORMANCE PATCH — NOT APPLIED TO PRODUCTION.
-- Source: read-only production FK/index audit on 2026-12-20.
-- Do not run until the repository's full schema-diff/local-replay release gate is cleared.
-- All statements are additive and idempotent; no table rows or balances are modified.

create index if not exists bank_audit_events_actor_user_id_idx
  on rim_private.bank_audit_events(actor_user_id);

create index if not exists bank_deposit_products_created_by_idx
  on rim_private.bank_deposit_products(created_by);
create index if not exists bank_deposit_products_currency_code_idx
  on rim_private.bank_deposit_products(currency_code);

create index if not exists bank_loan_products_created_by_idx
  on rim_private.bank_loan_products(created_by);
create index if not exists bank_loan_products_currency_code_idx
  on rim_private.bank_loan_products(currency_code);

create index if not exists bank_members_invited_by_idx
  on rim_private.bank_members(invited_by);

create index if not exists exchange_markets_created_by_idx
  on rim_private.exchange_markets(created_by);
create index if not exists exchange_markets_quote_currency_code_idx
  on rim_private.exchange_markets(quote_currency_code);

create index if not exists exchange_trades_buy_order_id_idx
  on rim_private.exchange_trades(buy_order_id);
create index if not exists exchange_trades_sell_order_id_idx
  on rim_private.exchange_trades(sell_order_id);
create index if not exists exchange_trades_buyer_user_id_idx
  on rim_private.exchange_trades(buyer_user_id);
create index if not exists exchange_trades_seller_user_id_idx
  on rim_private.exchange_trades(seller_user_id);

create index if not exists financial_accounts_currency_code_idx
  on rim_private.financial_accounts(currency_code);

create index if not exists financial_cash_requests_currency_code_idx
  on rim_private.financial_cash_requests(currency_code);
create index if not exists financial_cash_requests_hold_id_idx
  on rim_private.financial_cash_requests(hold_id);
create index if not exists financial_currencies_issuer_user_id_idx
  on rim_private.financial_currencies(issuer_user_id);
create index if not exists financial_entries_currency_code_idx
  on rim_private.financial_entries(currency_code);

create index if not exists financial_transactions_reversed_by_idx
  on rim_private.financial_transactions(reversed_by);
