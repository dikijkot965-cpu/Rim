-- Admin-only bank directory for platform review workflows.
-- The public bank directory remains limited to active banks.
begin;

create or replace function public.rim_bank_admin_list()
returns table (
  bank_id uuid,
  slug text,
  name text,
  short_name text,
  description text,
  status text,
  deposit_product_count bigint,
  loan_product_count bigint,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, rim_private
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not exists (
    select 1
    from public.app_user_roles r
    where r.user_id = v_actor
      and r.role in ('admin','superadmin')
  ) then
    raise exception 'bank_platform_admin_required' using errcode = '42501';
  end if;

  return query
    select b.id,b.slug,b.name,b.short_name,b.description,b.status,
      (select count(*) from rim_private.bank_deposit_products p where p.bank_id=b.id),
      (select count(*) from rim_private.bank_loan_products p where p.bank_id=b.id),
      b.created_at
    from rim_private.banks b
    order by b.created_at desc,b.id;
end;
$function$;

revoke all on function public.rim_bank_admin_list() from public,anon,authenticated;
grant execute on function public.rim_bank_admin_list() to authenticated;

commit;
