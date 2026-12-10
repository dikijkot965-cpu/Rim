-- RIM finance foreign-key/index inventory. READ ONLY.
-- Lists finance-domain foreign keys that have no valid index with the FK
-- columns as the leading key columns. This query does not create indexes.

select
  c.conrelid::regclass::text as table_name,
  c.conname as foreign_key_name,
  pg_get_constraintdef(c.oid) as foreign_key_definition
from pg_constraint c
join pg_namespace n on n.oid = c.connamespace
where c.contype = 'f'
  and n.nspname = 'rim_private'
  and not exists (
    select 1
    from pg_index i
    where i.indrelid = c.conrelid
      and i.indisvalid
      and i.indisready
      and i.indnkeyatts >= cardinality(c.conkey)
      and (
        select array_agg(i.indkey[g.k]::smallint order by g.k)
        from generate_series(0, cardinality(c.conkey) - 1) as g(k)
      ) = c.conkey
  )
order by c.conrelid::regclass::text, c.conname;
