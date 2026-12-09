-- Non-destructive emergency rollback for RIM Financial Core v1.
-- This disables client RPC entry points while preserving every ledger row.
-- Do not DROP the rim_private schema after any user has received a balance.
revoke all on function public.rim_finance_create_currency(text,text,text,smallint,bigint) from public, anon, authenticated;
revoke all on function public.rim_finance_open_my_wallet(text) from public, anon, authenticated;
revoke all on function public.rim_finance_my_accounts() from public, anon, authenticated;
revoke all on function public.rim_finance_my_transactions(integer) from public, anon, authenticated;
revoke all on function public.rim_finance_transfer(uuid,text,bigint,text) from public, anon, authenticated;
revoke all on function public.rim_finance_create_hold(text,bigint,text,timestamptz) from public, anon, authenticated;
revoke all on function public.rim_finance_release_my_hold(uuid) from public, anon, authenticated;
revoke all on function public.rim_finance_issue_to_user(uuid,text,bigint,text) from public, anon, authenticated;
