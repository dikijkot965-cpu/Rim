\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 MCP contract test only.
do $roles$
begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; else alter role service_role bypassrls; end if;
end
$roles$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
insert into auth.users values ('00000000-0000-4000-8000-000000000001');
\i supabase/migrations/20261209024610_rim_financial_core_v1.sql
\i supabase/migrations/20261209043314_rim_exchange_v1.sql
\i supabase/migrations/20261209045346_rim_mcp_v1.sql

set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
insert into public.rim_mcp_connections(owner_user_id,name,token_hash,scopes,expires_at)
values('00000000-0000-4000-8000-000000000001','Test MCP','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  array['identity:read','conversations:metadata:read'],clock_timestamp()+interval '30 days');
do $mcp$
declare cid uuid; allowed boolean; row_count integer;
begin
  select id into cid from public.rim_mcp_connections where name='Test MCP';
  if not public.rim_mcp_check_rate_limit(cid,2,60) then raise exception 'first MCP request was rate limited'; end if;
  if not public.rim_mcp_check_rate_limit(cid,2,60) then raise exception 'second MCP request was rate limited'; end if;
  if public.rim_mcp_check_rate_limit(cid,2,60) then raise exception 'MCP rate limit did not engage'; end if;
  select count(*) into row_count from public.rim_mcp_list_financial_accounts('00000000-0000-4000-8000-000000000001');
  if row_count<>0 then raise exception 'unexpected financial fixture rows'; end if;
  select count(*) into row_count from public.rim_mcp_list_exchange_markets();
  if row_count<>0 then raise exception 'unexpected market fixture rows'; end if;
  begin
    perform public.rim_mcp_get_order_book('00000000-0000-4000-8000-000000000099',20);
    raise exception 'MCP order-book returned a missing market';
  exception when no_data_found then null; end;
  select count(*) into row_count from public.rim_mcp_my_orders('00000000-0000-4000-8000-000000000001',25);
  if row_count<>0 then raise exception 'unexpected exchange order fixture rows'; end if;
  insert into public.rim_mcp_audit(connection_id,owner_user_id,method,tool_name,result_code,duration_ms)
  values(cid,'00000000-0000-4000-8000-000000000001','tools/call','rim.identity.me','ok',4);
  if (select count(*) from public.rim_mcp_audit where connection_id=cid)<>1 then raise exception 'MCP audit append failed'; end if;
end
$mcp$;
reset role;

do $acl$
begin
  if has_table_privilege('authenticated','public.rim_mcp_connections','select')
     or has_table_privilege('anon','public.rim_mcp_audit','select')
     or has_table_privilege('authenticated','public.rim_mcp_rate_buckets','select') then
    raise exception 'MCP tables exposed to API roles';
  end if;
  if has_function_privilege('authenticated','public.rim_mcp_check_rate_limit(uuid,integer,integer)','execute')
     or has_function_privilege('anon','public.rim_mcp_list_financial_accounts(uuid)','execute')
     or not has_function_privilege('service_role','public.rim_mcp_list_financial_accounts(uuid)','execute') then
    raise exception 'MCP service-only RPC ACL incorrect';
  end if;
end
$acl$;
select 'RIM MCP PostgreSQL 17 integration passed' as result;
