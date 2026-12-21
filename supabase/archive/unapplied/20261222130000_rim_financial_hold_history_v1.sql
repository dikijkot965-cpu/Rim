-- STAGED / UNAPPLIED — authenticated users can inspect only holds on their own wallet accounts.
-- No direct table grants are added; the RPC is read-only and bounded.
begin;

create or replace function public.rim_finance_my_holds()
returns table(
  hold_id uuid,currency_code text,currency_name text,currency_symbol text,
  fraction_digits smallint,amount_minor_units bigint,hold_status text,
  expires_at timestamptz,created_at timestamptz
) language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query
    select h.id,a.currency_code,c.name,c.symbol,c.fraction_digits,
      h.amount_minor_units,h.status,h.expires_at,h.created_at
    from rim_private.financial_holds h
    join rim_private.financial_accounts a on a.id=h.account_id
    join rim_private.financial_currencies c on c.currency_code=a.currency_code
    where a.owner_type='user' and a.owner_id=auth.uid() and a.account_type='liability'
    order by h.created_at desc,h.id desc
    limit 100;
end;
$$;

revoke all on function public.rim_finance_my_holds() from public,anon,authenticated;
grant execute on function public.rim_finance_my_holds() to authenticated;

commit;
