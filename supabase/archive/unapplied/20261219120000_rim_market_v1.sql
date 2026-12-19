-- RIM Market v1: moderated catalogue, seller onboarding and atomic paid orders.
-- Staged only. Do not apply to production until the full migration replay and live
-- schema/RLS/function parity review pass. All prices are integer minor units.
begin;

create table if not exists rim_private.marketplace_sellers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 100),
  about text not null default '' check (char_length(about) <= 2000),
  status text not null default 'pending' check (status in ('pending','active','suspended')),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint marketplace_seller_review_state check (
    (status='pending' and reviewed_by is null and reviewed_at is null)
    or (status<>'pending' and reviewed_by is not null and reviewed_at is not null)
  )
);
create index if not exists marketplace_sellers_status_idx
  on rim_private.marketplace_sellers(status,created_at desc);

create table if not exists rim_private.marketplace_products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references rim_private.marketplace_sellers(id) on delete restrict,
  category text not null check (category in ('electronics','home','clothing','books','stationery','toys','pets','beauty','groceries','garden','craft','digital_goods')),
  name text not null check (char_length(btrim(name)) between 3 and 140),
  description text not null check (char_length(btrim(description)) between 10 and 5000),
  brand text check (brand is null or char_length(btrim(brand)) between 1 and 80),
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  price_minor_units bigint not null check (price_minor_units>0),
  stock_quantity integer not null check (stock_quantity between 0 and 1000000),
  images jsonb not null check (jsonb_typeof(images)='array' and jsonb_array_length(images) between 1 and 12),
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes)='object'),
  age_restriction smallint not null default 0 check (age_restriction between 0 and 21),
  requires_age_verification boolean not null default false,
  status text not null default 'draft' check (status in ('draft','active','rejected','archived')),
  moderation_note text not null default '' check (char_length(moderation_note)<=500),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint marketplace_product_review_state check (
    (status in ('draft','archived') and reviewed_by is null and reviewed_at is null)
    or (status in ('active','rejected') and reviewed_by is not null and reviewed_at is not null)
  )
);
create index if not exists marketplace_products_catalogue_idx
  on rim_private.marketplace_products(category,created_at desc,id)
  where status='active' and age_restriction=0 and requires_age_verification=false;
create index if not exists marketplace_products_seller_idx
  on rim_private.marketplace_products(seller_id,created_at desc,id);

create table if not exists rim_private.marketplace_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  seller_user_id uuid not null references auth.users(id) on delete restrict,
  product_id uuid not null references rim_private.marketplace_products(id) on delete restrict,
  quantity integer not null check (quantity between 1 and 10000),
  unit_price_minor_units bigint not null check (unit_price_minor_units>0),
  total_minor_units bigint not null check (total_minor_units>0),
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  payment_transaction_id uuid not null references rim_private.financial_transactions(id) on delete restrict,
  status text not null default 'paid' check (status in ('paid','shipped','completed')),
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,160}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  shipped_at timestamptz,
  completed_at timestamptz,
  constraint marketplace_order_buyer_idempotency unique(buyer_user_id,idempotency_key),
  constraint marketplace_order_state_timestamps check (
    (status='paid' and shipped_at is null and completed_at is null)
    or (status='shipped' and shipped_at is not null and completed_at is null)
    or (status='completed' and shipped_at is not null and completed_at is not null)
  ),
  constraint marketplace_order_distinct_parties check (buyer_user_id<>seller_user_id)
);
create index if not exists marketplace_orders_buyer_idx
  on rim_private.marketplace_orders(buyer_user_id,created_at desc,id desc);
create index if not exists marketplace_orders_seller_idx
  on rim_private.marketplace_orders(seller_user_id,created_at desc,id desc);

create table if not exists rim_private.marketplace_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references rim_private.marketplace_orders(id) on delete restrict,
  product_id uuid not null references rim_private.marketplace_products(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body)<=2000),
  created_at timestamptz not null default now()
);
create index if not exists marketplace_reviews_product_idx
  on rim_private.marketplace_reviews(product_id,created_at desc,id);

alter table rim_private.marketplace_sellers enable row level security;
alter table rim_private.marketplace_products enable row level security;
alter table rim_private.marketplace_orders enable row level security;
alter table rim_private.marketplace_reviews enable row level security;
revoke all on rim_private.marketplace_sellers,rim_private.marketplace_products,
  rim_private.marketplace_orders,rim_private.marketplace_reviews from public,anon,authenticated;
grant select,insert,update,delete on rim_private.marketplace_sellers,rim_private.marketplace_products,
  rim_private.marketplace_orders,rim_private.marketplace_reviews to service_role;

create or replace function public.rim_market_register_seller(p_display_name text,p_about text default '')
returns uuid language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_actor uuid:=auth.uid(); v_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 2 and 100
     or char_length(coalesce(p_about,''))>2000 then
    raise exception 'invalid_seller_profile' using errcode='22023';
  end if;
  insert into rim_private.marketplace_sellers(user_id,display_name,about)
    values(v_actor,btrim(p_display_name),coalesce(p_about,''))
    on conflict(user_id) do update set display_name=excluded.display_name,about=excluded.about,updated_at=now()
      where rim_private.marketplace_sellers.status in ('pending','active')
    returning id into v_id;
  if v_id is null then raise exception 'seller_account_suspended' using errcode='42501'; end if;
  return v_id;
