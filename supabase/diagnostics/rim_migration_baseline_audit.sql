-- RIM migration-history baseline audit.
-- READ ONLY. Run against the live Supabase project or a database retaining
-- supabase_migrations.schema_migrations.statements. This file does not create,
-- alter, drop, grant, or revoke any object.
--
-- A table is a pre-migration baseline candidate when it exists in public now,
-- but no recorded migration statement contains CREATE TABLE for it. This is
-- an inventory signal, not proof of when/how the object was first created:
-- conditional DDL, renames, schema moves, and external bootstrap scripts must
-- be reviewed before using the result to construct a baseline migration.

with tracked_created_tables as (
  select distinct
    coalesce(nullif(lower(match[1]), ''), 'public') as schema_name,
    lower(trim(both '"' from match[2])) as table_name
  from supabase_migrations.schema_migrations migration
  cross join lateral unnest(migration.statements) statement
  cross join lateral regexp_matches(
    statement,
    '(?i)create\s+table\s+(?:if\s+not\s+exists\s+)?(?:(public|rim_private|private|storage)\.)?("?[a-z_][a-z0-9_]*"?)',
    'g'
  ) as match
),
live_public_tables as (
  select table_schema, table_name
  from information_schema.tables
  where table_schema='public' and table_type='BASE TABLE'
)
select
  case when created.table_name is null
    then 'PRE_MIGRATION_BASELINE_CANDIDATE'
    else 'CREATED_BY_TRACKED_MIGRATION'
  end as origin,
  count(*)::bigint as table_count
from live_public_tables live
left join tracked_created_tables created
  on created.schema_name=live.table_schema
 and created.table_name=lower(live.table_name)
group by 1
order by 1;

-- Exact baseline candidate table names. Review these with their constraints,
-- indexes, triggers, policies, grants, dependent functions, and storage objects.
with tracked_created_tables as (
  select distinct
    coalesce(nullif(lower(match[1]), ''), 'public') as schema_name,
    lower(trim(both '"' from match[2])) as table_name
  from supabase_migrations.schema_migrations migration
  cross join lateral unnest(migration.statements) statement
  cross join lateral regexp_matches(
    statement,
    '(?i)create\s+table\s+(?:if\s+not\s+exists\s+)?(?:(public|rim_private|private|storage)\.)?("?[a-z_][a-z0-9_]*"?)',
    'g'
  ) as match
)
select live.table_schema, live.table_name
from information_schema.tables live
left join tracked_created_tables created
  on created.schema_name=live.table_schema
 and created.table_name=lower(live.table_name)
where live.table_schema='public'
  and live.table_type='BASE TABLE'
  and created.table_name is null
order by live.table_name;

-- Dependencies touched by the earliest tracked migration records. These
-- objects must exist before those ALTER TABLE / CREATE INDEX statements replay.
select distinct
  migration.version,
  migration.name,
  coalesce(nullif(lower(match[1]), ''), 'public') as schema_name,
  lower(trim(both '"' from match[2])) as referenced_table
from supabase_migrations.schema_migrations migration
cross join lateral unnest(migration.statements) statement
cross join lateral regexp_matches(
  statement,
  '(?i)(?:alter\s+table\s+(?:only\s+)?|create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?[^ ]+\s+on\s+)(?:(public|rim_private|private|storage)\.)?("?[a-z_][a-z0-9_]*"?)',
  'g'
) as match
order by migration.version, referenced_table;
