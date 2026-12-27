-- RIM Market foreign-key support indexes. Applied to production as version 20261227063022.
-- These indexes support FK checks and common seller/order/dispute lookups.
begin;
create index if not exists marketplace_dispute_events_actor_user_idx
  on rim_private.marketplace_dispute_events(actor_user_id);
create index if not exists marketplace_disputes_buyer_user_idx
  on rim_private.marketplace_disputes(buyer_user_id);
create index if not exists marketplace_disputes_resolved_by_idx
  on rim_private.marketplace_disputes(resolved_by) where resolved_by is not null;
create index if not exists marketplace_disputes_seller_user_idx
  on rim_private.marketplace_disputes(seller_user_id);
create index if not exists marketplace_orders_currency_idx
  on rim_private.marketplace_orders(currency_code);
create index if not exists marketplace_orders_payment_hold_idx
  on rim_private.marketplace_orders(payment_hold_id) where payment_hold_id is not null;
create index if not exists marketplace_orders_payment_transaction_idx
  on rim_private.marketplace_orders(payment_transaction_id) where payment_transaction_id is not null;
create index if not exists marketplace_orders_product_idx
  on rim_private.marketplace_orders(product_id);
create index if not exists marketplace_products_currency_idx
  on rim_private.marketplace_products(currency_code);
create index if not exists marketplace_products_reviewed_by_idx
  on rim_private.marketplace_products(reviewed_by) where reviewed_by is not null;
create index if not exists marketplace_reviews_reviewer_user_idx
  on rim_private.marketplace_reviews(reviewer_user_id);
create index if not exists marketplace_sellers_reviewed_by_idx
  on rim_private.marketplace_sellers(reviewed_by) where reviewed_by is not null;
commit;