end;
$$;

create or replace function public.rim_market_admin_review_seller(
  p_seller_id uuid,p_status text
) returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'market_admin_required' using errcode='42501';
  end if;
  if p_status not in ('active','suspended') then raise exception 'invalid_seller_status' using errcode='22023'; end if;
  update rim_private.marketplace_sellers set status=p_status,reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
    where id=p_seller_id;
  if not found then raise exception 'seller_not_found' using errcode='P0002'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_create_product(
  p_category text,p_name text,p_description text,p_brand text,p_currency_code text,
  p_price_minor_units bigint,p_stock_quantity integer,p_images jsonb,p_attributes jsonb default '{}'::jsonb,
  p_age_restriction smallint default 0,p_requires_age_verification boolean default false
) returns uuid language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_actor uuid:=auth.uid(); v_seller uuid; v_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select id into v_seller from rim_private.marketplace_sellers where user_id=v_actor and status='active';
  if v_seller is null then raise exception 'active_seller_required' using errcode='42501'; end if;
  if p_category not in ('electronics','home','clothing','books','stationery','toys','pets','beauty','groceries','garden','craft','digital_goods')
     or p_name is null or char_length(btrim(p_name)) not between 3 and 140
     or p_description is null or char_length(btrim(p_description)) not between 10 and 5000
     or p_brand is not null and char_length(btrim(p_brand)) not between 1 and 80
     or p_price_minor_units is null or p_price_minor_units<=0
     or p_stock_quantity is null or p_stock_quantity not between 0 and 1000000
     or p_age_restriction is null or p_age_restriction not between 0 and 21
     or jsonb_typeof(p_images)<>'array' or jsonb_array_length(p_images) not between 1 and 12
     or jsonb_typeof(coalesce(p_attributes,'{}'::jsonb))<>'object'
     or not exists(select 1 from rim_private.financial_currencies c
       where c.currency_code=p_currency_code and c.status='active' and c.allow_transfers) then
    raise exception 'invalid_product_draft' using errcode='22023';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_images) as image(value)
    where jsonb_typeof(image.value)<>'string'
       or left(image.value#>>'{}',8)<>'https://'
       or (image.value#>>'{}') ~ '[[:space:]]'
  ) then
    raise exception 'invalid_product_image_url' using errcode='22023';
  end if;
  if (select count(*) from jsonb_object_keys(coalesce(p_attributes,'{}'::jsonb)))>40 then
    raise exception 'too_many_product_attributes' using errcode='22023';
  end if;
  insert into rim_private.marketplace_products(
    seller_id,category,name,description,brand,currency_code,price_minor_units,stock_quantity,
    images,attributes,age_restriction,requires_age_verification
  ) values(v_seller,p_category,btrim(p_name),btrim(p_description),nullif(btrim(p_brand),''),p_currency_code,
    p_price_minor_units,p_stock_quantity,p_images,coalesce(p_attributes,'{}'::jsonb),p_age_restriction,
    coalesce(p_requires_age_verification,false)) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.rim_market_admin_moderate_product(
  p_product_id uuid,p_status text,p_note text default ''
) returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'market_admin_required' using errcode='42501';
  end if;
  if p_status not in ('active','rejected') or char_length(coalesce(p_note,''))>500 then
    raise exception 'invalid_moderation_decision' using errcode='22023';
  end if;
  update rim_private.marketplace_products set status=p_status,moderation_note=coalesce(p_note,''),
    reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
    where id=p_product_id and status in ('draft','rejected','active');
  if not found then raise exception 'product_not_moderatable' using errcode='P0002'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_list_products(
  p_query text default '',p_category text default null,p_limit integer default 30,p_offset integer default 0
) returns table(
  product_id uuid,seller_id uuid,seller_name text,category text,name text,description text,brand text,
  currency_code text,price_minor_units bigint,stock_quantity integer,images jsonb,attributes jsonb,
  created_at timestamptz
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select p.id,p.seller_id,s.display_name,p.category,p.name,p.description,p.brand,p.currency_code,
    p.price_minor_units,p.stock_quantity,p.images,p.attributes,p.created_at
  from rim_private.marketplace_products p
  join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
  where p.status='active' and p.stock_quantity>0 and p.age_restriction=0 and not p.requires_age_verification
    and (p_category is null or p.category=p_category)
    and (coalesce(btrim(p_query),'')='' or
      p.name ilike '%'||left(btrim(p_query),80)||'%' or p.description ilike '%'||left(btrim(p_query),80)||'%')
  order by p.created_at desc,p.id
  limit least(greatest(coalesce(p_limit,30),1),100)
  offset least(greatest(coalesce(p_offset,0),0),10000)
$$;

create or replace function public.rim_market_admin_list_pending_sellers(p_limit integer default 50)
returns table(seller_id uuid,user_id uuid,display_name text,about text,created_at timestamptz)
language plpgsql stable security definer
set search_path=pg_catalog,auth,public,rim_private
as $market_sellers$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'market_admin_required' using errcode='42501';
  end if;
  return query select s.id,s.user_id,s.display_name,s.about,s.created_at
    from rim_private.marketplace_sellers s where s.status='pending'
    order by s.created_at,s.id limit least(greatest(coalesce(p_limit,50),1),100);
end;
$market_sellers$;

create or replace function public.rim_market_admin_list_pending_products(p_limit integer default 50)
returns table(
  product_id uuid,seller_id uuid,seller_name text,category text,name text,description text,
  currency_code text,price_minor_units bigint,stock_quantity integer,images jsonb,created_at timestamptz
) language plpgsql stable security definer
set search_path=pg_catalog,auth,public,rim_private
as $market_products$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'market_admin_required' using errcode='42501';
  end if;
  return query select p.id,p.seller_id,s.display_name,p.category,p.name,p.description,
    p.currency_code,p.price_minor_units,p.stock_quantity,p.images,p.created_at
    from rim_private.marketplace_products p
    join rim_private.marketplace_sellers s on s.id=p.seller_id
    where p.status='draft' and s.status='active'
    order by p.created_at,p.id limit least(greatest(coalesce(p_limit,50),1),100);
end;
$market_products$;

create or replace function public.rim_market_place_order(
  p_product_id uuid,p_quantity integer,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_product rim_private.marketplace_products%rowtype;
  v_existing rim_private.marketplace_orders%rowtype; v_hash text; v_total numeric;
  v_payment jsonb; v_order uuid; v_seller_user uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_quantity is null or p_quantity not between 1 and 10000
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_market_order' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_idempotency_key,0));
  v_hash:=md5(concat_ws('|',p_product_id::text,p_quantity::text));
  select * into v_existing from rim_private.marketplace_orders
    where buyer_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('order_id',v_existing.id,'status',v_existing.status,'payment_transaction_id',v_existing.payment_transaction_id,'replayed',true);
  end if;
  select p.* into v_product from rim_private.marketplace_products p
    join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
    where p.id=p_product_id and p.status='active' and p.age_restriction=0 and not p.requires_age_verification
    for update of p,s;
  if not found then raise exception 'product_not_available' using errcode='P0002'; end if;
  select user_id into v_seller_user from rim_private.marketplace_sellers where id=v_product.seller_id;
  if v_seller_user=v_actor then raise exception 'seller_cannot_buy_own_product' using errcode='22023'; end if;
  if v_product.stock_quantity<p_quantity then raise exception 'insufficient_product_stock' using errcode='23514'; end if;
  v_total:=v_product.price_minor_units::numeric*p_quantity::numeric;
  if v_total>9223372036854775807 then raise exception 'market_order_total_overflow' using errcode='22003'; end if;
  v_payment:=public.rim_finance_transfer(v_seller_user,v_product.currency_code,v_total::bigint,'market-order-'||p_idempotency_key);
  update rim_private.marketplace_products set stock_quantity=stock_quantity-p_quantity,updated_at=now()
    where id=v_product.id;
  insert into rim_private.marketplace_orders(
    buyer_user_id,seller_user_id,product_id,quantity,unit_price_minor_units,total_minor_units,
    currency_code,payment_transaction_id,idempotency_key,request_hash
  ) values(v_actor,v_seller_user,v_product.id,p_quantity,v_product.price_minor_units,v_total::bigint,
    v_product.currency_code,(v_payment->>'transaction_id')::uuid,p_idempotency_key,v_hash)
    returning id into v_order;
  return jsonb_build_object('order_id',v_order,'status','paid','payment_transaction_id',v_payment->>'transaction_id','replayed',false);
end;
$$;

create or replace function public.rim_market_seller_ship_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='shipped',shipped_at=now()
    where id=p_order_id and seller_user_id=auth.uid() and status='paid';
  if not found then raise exception 'order_not_shippable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_complete_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='completed',completed_at=now()
    where id=p_order_id and buyer_user_id=auth.uid() and status='shipped';
  if not found then raise exception 'order_not_completable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_create_review(
  p_order_id uuid,p_rating smallint,p_body text default ''
) returns uuid language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_actor uuid:=auth.uid(); v_product uuid; v_review uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_rating not between 1 and 5 or char_length(coalesce(p_body,''))>2000 then
    raise exception 'invalid_market_review' using errcode='22023';
  end if;
  select product_id into v_product from rim_private.marketplace_orders
    where id=p_order_id and buyer_user_id=v_actor and status='completed';
  if v_product is null then raise exception 'completed_purchase_required' using errcode='42501'; end if;
  insert into rim_private.marketplace_reviews(order_id,product_id,reviewer_user_id,rating,body)
    values(p_order_id,v_product,v_actor,p_rating,coalesce(p_body,'')) returning id into v_review;
  return v_review;
end;
$$;

create or replace function public.rim_market_my_orders(p_limit integer default 50)
returns table(
  order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,
  currency_code text,status text,created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,
  buyer_user_id uuid,seller_user_id uuid
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,
    o.shipped_at,o.completed_at,o.buyer_user_id,o.seller_user_id
  from rim_private.marketplace_orders o
  join rim_private.marketplace_products p on p.id=o.product_id
  where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
  order by o.created_at desc,o.id desc
  limit least(greatest(coalesce(p_limit,50),1),100)
$$;

revoke all on function public.rim_market_register_seller(text,text) from public,anon,authenticated;
revoke all on function public.rim_market_admin_review_seller(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) from public,anon,authenticated;
revoke all on function public.rim_market_admin_moderate_product(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rim_market_list_products(text,text,integer,integer) from public,anon,authenticated;
revoke all on function public.rim_market_admin_list_pending_sellers(integer) from public,anon,authenticated;
revoke all on function public.rim_market_admin_list_pending_products(integer) from public,anon,authenticated;
revoke all on function public.rim_market_place_order(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_complete_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_create_review(uuid,smallint,text) from public,anon,authenticated;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;

grant execute on function public.rim_market_register_seller(text,text) to authenticated;
grant execute on function public.rim_market_admin_review_seller(uuid,text) to authenticated;
grant execute on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) to authenticated;
grant execute on function public.rim_market_admin_moderate_product(uuid,text,text) to authenticated;
grant execute on function public.rim_market_list_products(text,text,integer,integer) to authenticated;
grant execute on function public.rim_market_admin_list_pending_sellers(integer) to authenticated;
grant execute on function public.rim_market_admin_list_pending_products(integer) to authenticated;
grant execute on function public.rim_market_place_order(uuid,integer,text) to authenticated;
grant execute on function public.rim_market_seller_ship_order(uuid) to authenticated;
grant execute on function public.rim_market_complete_order(uuid) to authenticated;
grant execute on function public.rim_market_create_review(uuid,smallint,text) to authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;

commit;
) then
    raise exception 'invalid_product_image_url' using errcode='22023';
  end if;
  if (select count(*) from jsonb_object_keys(coalesce(p_attributes,'{}'::jsonb)))>40 then
    raise exception 'too_many_product_attributes' using errcode='22023';
  end if;
  insert into rim_private.marketplace_products(
    seller_id,category,name,description,brand,currency_code,price_minor_units,stock_quantity,
    images,attributes,age_restriction,requires_age_verification
  ) values(v_seller,p_category,btrim(p_name),btrim(p_description),nullif(btrim(p_brand),''),p_currency_code,
    p_price_minor_units,p_stock_quantity,p_images,coalesce(p_attributes,'{}'::jsonb),p_age_restriction,
    coalesce(p_requires_age_verification,false)) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.rim_market_admin_moderate_product(
  p_product_id uuid,p_status text,p_note text default ''
) returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'market_admin_required' using errcode='42501';
  end if;
  if p_status not in ('active','rejected') or char_length(coalesce(p_note,''))>500 then
    raise exception 'invalid_moderation_decision' using errcode='22023';
  end if;
  update rim_private.marketplace_products set status=p_status,moderation_note=coalesce(p_note,''),
    reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
    where id=p_product_id and status in ('draft','rejected','active');
  if not found then raise exception 'product_not_moderatable' using errcode='P0002'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_list_products(
  p_query text default '',p_category text default null,p_limit integer default 30,p_offset integer default 0
) returns table(
  product_id uuid,seller_id uuid,seller_name text,category text,name text,description text,brand text,
  currency_code text,price_minor_units bigint,stock_quantity integer,images jsonb,attributes jsonb,
  created_at timestamptz
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select p.id,p.seller_id,s.display_name,p.category,p.name,p.description,p.brand,p.currency_code,
    p.price_minor_units,p.stock_quantity,p.images,p.attributes,p.created_at
  from rim_private.marketplace_products p
  join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
  where p.status='active' and p.stock_quantity>0 and p.age_restriction=0 and not p.requires_age_verification
    and (p_category is null or p.category=p_category)
    and (coalesce(btrim(p_query),'')='' or
      p.name ilike '%'||left(btrim(p_query),80)||'%' or p.description ilike '%'||left(btrim(p_query),80)||'%')
  order by p.created_at desc,p.id
  limit least(greatest(coalesce(p_limit,30),1),100)
  offset least(greatest(coalesce(p_offset,0),0),10000)
$$;

create or replace function public.rim_market_place_order(
  p_product_id uuid,p_quantity integer,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_product rim_private.marketplace_products%rowtype;
  v_existing rim_private.marketplace_orders%rowtype; v_hash text; v_total numeric;
  v_payment jsonb; v_order uuid; v_seller_user uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_quantity is null or p_quantity not between 1 and 10000
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_market_order' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_idempotency_key,0));
  v_hash:=md5(concat_ws('|',p_product_id::text,p_quantity::text));
  select * into v_existing from rim_private.marketplace_orders
    where buyer_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('order_id',v_existing.id,'status',v_existing.status,'payment_transaction_id',v_existing.payment_transaction_id,'replayed',true);
  end if;
  select p.* into v_product from rim_private.marketplace_products p
    join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
    where p.id=p_product_id and p.status='active' and p.age_restriction=0 and not p.requires_age_verification
    for update of p;
  if not found then raise exception 'product_not_available' using errcode='P0002'; end if;
  select user_id into v_seller_user from rim_private.marketplace_sellers where id=v_product.seller_id;
  if v_seller_user=v_actor then raise exception 'seller_cannot_buy_own_product' using errcode='22023'; end if;
  if v_product.stock_quantity<p_quantity then raise exception 'insufficient_product_stock' using errcode='23514'; end if;
  v_total:=v_product.price_minor_units::numeric*p_quantity::numeric;
  if v_total>9223372036854775807 then raise exception 'market_order_total_overflow' using errcode='22003'; end if;
  v_payment:=public.rim_finance_transfer(v_seller_user,v_product.currency_code,v_total::bigint,'market-order-'||p_idempotency_key);
  update rim_private.marketplace_products set stock_quantity=stock_quantity-p_quantity,updated_at=now()
    where id=v_product.id;
  insert into rim_private.marketplace_orders(
    buyer_user_id,seller_user_id,product_id,quantity,unit_price_minor_units,total_minor_units,
    currency_code,payment_transaction_id,idempotency_key,request_hash
  ) values(v_actor,v_seller_user,v_product.id,p_quantity,v_product.price_minor_units,v_total::bigint,
    v_product.currency_code,(v_payment->>'transaction_id')::uuid,p_idempotency_key,v_hash)
    returning id into v_order;
  return jsonb_build_object('order_id',v_order,'status','paid','payment_transaction_id',v_payment->>'transaction_id','replayed',false);
end;
$$;

create or replace function public.rim_market_seller_ship_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='shipped',shipped_at=now()
    where id=p_order_id and seller_user_id=auth.uid() and status='paid';
  if not found then raise exception 'order_not_shippable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_complete_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='completed',completed_at=now()
    where id=p_order_id and buyer_user_id=auth.uid() and status='shipped';
  if not found then raise exception 'order_not_completable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_create_review(
  p_order_id uuid,p_rating smallint,p_body text default ''
) returns uuid language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_actor uuid:=auth.uid(); v_product uuid; v_review uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_rating not between 1 and 5 or char_length(coalesce(p_body,''))>2000 then
    raise exception 'invalid_market_review' using errcode='22023';
  end if;
  select product_id into v_product from rim_private.marketplace_orders
    where id=p_order_id and buyer_user_id=v_actor and status='completed';
  if v_product is null then raise exception 'completed_purchase_required' using errcode='42501'; end if;
  insert into rim_private.marketplace_reviews(order_id,product_id,reviewer_user_id,rating,body)
    values(p_order_id,v_product,v_actor,p_rating,coalesce(p_body,'')) returning id into v_review;
  return v_review;
end;
$$;

create or replace function public.rim_market_my_orders(p_limit integer default 50)
returns table(
  order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,
  currency_code text,status text,created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,
  buyer_user_id uuid,seller_user_id uuid
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,
    o.shipped_at,o.completed_at,o.buyer_user_id,o.seller_user_id
  from rim_private.marketplace_orders o
  join rim_private.marketplace_products p on p.id=o.product_id
  where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
  order by o.created_at desc,o.id desc
  limit least(greatest(coalesce(p_limit,50),1),100)
$$;

revoke all on function public.rim_market_register_seller(text,text) from public,anon,authenticated;
revoke all on function public.rim_market_admin_review_seller(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) from public,anon,authenticated;
revoke all on function public.rim_market_admin_moderate_product(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rim_market_list_products(text,text,integer,integer) from public,anon,authenticated;
revoke all on function public.rim_market_place_order(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_complete_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_create_review(uuid,smallint,text) from public,anon,authenticated;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;

grant execute on function public.rim_market_register_seller(text,text) to authenticated;
grant execute on function public.rim_market_admin_review_seller(uuid,text) to authenticated;
grant execute on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) to authenticated;
grant execute on function public.rim_market_admin_moderate_product(uuid,text,text) to authenticated;
grant execute on function public.rim_market_list_products(text,text,integer,integer) to authenticated;
grant execute on function public.rim_market_place_order(uuid,integer,text) to authenticated;
grant execute on function public.rim_market_seller_ship_order(uuid) to authenticated;
grant execute on function public.rim_market_complete_order(uuid) to authenticated;
grant execute on function public.rim_market_create_review(uuid,smallint,text) to authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;

commit;
) then
    raise exception 'invalid_product_image_url' using errcode='22023';
  end if;
  if (select count(*) from jsonb_object_keys(coalesce(p_attributes,'{}'::jsonb)))>40 then
    raise exception 'too_many_product_attributes' using errcode='22023';
  end if;
  insert into rim_private.marketplace_products(
    seller_id,category,name,description,brand,currency_code,price_minor_units,stock_quantity,
    images,attributes,age_restriction,requires_age_verification
  ) values(v_seller,p_category,btrim(p_name),btrim(p_description),nullif(btrim(p_brand),''),p_currency_code,
    p_price_minor_units,p_stock_quantity,p_images,coalesce(p_attributes,'{}'::jsonb),p_age_restriction,
    coalesce(p_requires_age_verification,false)) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.rim_market_admin_moderate_product(
  p_product_id uuid,p_status text,p_note text default ''
) returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'market_admin_required' using errcode='42501';
  end if;
  if p_status not in ('active','rejected') or char_length(coalesce(p_note,''))>500 then
    raise exception 'invalid_moderation_decision' using errcode='22023';
  end if;
  update rim_private.marketplace_products set status=p_status,moderation_note=coalesce(p_note,''),
    reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
    where id=p_product_id and status in ('draft','rejected','active');
  if not found then raise exception 'product_not_moderatable' using errcode='P0002'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_list_products(
  p_query text default '',p_category text default null,p_limit integer default 30,p_offset integer default 0
) returns table(
  product_id uuid,seller_id uuid,seller_name text,category text,name text,description text,brand text,
  currency_code text,price_minor_units bigint,stock_quantity integer,images jsonb,attributes jsonb,
  created_at timestamptz
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select p.id,p.seller_id,s.display_name,p.category,p.name,p.description,p.brand,p.currency_code,
    p.price_minor_units,p.stock_quantity,p.images,p.attributes,p.created_at
  from rim_private.marketplace_products p
  join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
  where p.status='active' and p.stock_quantity>0 and p.age_restriction=0 and not p.requires_age_verification
    and (p_category is null or p.category=p_category)
    and (coalesce(btrim(p_query),'')='' or
      p.name ilike '%'||left(btrim(p_query),80)||'%' or p.description ilike '%'||left(btrim(p_query),80)||'%')
  order by p.created_at desc,p.id
  limit least(greatest(coalesce(p_limit,30),1),100)
  offset least(greatest(coalesce(p_offset,0),0),10000)
$$;

create or replace function public.rim_market_place_order(
  p_product_id uuid,p_quantity integer,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_product rim_private.marketplace_products%rowtype;
  v_existing rim_private.marketplace_orders%rowtype; v_hash text; v_total numeric;
  v_payment jsonb; v_order uuid; v_seller_user uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_quantity is null or p_quantity not between 1 and 10000
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_market_order' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_idempotency_key,0));
  v_hash:=md5(concat_ws('|',p_product_id::text,p_quantity::text));
  select * into v_existing from rim_private.marketplace_orders
    where buyer_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('order_id',v_existing.id,'status',v_existing.status,'payment_transaction_id',v_existing.payment_transaction_id,'replayed',true);
  end if;
  select p.* into v_product from rim_private.marketplace_products p
    join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
    where p.id=p_product_id and p.status='active' and p.age_restriction=0 and not p.requires_age_verification
    for update of p,s;
  if not found then raise exception 'product_not_available' using errcode='P0002'; end if;
  select user_id into v_seller_user from rim_private.marketplace_sellers where id=v_product.seller_id;
  if v_seller_user=v_actor then raise exception 'seller_cannot_buy_own_product' using errcode='22023'; end if;
  if v_product.stock_quantity<p_quantity then raise exception 'insufficient_product_stock' using errcode='23514'; end if;
  v_total:=v_product.price_minor_units::numeric*p_quantity::numeric;
  if v_total>9223372036854775807 then raise exception 'market_order_total_overflow' using errcode='22003'; end if;
  v_payment:=public.rim_finance_transfer(v_seller_user,v_product.currency_code,v_total::bigint,'market-order-'||p_idempotency_key);
  update rim_private.marketplace_products set stock_quantity=stock_quantity-p_quantity,updated_at=now()
    where id=v_product.id;
  insert into rim_private.marketplace_orders(
    buyer_user_id,seller_user_id,product_id,quantity,unit_price_minor_units,total_minor_units,
    currency_code,payment_transaction_id,idempotency_key,request_hash
  ) values(v_actor,v_seller_user,v_product.id,p_quantity,v_product.price_minor_units,v_total::bigint,
    v_product.currency_code,(v_payment->>'transaction_id')::uuid,p_idempotency_key,v_hash)
    returning id into v_order;
  return jsonb_build_object('order_id',v_order,'status','paid','payment_transaction_id',v_payment->>'transaction_id','replayed',false);
end;
$$;

create or replace function public.rim_market_seller_ship_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='shipped',shipped_at=now()
    where id=p_order_id and seller_user_id=auth.uid() and status='paid';
  if not found then raise exception 'order_not_shippable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_complete_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='completed',completed_at=now()
    where id=p_order_id and buyer_user_id=auth.uid() and status='shipped';
  if not found then raise exception 'order_not_completable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_create_review(
  p_order_id uuid,p_rating smallint,p_body text default ''
) returns uuid language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_actor uuid:=auth.uid(); v_product uuid; v_review uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_rating not between 1 and 5 or char_length(coalesce(p_body,''))>2000 then
    raise exception 'invalid_market_review' using errcode='22023';
  end if;
  select product_id into v_product from rim_private.marketplace_orders
    where id=p_order_id and buyer_user_id=v_actor and status='completed';
  if v_product is null then raise exception 'completed_purchase_required' using errcode='42501'; end if;
  insert into rim_private.marketplace_reviews(order_id,product_id,reviewer_user_id,rating,body)
    values(p_order_id,v_product,v_actor,p_rating,coalesce(p_body,'')) returning id into v_review;
  return v_review;
end;
$$;

create or replace function public.rim_market_my_orders(p_limit integer default 50)
returns table(
  order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,
  currency_code text,status text,created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,
  buyer_user_id uuid,seller_user_id uuid
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,
    o.shipped_at,o.completed_at,o.buyer_user_id,o.seller_user_id
  from rim_private.marketplace_orders o
  join rim_private.marketplace_products p on p.id=o.product_id
  where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
  order by o.created_at desc,o.id desc
  limit least(greatest(coalesce(p_limit,50),1),100)
$$;

revoke all on function public.rim_market_register_seller(text,text) from public,anon,authenticated;
revoke all on function public.rim_market_admin_review_seller(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) from public,anon,authenticated;
revoke all on function public.rim_market_admin_moderate_product(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rim_market_list_products(text,text,integer,integer) from public,anon,authenticated;
revoke all on function public.rim_market_place_order(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_complete_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_create_review(uuid,smallint,text) from public,anon,authenticated;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;

grant execute on function public.rim_market_register_seller(text,text) to authenticated;
grant execute on function public.rim_market_admin_review_seller(uuid,text) to authenticated;
grant execute on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) to authenticated;
grant execute on function public.rim_market_admin_moderate_product(uuid,text,text) to authenticated;
grant execute on function public.rim_market_list_products(text,text,integer,integer) to authenticated;
grant execute on function public.rim_market_place_order(uuid,integer,text) to authenticated;
grant execute on function public.rim_market_seller_ship_order(uuid) to authenticated;
grant execute on function public.rim_market_complete_order(uuid) to authenticated;
grant execute on function public.rim_market_create_review(uuid,smallint,text) to authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;

commit;
) then
    raise exception 'invalid_product_image_url' using errcode='22023';
  end if;
  if (select count(*) from jsonb_object_keys(coalesce(p_attributes,'{}'::jsonb)))>40 then
    raise exception 'too_many_product_attributes' using errcode='22023';
  end if;
  insert into rim_private.marketplace_products(
    seller_id,category,name,description,brand,currency_code,price_minor_units,stock_quantity,
    images,attributes,age_restriction,requires_age_verification
  ) values(v_seller,p_category,btrim(p_name),btrim(p_description),nullif(btrim(p_brand),''),p_currency_code,
    p_price_minor_units,p_stock_quantity,p_images,coalesce(p_attributes,'{}'::jsonb),p_age_restriction,
    coalesce(p_requires_age_verification,false)) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.rim_market_admin_moderate_product(
  p_product_id uuid,p_status text,p_note text default ''
) returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'market_admin_required' using errcode='42501';
  end if;
  if p_status not in ('active','rejected') or char_length(coalesce(p_note,''))>500 then
    raise exception 'invalid_moderation_decision' using errcode='22023';
  end if;
  update rim_private.marketplace_products set status=p_status,moderation_note=coalesce(p_note,''),
    reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
    where id=p_product_id and status in ('draft','rejected','active');
  if not found then raise exception 'product_not_moderatable' using errcode='P0002'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_list_products(
  p_query text default '',p_category text default null,p_limit integer default 30,p_offset integer default 0
) returns table(
  product_id uuid,seller_id uuid,seller_name text,category text,name text,description text,brand text,
  currency_code text,price_minor_units bigint,stock_quantity integer,images jsonb,attributes jsonb,
  created_at timestamptz
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select p.id,p.seller_id,s.display_name,p.category,p.name,p.description,p.brand,p.currency_code,
    p.price_minor_units,p.stock_quantity,p.images,p.attributes,p.created_at
  from rim_private.marketplace_products p
  join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
  where p.status='active' and p.stock_quantity>0 and p.age_restriction=0 and not p.requires_age_verification
    and (p_category is null or p.category=p_category)
    and (coalesce(btrim(p_query),'')='' or
      p.name ilike '%'||left(btrim(p_query),80)||'%' or p.description ilike '%'||left(btrim(p_query),80)||'%')
  order by p.created_at desc,p.id
  limit least(greatest(coalesce(p_limit,30),1),100)
  offset least(greatest(coalesce(p_offset,0),0),10000)
$$;

create or replace function public.rim_market_place_order(
  p_product_id uuid,p_quantity integer,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_product rim_private.marketplace_products%rowtype;
  v_existing rim_private.marketplace_orders%rowtype; v_hash text; v_total numeric;
  v_payment jsonb; v_order uuid; v_seller_user uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_quantity is null or p_quantity not between 1 and 10000
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_market_order' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_idempotency_key,0));
  v_hash:=md5(concat_ws('|',p_product_id::text,p_quantity::text));
  select * into v_existing from rim_private.marketplace_orders
    where buyer_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('order_id',v_existing.id,'status',v_existing.status,'payment_transaction_id',v_existing.payment_transaction_id,'replayed',true);
  end if;
  select p.* into v_product from rim_private.marketplace_products p
    join rim_private.marketplace_sellers s on s.id=p.seller_id and s.status='active'
    where p.id=p_product_id and p.status='active' and p.age_restriction=0 and not p.requires_age_verification
    for update of p;
  if not found then raise exception 'product_not_available' using errcode='P0002'; end if;
  select user_id into v_seller_user from rim_private.marketplace_sellers where id=v_product.seller_id;
  if v_seller_user=v_actor then raise exception 'seller_cannot_buy_own_product' using errcode='22023'; end if;
  if v_product.stock_quantity<p_quantity then raise exception 'insufficient_product_stock' using errcode='23514'; end if;
  v_total:=v_product.price_minor_units::numeric*p_quantity::numeric;
  if v_total>9223372036854775807 then raise exception 'market_order_total_overflow' using errcode='22003'; end if;
  v_payment:=public.rim_finance_transfer(v_seller_user,v_product.currency_code,v_total::bigint,'market-order-'||p_idempotency_key);
  update rim_private.marketplace_products set stock_quantity=stock_quantity-p_quantity,updated_at=now()
    where id=v_product.id;
  insert into rim_private.marketplace_orders(
    buyer_user_id,seller_user_id,product_id,quantity,unit_price_minor_units,total_minor_units,
    currency_code,payment_transaction_id,idempotency_key,request_hash
  ) values(v_actor,v_seller_user,v_product.id,p_quantity,v_product.price_minor_units,v_total::bigint,
    v_product.currency_code,(v_payment->>'transaction_id')::uuid,p_idempotency_key,v_hash)
    returning id into v_order;
  return jsonb_build_object('order_id',v_order,'status','paid','payment_transaction_id',v_payment->>'transaction_id','replayed',false);
end;
$$;

create or replace function public.rim_market_seller_ship_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='shipped',shipped_at=now()
    where id=p_order_id and seller_user_id=auth.uid() and status='paid';
  if not found then raise exception 'order_not_shippable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_complete_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.marketplace_orders set status='completed',completed_at=now()
    where id=p_order_id and buyer_user_id=auth.uid() and status='shipped';
  if not found then raise exception 'order_not_completable' using errcode='42501'; end if;
  return true;
end;
$$;

create or replace function public.rim_market_create_review(
  p_order_id uuid,p_rating smallint,p_body text default ''
) returns uuid language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_actor uuid:=auth.uid(); v_product uuid; v_review uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_rating not between 1 and 5 or char_length(coalesce(p_body,''))>2000 then
    raise exception 'invalid_market_review' using errcode='22023';
  end if;
  select product_id into v_product from rim_private.marketplace_orders
    where id=p_order_id and buyer_user_id=v_actor and status='completed';
  if v_product is null then raise exception 'completed_purchase_required' using errcode='42501'; end if;
  insert into rim_private.marketplace_reviews(order_id,product_id,reviewer_user_id,rating,body)
    values(p_order_id,v_product,v_actor,p_rating,coalesce(p_body,'')) returning id into v_review;
  return v_review;
end;
$$;

create or replace function public.rim_market_my_orders(p_limit integer default 50)
returns table(
  order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,
  currency_code text,status text,created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,
  buyer_user_id uuid,seller_user_id uuid
) language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,
    o.shipped_at,o.completed_at,o.buyer_user_id,o.seller_user_id
  from rim_private.marketplace_orders o
  join rim_private.marketplace_products p on p.id=o.product_id
  where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
  order by o.created_at desc,o.id desc
  limit least(greatest(coalesce(p_limit,50),1),100)
$$;

revoke all on function public.rim_market_register_seller(text,text) from public,anon,authenticated;
revoke all on function public.rim_market_admin_review_seller(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) from public,anon,authenticated;
revoke all on function public.rim_market_admin_moderate_product(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rim_market_list_products(text,text,integer,integer) from public,anon,authenticated;
revoke all on function public.rim_market_place_order(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_complete_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_create_review(uuid,smallint,text) from public,anon,authenticated;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;

grant execute on function public.rim_market_register_seller(text,text) to authenticated;
grant execute on function public.rim_market_admin_review_seller(uuid,text) to authenticated;
grant execute on function public.rim_market_create_product(text,text,text,text,text,bigint,integer,jsonb,jsonb,smallint,boolean) to authenticated;
grant execute on function public.rim_market_admin_moderate_product(uuid,text,text) to authenticated;
grant execute on function public.rim_market_list_products(text,text,integer,integer) to authenticated;
grant execute on function public.rim_market_place_order(uuid,integer,text) to authenticated;
grant execute on function public.rim_market_seller_ship_order(uuid) to authenticated;
grant execute on function public.rim_market_complete_order(uuid) to authenticated;
grant execute on function public.rim_market_create_review(uuid,smallint,text) to authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;

commit;
