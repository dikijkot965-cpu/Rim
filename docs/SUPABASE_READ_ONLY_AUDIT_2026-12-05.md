# Supabase read-only audit — 2026-12-05

## Scope and safety boundary

- Project reference: `xxvcsaomkyknudoaixbs`, matching `project_ref` in `supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json`.
- Audit used read-only project metadata, migration listing, SQL SELECT queries, and Supabase issue checks.
- No DDL, data writes, migration application, Auth-setting changes, or production configuration changes were performed.

## Production migration and presence state

- Supabase reports 127 applied migrations; latest applied version is Iteration 195 (`20261130053932`).
- `public.rim_touch_own_presence()` does not exist in production.
- `authenticated` currently has column-level UPDATE privilege on `public.profiles.last_seen_at`; it does not have table-wide UPDATE privilege on `public.profiles`.
- A presence-related trigger exists on `public.profiles`.
- Iteration 207's presence SQL remains staged in `supabase/archive/unapplied/`; it is not part of the applied migration ledger.
- Application compatibility: use the server RPC when present; use the previous heartbeat only for explicit missing-function errors (PGRST202/42883). Do not fall back on permission, network, or other RPC errors. Remove this fallback after the migration is safely applied.

## Security findings

Supabase security checks report:

- Leaked Password Protection is disabled (one Auth warning). Enable it in the Supabase Auth configuration after reviewing the impact on the current signup flow.
- 67 public `SECURITY DEFINER` functions are executable by `authenticated`; Supabase flags them for manual review.
- Read-only catalog inspection found 124 public `SECURITY DEFINER` functions total:
  - 67 executable by `authenticated`;
  - 0 executable by `anon`;
  - 0 authenticated-executable functions lacking a textual `auth.uid()` reference;
  - 0 functions lacking a pinned `search_path`;
  - 57 not executable by either `anon` or `authenticated` (internal/service/trigger use).
- The textual `auth.uid()` check is a triage signal, not proof of correct authorization. Review function bodies and callers individually before changing grants or security mode.
- The RLS linter reports 53 public tables with RLS enabled and no policies in its issue set. A separate catalog query found 78 such tables across all RLS-enabled schemas. Two public tables with authenticated SELECT grants but no policies are `rim_feed_moderation_queue` and `rim_feed_ranking_config`; RLS therefore denies row access. Storage schema entries are managed separately by Supabase.

## Performance findings

Supabase performance checks report:

- 38 cases of multiple permissive policies for the same table/role/action.
- 97 foreign keys without a covering index.
- 143 indexes with no recorded use.

These are optimization candidates, not automatic deletion instructions. Check query plans, production workload, and retention windows before changing policies or indexes.

## Health

- Supabase health check returned no current issues.
- No conclusion about 10,000-user capacity can be drawn from these linter checks; a controlled load test is still required.

## Recommended next steps

1. Review and enable leaked-password protection in Auth settings.
2. Manually review all 67 authenticated-executable `SECURITY DEFINER` functions, prioritizing admin, recovery, identity, bot, and E2E relay RPCs.
3. Review duplicate permissive policies by table and operation; preserve intended access semantics while consolidating.
4. Prioritize missing FK indexes using actual query plans and write volume.
5. Treat unused-index findings conservatively; gather a representative workload window before removal.
6. Validate the staged presence migration on a disposable Supabase branch, run advisors, compare schema/grants/RLS, then request explicit authorization before production application.
