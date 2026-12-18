-- Add the plural Russian spelling used in the group console.
do $migration$
declare v_definition text; v_original text;
begin
  select pg_get_functiondef(p.oid) into v_definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='rim_zladen_command_token'
  limit 1;
  v_original := v_definition;
  v_definition := replace(
    v_definition,
    'when ''триггер'' then ''/trigger'' when ''антиспам''',
    'when ''триггер'' then ''/trigger'' when ''триггеры'' then ''/trigger'' when ''антиспам'''
  );
  if v_definition = v_original then
    if position('when ''триггеры'' then ''/trigger''' in v_definition)=0 then
      raise exception 'Could not add plural trigger alias to command normalizer';
    end if;
  end if;
  execute v_definition;
end;
$migration$;
