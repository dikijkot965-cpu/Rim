#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:=127.0.0.1}"
: "${PGUSER:=postgres}"
: "${PGDATABASE:=rim_bank_contracts_test}"
: "${PGPASSWORD:=postgres}"
export PGPASSWORD

PSQL=(psql --no-psqlrc --host "$PGHOST" --username "$PGUSER" --dbname "$PGDATABASE" --set ON_ERROR_STOP=1)

# The disposable test DB already has the production financial core and staged bank-contract SQL.
# A test-only delay trigger holds the product/account locks long enough for a second session to race.
"${PSQL[@]}" <<'SQL'
insert into auth.users(id)
values ('00000000-0000-4000-8000-000000000004')
on conflict(id) do nothing;

create table if not exists public.rim_test_bank_contract_concurrency_fixture (
  bank_id uuid not null,
  product_id uuid not null,
  user_id uuid not null
);
truncate table public.rim_test_bank_contract_concurrency_fixture;
grant usage on schema public to authenticated;
grant insert on public.rim_test_bank_contract_concurrency_fixture to authenticated;

set role authenticated;
do $setup$
declare
  v_bank uuid;
  v_product uuid;
  v_admin constant uuid := '00000000-0000-4000-8000-000000000001';
  v_user constant uuid := '00000000-0000-4000-8000-000000000004';
begin
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  v_bank := public.rim_bank_create('RIM Concurrent Deposit Test','RIMCONC','Disposable concurrent posting fixture');
  if not public.rim_bank_set_status(v_bank,'active') then raise exception 'concurrency bank activation failed'; end if;
  v_product := public.rim_bank_create_deposit_product(
    v_bank,'Concurrent QTE deposit','QTE',1000::bigint,100000::bigint,0,30,365::smallint,'simple',true,0
  );
  if not public.rim_bank_set_product_status(v_product,'deposit','active') then
    raise exception 'concurrency deposit product activation failed';
  end if;
  perform set_config('request.jwt.claim.sub',v_user::text,false);
  perform public.rim_finance_open_my_wallet('QTE');
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  perform public.rim_finance_issue_to_user(v_user,'QTE',1000,'concurrency-issue-0001');
  insert into public.rim_test_bank_contract_concurrency_fixture(bank_id,product_id,user_id)
  values(v_bank,v_product,v_user);
end
$setup$;
reset role;

create or replace function public.rim_test_delay_bank_deposit()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.actor_user_id = '00000000-0000-4000-8000-000000000004'::uuid
     and new.description = 'Bank deposit opened' then
    perform pg_sleep(1.2);
  end if;
  return new;
end;
$$;
drop trigger if exists rim_test_delay_bank_deposit on rim_private.financial_transactions;
create trigger rim_test_delay_bank_deposit
before insert on rim_private.financial_transactions
for each row execute function public.rim_test_delay_bank_deposit();
SQL

fixture=$("${PSQL[@]}" --tuples-only --no-align --command \
  "select bank_id::text || '|' || product_id::text || '|' || user_id::text from public.rim_test_bank_contract_concurrency_fixture")
IFS='|' read -r bank_id product_id user_id <<< "$fixture"
if [[ -z "$bank_id" || -z "$product_id" || -z "$user_id" ]]; then
  echo "Concurrency fixture was not created." >&2
  exit 1
fi

run_deposit() {
  local key="$1"
  local amount="${2:-1000}"
  "${PSQL[@]}" --command "begin; set local role authenticated; select set_config('request.jwt.claim.sub','${user_id}',true); select public.rim_bank_open_deposit('${product_id}',${amount},'${key}'); commit;"
}

# Same payload + same key in two sessions must create one contract and replay once.
run_deposit "concurrent-same-key-0001" >/tmp/rim-bank-concurrency-same-a.log 2>&1 &
same_a=$!
sleep 0.1
run_deposit "concurrent-same-key-0001" >/tmp/rim-bank-concurrency-same-b.log 2>&1 &
same_b=$!
if wait "$same_a"; then same_a_status=0; else same_a_status=$?; fi
if wait "$same_b"; then same_b_status=0; else same_b_status=$?; fi
if [[ "$same_a_status" -ne 0 || "$same_b_status" -ne 0 ]]; then
  cat /tmp/rim-bank-concurrency-same-a.log /tmp/rim-bank-concurrency-same-b.log
  echo "Concurrent idempotent retries did not both succeed." >&2
  exit 1
