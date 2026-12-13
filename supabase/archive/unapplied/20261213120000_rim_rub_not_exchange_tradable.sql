-- RUB is a settlement currency, not an exchange-traded instrument.
-- The catalogue's historical storage code remains RUB-RIM until the canonical
-- currency-key migration is reviewed separately.
begin;

create or replace function rim_private.reject_rub_exchange_instrument()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, rim_private
as $function$
declare
  v_base text;
  v_quote text;
begin
  if tg_table_name = 'exchange_markets' then
    v_base := new.base_currency_code;
    v_quote := new.quote_currency_code;
  elsif tg_table_name = 'exchange_orders' then
    select m.base_currency_code, m.quote_currency_code
      into v_base, v_quote
    from rim_private.exchange_markets m
    where m.id = new.market_id;
  elsif tg_table_name = 'exchange_trades' then
    select m.base_currency_code, m.quote_currency_code
      into v_base, v_quote
    from rim_private.exchange_markets m
    where m.id = new.market_id;
  else
    raise exception 'unsupported_exchange_guard_table' using errcode = '0A000';
  end if;

  if v_base in ('RUB', 'RUB-RIM') or v_quote in ('RUB', 'RUB-RIM') then
    raise exception 'rub_is_not_exchange_tradable' using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function rim_private.reject_rub_exchange_instrument() from public, anon, authenticated;

drop trigger if exists exchange_markets_reject_rub on rim_private.exchange_markets;
create trigger exchange_markets_reject_rub
before insert or update of base_currency_code, quote_currency_code
on rim_private.exchange_markets
for each row execute function rim_private.reject_rub_exchange_instrument();

drop trigger if exists exchange_orders_reject_rub on rim_private.exchange_orders;
create trigger exchange_orders_reject_rub
before insert or update of market_id
on rim_private.exchange_orders
for each row execute function rim_private.reject_rub_exchange_instrument();

drop trigger if exists exchange_trades_reject_rub on rim_private.exchange_trades;
create trigger exchange_trades_reject_rub
before insert
on rim_private.exchange_trades
for each row execute function rim_private.reject_rub_exchange_instrument();

-- Cancel outstanding orders on RUB markets and release their reservations
-- in the same migration transaction. This prevents a retired market from
-- leaving user funds permanently unavailable.
with rub_markets as (
  select id from rim_private.exchange_markets
  where base_currency_code in ('RUB', 'RUB-RIM')
     or quote_currency_code in ('RUB', 'RUB-RIM')
), cancelled_orders as (
  update rim_private.exchange_orders o
  set status = 'cancelled', updated_at = now()
  where o.market_id in (select id from rub_markets)
    and o.status in ('open', 'partial')
  returning o.hold_id
)
update rim_private.financial_holds h
set status = 'released', updated_at = now()
where h.id in (select hold_id from cancelled_orders)
  and h.status = 'active';

update rim_private.exchange_markets
set status = 'retired', updated_at = now()
where base_currency_code in ('RUB', 'RUB-RIM')
   or quote_currency_code in ('RUB', 'RUB-RIM');

update rim_private.financial_currencies
set name = 'Российский рубль',
    symbol = '₽',
    allow_trading = false,
    updated_at = now()
where currency_code in ('RUB', 'RUB-RIM');

comment on function rim_private.reject_rub_exchange_instrument() is
  'Prevents RUB settlement currency from entering exchange markets, orders or trades.';

commit;
