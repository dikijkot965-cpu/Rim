-- Read-only readiness diagnostic for bank balance-sheet and RCB reserve reporting.
-- Run against the RIM Messenger Supabase database. This script performs SELECTs only.
-- It does not create accounts, post entries, promote staged SQL or change permissions.

with account_positions as (
  select
    a.owner_type,
    a.account_type,
    a.currency_code,
    count(distinct a.id)::bigint as account_count,
    coalesce(sum(
      case
        when t.status = 'posted' and e.side = 'debit'
          and a.account_type in ('asset', 'expense') then e.amount_minor_units
        when t.status = 'posted' and e.side = 'credit'
          and a.account_type in ('liability', 'equity', 'income') then e.amount_minor_units
        when t.status = 'posted' and e.side = 'credit'
          and a.account_type in ('asset', 'expense') then -e.amount_minor_units
        when t.status = 'posted' and e.side = 'debit'
          and a.account_type in ('liability', 'equity', 'income') then -e.amount_minor_units
        else 0
      end
    ), 0)::numeric as normal_balance_minor_units
  from rim_private.financial_accounts a
  left join rim_private.financial_entries e on e.account_id = a.id
  left join rim_private.financial_transactions t on t.id = e.transaction_id
  group by a.owner_type, a.account_type, a.currency_code
),
readiness as (
  select 'bank_directory'::text as section, 'banks'::text as item,
    count(*)::bigint as observed_count, null::text as detail
  from rim_private.banks
  union all
  select 'ledger', 'posted_transactions', count(*)::bigint, null
  from rim_private.financial_transactions where status = 'posted'
  union all
  select 'staged_schema', 'bank_deposit_contracts',
    case when to_regclass('rim_private.bank_deposit_contracts') is null then 0 else 1 end,
    '1 means table exists; 0 means staged contract schema is not installed'
  union all
  select 'staged_schema', 'bank_loan_contracts',
    case when to_regclass('rim_private.bank_loan_contracts') is null then 0 else 1 end,
    '1 means table exists; 0 means staged contract schema is not installed'
  union all
  select 'staged_schema', 'rcb_official_appointments',
    case when to_regclass('rim_private.rcb_official_appointments') is null then 0 else 1 end,
    '1 means table exists; 0 means RCB authority schema is not installed'
  union all
  select 'staged_schema', 'rcb_policy_decisions',
    case when to_regclass('rim_private.rcb_policy_decisions') is null then 0 else 1 end,
    '1 means table exists; 0 means RCB policy schema is not installed'
  union all
  select 'banking_readiness', 'bank_asset_accounts',
    count(*)::bigint,
    'Generic bank asset accounts; this count is not proof of central-bank reserves'
  from rim_private.financial_accounts
  where owner_type='bank' and account_type='asset'
  union all
  select 'banking_readiness', 'bank_reserve_account_classification',
    case when exists (
      select 1 from information_schema.columns
      where table_schema='rim_private' and table_name='financial_accounts'
        and column_name in ('account_subtype','account_purpose')
    ) then 1 else 0 end,
    '1 means a reserve/asset subtype column exists; 0 means reserves cannot be distinguished from other bank assets'
)
select 'account_position'::text as section,
  owner_type || '/' || account_type || '/' || currency_code as item,
  account_count as observed_count,
  normal_balance_minor_units::text as detail
from account_positions
union all
select section, item, observed_count, detail from readiness
order by section, item;
