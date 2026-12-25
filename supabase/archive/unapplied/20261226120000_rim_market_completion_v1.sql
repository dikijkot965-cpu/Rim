-- RIM Market v1 completion: seller operations and verified-purchase discovery.
-- Staged only. Requires the v1 catalogue + escrow migrations and isolated replay.
begin;

create or replace function public.rim_market_seller_list_products(p_limit integer default 50)
returns table(product_id uuid,category text,name text,price_minor_units bigint,currency_code text,
  stock_quantity integer,status text,created_at timestamptz)
language plpgsql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare actor_id uuid:=auth.uid(); v_seller_id uuid;
begin
  if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select s.id into v_seller_id from rim_private.marketplace_sellers s
    where s.user_id=actor_id and s.status='active';
  if v_seller_id is null then raise exception 'active_seller_required' using errcode='42501'; end if;
  return query
    select p.id,p.category,p.name,p.price_minor_units,p.currency_code,p.stock_quantity,p.status,p.created_at
    from rim_private.marketplace_products p
    where p.seller_id=v_seller_id
    order by p.created_at desc,p.id
    limit least(greatest(coalesce(p_limit,50),1),100);
end;
$$;

create or replace function public.rim_market_seller_update_stock(p_product_id uuid,p_stock_quantity integer)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare actor_id uuid:=auth.uid(); v_seller_id uuid;
begin
  if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_stock_quantity is null or p_stock_quantity not between 0 and 1000000 then
    raise exception 'invalid_market_stock_quantity' using errcode='22023';
  end if;
  select s.id into v_seller_id from rim_private.marketplace_sellers s
    where s.user_id=actor_id and s.status='active';
  if v_seller_id is null then raise exception 'active_seller_required' using errcode='42501'; end if;
  update rim_private.marketplace_products p
    set stock_quantity=p_stock_quantity,updated_at=clock_timestamp()
    where p.id=p_product_id and p.seller_id=v_seller_id and p.status in ('draft','active','rejected');
  if not found then raise exception 'market_product_not_owned_or_editable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_seller_dashboard()
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare actor_id uuid:=auth.uid(); seller rim_private.marketplace_sellers%rowtype;
  product_stats jsonb; order_stats jsonb; settled jsonb;
begin
  if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select * into seller from rim_private.marketplace_sellers where user_id=actor_id;
  if not found then return jsonb_build_object('seller',null,'products',jsonb_build_object(),'orders',jsonb_build_object(),'settled_by_currency','[]'::jsonb); end if;
  select jsonb_build_object(
    'total',count(*),
    'active',count(*) filter(where status='active'),
    'draft',count(*) filter(where status='draft'),
    'rejected',count(*) filter(where status='rejected'),
    'out_of_stock',count(*) filter(where status='active' and stock_quantity=0)
  ) into product_stats from rim_private.marketplace_products where seller_id=seller.id;
  select jsonb_build_object(
    'total',count(*),
    'escrowed',count(*) filter(where status='escrowed'),
    'shipped',count(*) filter(where status='shipped'),
    'disputed',count(*) filter(where status='disputed'),
    'completed',count(*) filter(where status='completed'),
    'refunded',count(*) filter(where status='refunded'),
    'cancelled',count(*) filter(where status='cancelled')
  ) into order_stats from rim_private.marketplace_orders where seller_user_id=actor_id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'currency_code',currency_code,'completed_orders',completed_orders,'gross_minor_units',gross_minor_units
  ) order by currency_code),'[]'::jsonb) into settled
  from (
    select currency_code,count(*) as completed_orders,sum(total_minor_units)::text as gross_minor_units
    from rim_private.marketplace_orders
    where seller_user_id=actor_id and status='completed'
    group by currency_code
  ) revenue;
  return jsonb_build_object(
    'seller',jsonb_build_object('seller_id',seller.id,'display_name',seller.display_name,'status',seller.status,'created_at',seller.created_at),
    'products',coalesce(product_stats,'{}'::jsonb),
    'orders',coalesce(order_stats,'{}'::jsonb),
    'settled_by_currency',settled
  );
end;
$$;

create or replace function public.rim_market_product_reviews(p_product_id uuid,p_limit integer default 20,p_offset integer default 0)
returns table(review_id uuid,rating smallint,body text,created_at timestamptz,reviewer_label text)
language plpgsql stable security definer
set search_path=pg_catalog,auth,public,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_limit is null or p_limit not between 1 and 50
     or p_offset is null or p_offset not between 0 and 5000 then
    raise exception 'invalid_market_review_pagination' using errcode='22023';
  end if;
  if not exists(select 1 from rim_private.marketplace_products p where p.id=p_product_id and p.status='active') then
    raise exception 'market_product_not_found' using errcode='P0002';
  end if;
  return query
    select r.id,r.rating,r.body,r.created_at,
      left(coalesce(nullif(btrim(profile.display_name),''),nullif(btrim(profile.username),''),'Покупатель RIM'),40)
    from rim_private.marketplace_reviews r
    left join public.profiles profile on profile.id=r.reviewer_user_id
    where r.product_id=p_product_id
    order by r.created_at desc,r.id desc
    limit p_limit offset p_offset;
end;
$$;

drop function public.rim_market_my_orders(integer);
create function public.rim_market_my_orders(p_limit integer default 50)
returns table(order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,currency_code text,status text,
created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,buyer_user_id uuid,seller_user_id uuid,
dispute_id uuid,dispute_status text,dispute_reason_code text,review_id uuid)
language sql stable security definer set search_path=pg_catalog,auth,rim_private as $$
 select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,o.shipped_at,o.completed_at,
 o.buyer_user_id,o.seller_user_id,d.id,d.status,d.reason_code,r.id
 from rim_private.marketplace_orders o
 join rim_private.marketplace_products p on p.id=o.product_id
 left join rim_private.marketplace_disputes d on d.order_id=o.id
 left join rim_private.marketplace_reviews r on r.order_id=o.id
 where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
 order by o.created_at desc,o.id desc limit least(greatest(coalesce(p_limit,50),1),100)
$$;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;

revoke all on function public.rim_market_seller_list_products(integer) from public,anon,authenticated;
revoke all on function public.rim_market_seller_update_stock(uuid,integer) from public,anon,authenticated;
revoke all on function public.rim_market_seller_dashboard() from public,anon,authenticated;
revoke all on function public.rim_market_product_reviews(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.rim_market_seller_list_products(integer) to authenticated;
grant execute on function public.rim_market_seller_update_stock(uuid,integer) to authenticated;
grant execute on function public.rim_market_seller_dashboard() to authenticated;
grant execute on function public.rim_market_product_reviews(uuid,integer,integer) to authenticated;
commit;
