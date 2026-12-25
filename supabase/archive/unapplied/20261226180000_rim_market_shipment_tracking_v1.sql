-- RIM Market seller-provided shipment metadata. Staged; do not apply to production yet.
begin;
alter table rim_private.marketplace_orders add column if not exists shipping_carrier text, add column if not exists tracking_number text, add column if not exists tracking_url text;
do $constraints$
begin
 if not exists(select 1 from pg_constraint where conname='marketplace_order_shipping_carrier_length') then
  alter table rim_private.marketplace_orders add constraint marketplace_order_shipping_carrier_length check(shipping_carrier is null or char_length(btrim(shipping_carrier)) between 2 and 80);
 end if;
 if not exists(select 1 from pg_constraint where conname='marketplace_order_tracking_number_length') then
  alter table rim_private.marketplace_orders add constraint marketplace_order_tracking_number_length check(tracking_number is null or char_length(btrim(tracking_number)) between 3 and 120);
 end if;
 if not exists(select 1 from pg_constraint where conname='marketplace_order_tracking_pair') then
  alter table rim_private.marketplace_orders add constraint marketplace_order_tracking_pair check((shipping_carrier is null and tracking_number is null) or (shipping_carrier is not null and tracking_number is not null));
 end if;
 if not exists(select 1 from pg_constraint where conname='marketplace_order_tracking_url_https') then
  alter table rim_private.marketplace_orders add constraint marketplace_order_tracking_url_https check(tracking_url is null or (tracking_url ~ '^https://[^/@[:space:]]+([/?#][^[:space:]]*)?$' and tracking_url !~ '[[:cntrl:]]'));
 end if;
end
$constraints$;
create or replace function public.rim_market_seller_ship_order_with_tracking(p_order_id uuid,p_carrier text,p_tracking_number text,p_tracking_url text default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare actor_id uuid:=auth.uid(); order_row rim_private.marketplace_orders%rowtype;
 carrier_value text:=btrim(coalesce(p_carrier,'')); tracking_value text:=btrim(coalesce(p_tracking_number,''));
 url_value text:=nullif(btrim(coalesce(p_tracking_url,'')),'');
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_order_id is null or char_length(carrier_value) not between 2 and 80 or char_length(tracking_value) not between 3 and 120
    or (url_value is not null and (url_value !~ '^https://[^/@[:space:]]+([/?#][^[:space:]]*)?$' or url_value ~ '[[:cntrl:]]')) then
  raise exception 'invalid_market_shipment_details' using errcode='22023';
 end if;
 select * into order_row from rim_private.marketplace_orders where id=p_order_id for update;
 if not found or order_row.seller_user_id<>actor_id then raise exception 'market_order_not_shippable' using errcode='42501'; end if;
 if order_row.status='shipped' and order_row.shipping_carrier=carrier_value and order_row.tracking_number=tracking_value
    and order_row.tracking_url is not distinct from url_value then return true; end if;
 if order_row.status<>'escrowed' then raise exception 'market_order_not_shippable' using errcode='42501'; end if;
 update rim_private.marketplace_orders set status='shipped',shipped_at=clock_timestamp(),shipping_carrier=carrier_value,
  tracking_number=tracking_value,tracking_url=url_value where id=order_row.id;
 return true;
end;
$$;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text) to authenticated;
drop function public.rim_market_my_orders(integer);
create function public.rim_market_my_orders(p_limit integer default 50)
returns table(order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,currency_code text,status text,
 created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,buyer_user_id uuid,seller_user_id uuid,
 dispute_id uuid,dispute_status text,dispute_reason_code text,review_id uuid,shipping_carrier text,tracking_number text,tracking_url text)
language sql stable security definer set search_path=pg_catalog,auth,rim_private as $$
 select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,o.shipped_at,o.completed_at,
  o.buyer_user_id,o.seller_user_id,d.id,d.status,d.reason_code,r.id,o.shipping_carrier,o.tracking_number,o.tracking_url
 from rim_private.marketplace_orders o join rim_private.marketplace_products p on p.id=o.product_id
 left join rim_private.marketplace_disputes d on d.order_id=o.id left join rim_private.marketplace_reviews r on r.order_id=o.id
 where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
 order by o.created_at desc,o.id desc limit least(greatest(coalesce(p_limit,50),1),100)
$$;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;
notify pgrst,'reload schema';
commit;
 and tracking_url !~ '[[:cntrl:]]'));
 end if;
