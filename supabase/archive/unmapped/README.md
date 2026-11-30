# Unmapped production migration source snapshots

These SQL files are retained for audit and source recovery only. They are **not deployable migrations**.

Their corresponding production objects exist, but the original migration boundaries do not map one-to-one to the live Supabase migration ledger. Keeping these files under `supabase/migrations/` would make the CLI treat their synthetic version prefixes as pending and could replay schema changes.

Do not move them back into `supabase/migrations/` or run them against production until each statement is reconciled with the applied production migration history.