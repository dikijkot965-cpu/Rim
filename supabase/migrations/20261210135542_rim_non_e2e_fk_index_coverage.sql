DO $$
DECLARE
  target record;
  index_name text;
BEGIN
  FOR target IN
    SELECT
      n.nspname AS schema_name,
      rel.relname AS table_name,
      con.conkey AS fk_columns,
      pg_catalog.string_agg(pg_catalog.quote_ident(att.attname), ', ' ORDER BY key_column.ordinality) AS columns_sql,
      pg_catalog.string_agg(att.attname, ',' ORDER BY key_column.ordinality) AS column_signature
    FROM pg_catalog.pg_constraint AS con
    JOIN pg_catalog.pg_class AS rel ON rel.oid = con.conrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = rel.relnamespace
    CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS key_column(attnum, ordinality)
    JOIN pg_catalog.pg_attribute AS att
      ON att.attrelid = con.conrelid
     AND att.attnum = key_column.attnum
     AND NOT att.attisdropped
    WHERE con.contype = 'f'
      AND n.nspname = 'public'
      AND rel.relname !~* '(e2e|bank|finance|rin|exchange|currency|mcp|ledger|wallet)'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_index AS idx
        WHERE idx.indrelid = con.conrelid
          AND idx.indisvalid
          AND idx.indisready
          AND (
            SELECT pg_catalog.array_agg(index_column.attnum ORDER BY index_column.ordinality)
            FROM unnest(idx.indkey::smallint[]) WITH ORDINALITY AS index_column(attnum, ordinality)
            WHERE index_column.ordinality <= pg_catalog.cardinality(con.conkey)
          ) = con.conkey
      )
    GROUP BY n.nspname, rel.relname, con.oid, con.conkey
  LOOP
    index_name := pg_catalog.left('rim_fk_' || target.table_name, 48)
      || '_' || pg_catalog.substr(pg_catalog.md5(target.table_name || ':' || target.column_signature), 1, 8);
    EXECUTE pg_catalog.format(
      'CREATE INDEX IF NOT EXISTS %I ON %I.%I (%s)',
      index_name,
      target.schema_name,
      target.table_name,
      target.columns_sql
    );
  END LOOP;
END
$$;