end
$constraints$;
create or replace function public.rim_market_seller_ship_order_with_tracking(p_order_id uuid,p_carrier text,p_tracking_number text,p_tracking_url text default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare actor_id uuid:=auth.uid(); order_row rim_private.marketplace_orders%rowtype;
 carrier_value text:=btrim(coalesce(p_carrier,'')); tracking_value text:=btrim(coalesce(p_tracking_number,''));
 url_value text:=nullif(btrim(coalesce(p_tracking_url,'')),'');
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_order_id is null or char_length(carrier_value) not between 2 and 80 or char_length(tracking_value) not between 3 and 120
    or (url_value is not null and (url_value !~ '^https://[^/@[:space:]]+([/?#][^[:space:]]*)?$' or url_value ~ '[[:cntrl:]]')) then
  raise exception 'invalid_market_shipment_details' using errcode='22023';
 end if;
 select * into order_row from rim_private.marketplace_orders where id=p_order_id for update;
 if not found or order_row.seller_user_id<>actor_id then raise exception 'market_order_not_shippable' using errcode='42501'; end if;
 if order_row.status='shipped' and order_row.shipping_carrier=carrier_value and order_row.tracking_number=tracking_value
    and order_row.tracking_url is not distinct from url_value then return true; end if;
 if order_row.status<>'escrowed' then raise exception 'market_order_not_shippable' using errcode='42501'; end if;
 update rim_private.marketplace_orders set status='shipped',shipped_at=clock_timestamp(),shipping_carrier=carrier_value,
  tracking_number=tracking_value,tracking_url=url_value where id=order_row.id;
 return true;
end;
$$;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text) to authenticated;
drop function public.rim_market_my_orders(integer);
create function public.rim_market_my_orders(p_limit integer default 50)
returns table(order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,currency_code text,status text,
 created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,buyer_user_id uuid,seller_user_id uuid,
 dispute_id uuid,dispute_status text,dispute_reason_code text,review_id uuid,shipping_carrier text,tracking_number text,tracking_url text)
language sql stable security definer set search_path=pg_catalog,auth,rim_private as $$
 select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,o.shipped_at,o.completed_at,
  o.buyer_user_id,o.seller_user_id,d.id,d.status,d.reason_code,r.id,o.shipping_carrier,o.tracking_number,o.tracking_url
 from rim_private.marketplace_orders o join rim_private.marketplace_products p on p.id=o.product_id
 left join rim_private.marketplace_disputes d on d.order_id=o.id left join rim_private.marketplace_reviews r on r.order_id=o.id
 where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
 order by o.created_at desc,o.id desc limit least(greatest(coalesce(p_limit,50),1),100)
$$;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;
notify pgrst,'reload schema';
commit;
 or url_value ~ '[[:cntrl:]]')) then
  raise exception 'invalid_market_shipment_details' using errcode='22023';
 end if;
 select * into order_row from rim_private.marketplace_orders where id=p_order_id for update;
 if not found or order_row.seller_user_id<>actor_id then raise exception 'market_order_not_shippable' using errcode='42501'; end if;
 if order_row.status='shipped' and order_row.shipping_carrier=carrier_value and order_row.tracking_number=tracking_value
    and order_row.tracking_url is not distinct from url_value then return true; end if;
 if order_row.status<>'escrowed' then raise exception 'market_order_not_shippable' using errcode='42501'; end if;
 update rim_private.marketplace_orders set status='shipped',shipped_at=clock_timestamp(),shipping_carrier=carrier_value,
  tracking_number=tracking_value,tracking_url=url_value where id=order_row.id;
 return true;
end;
$$;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text) to authenticated;
drop function public.rim_market_my_orders(integer);
create function public.rim_market_my_orders(p_limit integer default 50)
returns table(order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,currency_code text,status text,
 created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,buyer_user_id uuid,seller_user_id uuid,
 dispute_id uuid,dispute_status text,dispute_reason_code text,review_id uuid,shipping_carrier text,tracking_number text,tracking_url text)
language sql stable security definer set search_path=pg_catalog,auth,rim_private as $$
 select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,o.shipped_at,o.completed_at,
  o.buyer_user_id,o.seller_user_id,d.id,d.status,d.reason_code,r.id,o.shipping_carrier,o.tracking_number,o.tracking_url
 from rim_private.marketplace_orders o join rim_private.marketplace_products p on p.id=o.product_id
 left join rim_private.marketplace_disputes d on d.order_id=o.id left join rim_private.marketplace_reviews r on r.order_id=o.id
 where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
 order by o.created_at desc,o.id desc limit least(greatest(coalesce(p_limit,50),1),100)
$$;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;
notify pgrst,'reload schema';
commit;
