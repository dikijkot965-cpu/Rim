-- Currency catalogue RPC and initial closed-loop RIM ruble unit.
-- RUB-RIM is an internal ledger unit, not a claim on or redemption promise for external RUB.
begin;

create or replace function public.rim_finance_list_currencies()
returns table (
  currency_code text,
  name text,
  symbol text,
  fraction_digits smallint,
  status text,
  allow_transfers boolean,
  allow_trading boolean,
  total_supply_minor_units bigint,
  max_supply_minor_units bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, auth, rim_private
as $function$
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  return query
    select c.currency_code,c.name,c.symbol,c.fraction_digits,c.status,
      c.allow_transfers,c.allow_trading,c.total_supply_minor_units,c.max_supply_minor_units
    from rim_private.financial_currencies c
    where c.status = 'active'
    order by c.currency_code;
end;
$function$;

revoke all on function public.rim_finance_list_currencies() from public,anon,authenticated;
grant execute on function public.rim_finance_list_currencies() to authenticated;

do $seed$
declare
  v_admin uuid;
begin
  if not exists (
    select 1 from rim_private.financial_currencies where currency_code = 'RUB-RIM'
  ) then
    select r.user_id into v_admin
    from public.app_user_roles r
    where r.role in ('admin','superadmin')
    order by r.user_id
    limit 1;
    if v_admin is null then
      raise exception 'financial_admin_required_for_rubrim_seed' using errcode = '42501';
    end if;
    perform set_config('request.jwt.claim.sub',v_admin::text,true);
    perform public.rim_finance_create_currency('RUB-RIM'::text,'Рубль RIM'::text,'₽R'::text,2::smallint,null::bigint);
  end if;
end
$seed$;

comment on function public.rim_finance_list_currencies() is
  'Lists active closed-loop RIM currencies for authenticated wallet and product selectors.';

commit;