fi
if ! grep -q '"replayed": true' /tmp/rim-bank-concurrency-same-a.log /tmp/rim-bank-concurrency-same-b.log; then
  cat /tmp/rim-bank-concurrency-same-a.log /tmp/rim-bank-concurrency-same-b.log
  echo "Concurrent idempotent retry did not return a replay result." >&2
  exit 1
fi

# A committed key cannot be reused with a changed payload, even when the
# wallet has no remaining balance. Idempotency validation must precede balance
# checks and must never reinterpret the original request.
if run_deposit "concurrent-same-key-0001" 999 >/tmp/rim-bank-concurrency-payload-mismatch.log 2>&1; then
  cat /tmp/rim-bank-concurrency-payload-mismatch.log
  echo "A changed payload was accepted for an existing idempotency key." >&2
  exit 1
fi
if ! grep -q 'idempotency_key_payload_mismatch' /tmp/rim-bank-concurrency-payload-mismatch.log; then
  cat /tmp/rim-bank-concurrency-payload-mismatch.log
  echo "Changed idempotency payload failed for an unexpected reason." >&2
  exit 1
fi

# Replenish the wallet. Two different keys race for the same 1,000-unit balance:
# exactly one must post; the other must fail with insufficient_available_balance.
"${PSQL[@]}" --command "begin; set local role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true); select public.rim_finance_issue_to_user('${user_id}','QTE',1000,'concurrency-issue-0002'); commit;" >/tmp/rim-bank-concurrency-reissue.log 2>&1

run_deposit "concurrent-distinct-key-a-0001" >/tmp/rim-bank-concurrency-distinct-a.log 2>&1 &
distinct_a=$!
sleep 0.1
run_deposit "concurrent-distinct-key-b-0001" >/tmp/rim-bank-concurrency-distinct-b.log 2>&1 &
distinct_b=$!
if wait "$distinct_a"; then distinct_a_status=0; else distinct_a_status=$?; fi
if wait "$distinct_b"; then distinct_b_status=0; else distinct_b_status=$?; fi
if [[ "$distinct_a_status" -eq "$distinct_b_status" ]]; then
  cat /tmp/rim-bank-concurrency-distinct-a.log /tmp/rim-bank-concurrency-distinct-b.log
  echo "Concurrent distinct-key deposits did not produce exactly one successful posting." >&2
  exit 1
fi
if [[ "$distinct_a_status" -ne 0 ]]; then
  grep -q 'insufficient_available_balance' /tmp/rim-bank-concurrency-distinct-a.log
else
  grep -q 'insufficient_available_balance' /tmp/rim-bank-concurrency-distinct-b.log
fi

"${PSQL[@]}" <<'SQL'
do $assert$
declare
  v_contracts bigint;
  v_transactions bigint;
  v_balance bigint;
  v_user uuid;
  v_bank uuid;
begin
  select user_id,bank_id into v_user,v_bank
    from public.rim_test_bank_contract_concurrency_fixture limit 1;

  select count(*) into v_contracts
    from rim_private.bank_deposit_contracts
    where bank_id=v_bank and user_id=v_user;
  if v_contracts<>2 then raise exception 'concurrent deposit contract count is %, expected 2',v_contracts; end if;

  select count(*) into v_transactions
    from rim_private.financial_transactions
    where actor_user_id=v_user
      and idempotency_key in (
        'concurrent-same-key-0001',
        'concurrent-distinct-key-a-0001',
        'concurrent-distinct-key-b-0001'
      );
  if v_transactions<>2 then raise exception 'concurrent deposit transaction count is %, expected 2',v_transactions; end if;

  select coalesce(sum(case when e.side='credit' then e.amount_minor_units else -e.amount_minor_units end),0)
    into v_balance
    from rim_private.financial_entries e
    join rim_private.financial_accounts a on a.id=e.account_id
    where a.owner_type='user' and a.owner_id=v_user and a.currency_code='QTE' and a.account_type='liability';
  if v_balance<>0 then raise exception 'concurrent deposits left wallet balance %, expected 0',v_balance; end if;
end
$assert$;
drop trigger rim_test_delay_bank_deposit on rim_private.financial_transactions;
drop function public.rim_test_delay_bank_deposit();
drop table public.rim_test_bank_contract_concurrency_fixture;
SQL

echo "Bank deposit concurrency integration passed: same-key replay and distinct-key double-spend protection."
