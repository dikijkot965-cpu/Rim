-- RIM unindexed foreign-key audit
-- READ ONLY: inventory foreign keys whose referencing columns are not covered
-- by the leading columns of a valid, ready, non-partial B-tree index.
-- Run with a database inspection role. This query does not create or drop indexes.
--
-- Estimates and scan counters come from pg_stat_user_tables. They are workload
-- signals, not a substitute for EXPLAIN (ANALYZE, BUFFERS) on representative queries.

with foreign_keys as (
  select
    c.oid,
    c.conrelid,
    c.confrelid,
    c.conname,
    c.conkey,
    array_agg(source_column.attname order by source_key.ord) as referencing_columns,
    array_agg(target_column.attname order by target_key.ord) as referenced_columns
  from pg_catalog.pg_constraint c
  cross join lateral unnest(c.conkey) with ordinality as source_key(attnum, ord)
  join pg_catalog.pg_attribute source_column
    on source_column.attrelid = c.conrelid
   and source_column.attnum = source_key.attnum
  join lateral unnest(c.confkey) with ordinality as target_key(attnum, ord)
    on target_key.ord = source_key.ord
  join pg_catalog.pg_attribute target_column
    on target_column.attrelid = c.confrelid
   and target_column.attnum = target_key.attnum
  where c.contype = 'f'
  group by c.oid, c.conrelid, c.confrelid, c.conname, c.conkey
),
missing_indexes as (
  select fk.*
  from foreign_keys fk
  where not exists (
    select 1
    from pg_catalog.pg_index i
    join pg_catalog.pg_class index_relation on index_relation.oid = i.indexrelid
    join pg_catalog.pg_am access_method on access_method.oid = index_relation.relam
    where i.indrelid = fk.conrelid
      and i.indisvalid
      and i.indisready
      and i.indpred is null
      and i.indexprs is null
      and access_method.amname = 'btree'
      and i.indnkeyatts >= cardinality(fk.conkey)
      and (
        select array_agg(i.indkey[position]::smallint order by position)
        from generate_series(0, cardinality(fk.conkey) - 1) as position
      ) = fk.conkey
  )
)
select
  source_namespace.nspname as schema_name,
  source_relation.relname as table_name,
  missing.conname as foreign_key_name,
  missing.referencing_columns,
  target_namespace.nspname as referenced_schema,
  target_relation.relname as referenced_table,
  missing.referenced_columns,
  coalesce(stats.n_live_tup, 0) as estimated_rows,
  coalesce(stats.seq_scan, 0) as sequential_scans,
  coalesce(stats.idx_scan, 0) as index_scans,
  stats.last_analyze,
  stats.last_autoanalyze
from missing_indexes missing
join pg_catalog.pg_class source_relation on source_relation.oid = missing.conrelid
join pg_catalog.pg_namespace source_namespace on source_namespace.oid = source_relation.relnamespace
join pg_catalog.pg_class target_relation on target_relation.oid = missing.confrelid
join pg_catalog.pg_namespace target_namespace on target_namespace.oid = target_relation.relnamespace
left join pg_catalog.pg_stat_user_tables stats on stats.relid = source_relation.oid
where source_namespace.nspname in ('public', 'private')
order by estimated_rows desc, sequential_scans desc, schema_name, table_name, foreign_key_name;
