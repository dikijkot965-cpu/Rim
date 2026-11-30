# Supabase migration source recovery — 2026-11-30

## Result
- Production migration history: 127 applied versions.
- Previously missing local source files: 54.
- Recovered from supabase_migrations.schema_migrations.statements: 54/54.
- Missing applied local source files after recovery: 0.
- Rollback arrays retained by Supabase for the recovered set: 0.

## Recovery method
Each restored file is named with the exact production version and migration name from the production migration ledger. Its executable SQL is reconstructed from the corresponding statements array stored by Supabase. The migration version remains unchanged, so the repository now has the original applied version identifiers.

Supabase retained executable statements, not the original source-file comments or whitespace. The restored SQL is therefore execution-equivalent to the stored statements, but not byte-identical to the historical authoring files.

## Safety
- No SQL was executed against production during this recovery.
- No migration was marked unapplied or re-applied.
- No rollback SQL was invented.
- db push remains false. Before any future schema push, perform a complete schema diff and validate tables, columns, indexes, constraints, triggers, functions, grants, RLS policies and storage policies against the live project.

See PRODUCTION_MIGRATION_LEDGER_2026-11-30.json for the reconciled per-version source paths.
