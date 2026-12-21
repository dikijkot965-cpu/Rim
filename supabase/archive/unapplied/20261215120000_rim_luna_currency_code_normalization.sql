-- STAGED / UNAPPLIED — normalize the platform's legacy LUN code to LUNA.
-- This is not an executable production migration until the full schema-parity gate is cleared.
-- It preserves account UUIDs and refuses to rewrite any ledger or contract history.
begin;
set local lock_timeout = '10s';

lock table
  rim_private.financial_currencies,
  rim_private.financial_accounts,
  rim_private.financial_entries,
  rim_private.financial_holds,
  rim_private.financial_cash_requests,
  rim_private.financial_payment_instructions,
  rim_private.bank_deposit_products,
  rim_private.bank_loan_products,
  rim_private.exchange_markets
in share row exclusive mode;

do $luna_code_normalization$
declare
  v_legacy rim_private.financial_currencies%rowtype;
begin
  select * into v_legacy
  from rim_private.financial_currencies
  where currency_code='LUN'
  for update;

  if not found then
    if exists(select 1 from rim_private.financial_currencies where currency_code='LUNA' and status='active') then
      return;
    end if;
    raise exception 'legacy_lun_currency_missing' using errcode='P0002';
  end if;

  if v_legacy.status='retired'
     and not exists(select 1 from rim_private.financial_accounts where currency_code='LUN')
     and exists(
       select 1 from rim_private.financial_currencies c
       where c.currency_code='LUNA' and c.status='active'
         and c.name=v_legacy.name and c.symbol=v_legacy.symbol
         and c.fraction_digits=v_legacy.fraction_digits
         and c.max_supply_minor_units is not distinct from v_legacy.max_supply_minor_units
         and c.total_supply_minor_units=v_legacy.total_supply_minor_units
         and c.issuer_user_id=v_legacy.issuer_user_id
     ) then
    return;
  end if;

  if exists(select 1 from rim_private.financial_currencies where currency_code='LUNA') then
    raise exception 'luna_currency_code_conflict' using errcode='23505';
  end if;
  if v_legacy.status is distinct from 'active' then
    raise exception 'legacy_lun_currency_not_active' using errcode='55000';
  end if;
  if v_legacy.total_supply_minor_units<>0 then
    raise exception 'legacy_lun_currency_has_supply' using errcode='55000';
  end if;

  -- Never rewrite immutable or externally meaningful history during a code rename.
  if exists(select 1 from rim_private.financial_entries where currency_code='LUN') then
    raise exception 'legacy_lun_has_ledger_entries' using errcode='55000';
  end if;
  if exists(
    select 1 from rim_private.financial_holds h
    join rim_private.financial_accounts a on a.id=h.account_id
    where a.currency_code='LUN'
  ) then
    raise exception 'legacy_lun_has_hold_history' using errcode='55000';
  end if;
  if exists(select 1 from rim_private.financial_cash_requests where currency_code='LUN') then
    raise exception 'legacy_lun_has_cash_request_history' using errcode='55000';
  end if;
  if exists(select 1 from rim_private.financial_payment_instructions where currency_code='LUN') then
    raise exception 'legacy_lun_has_payment_instructions' using errcode='55000';
  end if;
  if exists(select 1 from rim_private.bank_deposit_products where currency_code='LUN')
     or exists(select 1 from rim_private.bank_loan_products where currency_code='LUN') then
    raise exception 'legacy_lun_has_bank_products' using errcode='55000';
  end if;
  if exists(
    select 1 from rim_private.exchange_markets
    where base_currency_code='LUN' or quote_currency_code='LUN'
  ) then
    raise exception 'legacy_lun_has_exchange_markets' using errcode='55000';
  end if;

  insert into rim_private.financial_currencies(
    currency_code,name,symbol,fraction_digits,status,allow_transfers,allow_trading,
    max_supply_minor_units,total_supply_minor_units,issuer_user_id,created_at,updated_at
  ) values (
    'LUNA',v_legacy.name,v_legacy.symbol,v_legacy.fraction_digits,v_legacy.status,
    v_legacy.allow_transfers,v_legacy.allow_trading,v_legacy.max_supply_minor_units,
    v_legacy.total_supply_minor_units,v_legacy.issuer_user_id,v_legacy.created_at,clock_timestamp()
  );

  -- No posted entries exist, so account identity is preserved while its code is normalized.
  update rim_private.financial_accounts
  set currency_code='LUNA',updated_at=clock_timestamp()
  where currency_code='LUN';

  update rim_private.financial_currencies
  set status='retired',allow_transfers=false,allow_trading=false,updated_at=clock_timestamp()
  where currency_code='LUN';
end
$luna_code_normalization$;

commit;
