do $migration$
declare v_definition text; v_original text;
begin
  select pg_get_functiondef(p.oid) into v_definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='rim_zladen_handle_games_economy_triggers'
  limit 1;
  v_original:=v_definition;
  v_definition:=replace(v_definition,
    'Формат: /buy ключ [количество]. Список предметов: магазин.',
    'Формат: купить ключ [количество]. Список предметов: магазин.');
  if v_definition=v_original then
    if position('Формат: купить ключ [количество]. Список предметов: магазин.' in v_definition)=0 then
      raise exception 'Could not localize buy command usage copy';
    end if;
  end if;
  execute v_definition;
end;
$migration$;
