# Non-E2E RLS policy consolidation — 2026-12-09

## Scope

Production migration `20261209100558_rim_rls_policy_consolidation_non_e2e` was applied to the RIM Supabase PostgreSQL 17 project. The change is limited to 13 non-E2E public tables and does not alter E2E tables, E2E functions, key material, relay behavior, or any message data.

## Why

Supabase Performance Advisor reported 14 groups of multiple permissive policies. PostgreSQL combines permissive policies for a given role and command with OR semantics. Several application tables had multiple SELECT policies that could be expressed as one equivalent predicate. Other tables had a broad `FOR ALL` administrator/owner policy overlapping a separate SELECT policy; those policies were split into explicit INSERT, UPDATE, and DELETE rules while retaining the existing SELECT visibility union.

## Tables and changes

- `channels`: merged public/member/owner/imperator/catalog visibility.
- `conversations`: merged membership, discoverable-group, and creator visibility.
- `conversation_read_state`: merged own-state and direct-conversation peer-read visibility.
- `music_tracks`: merged public/owner and shared-track visibility.
- `user_storage_usage`: merged administrator and owner visibility.
- `achievements`, `user_achievements`: retained public SELECT behavior and split administrator writes into INSERT/UPDATE/DELETE.
- `channel_wallpapers`: retained manager-visible and channel-visible SELECT behavior; split manager writes and retained the `updated_by = auth.uid()` check.
- `music_playlists`, `music_playlist_items`: retained owner/public/follower read rules and split owner writes.
- `profile_private_details`, `profile_section_privacy`: retained self/visibility reads and split owner writes.
- `user_moderation_actions`: retained administrator/target-user SELECT and split administrator writes.

## Verification

Post-migration read-only catalog checks confirmed:

- Zero duplicate permissive-policy groups across all 13 target tables.
- 30 replacement policies exist.
- 90 restrictive `rim_seed_only_session_gate` policies remain.
- All 203 public tables still have RLS enabled.
- Three E2E diagnostics policies remain unchanged.
- Supabase Performance Advisor multiple-permissive-policy findings decreased from 14 to 1; the remaining finding is the E2E diagnostics pair and was deliberately left untouched.

The current advisor still reports 120 unindexed foreign keys and 161 unused indexes. No blanket index creation or deletion was attempted: those findings require table-size, query-shape, and workload review. The advisor reports 95 authenticated-executable SECURITY DEFINER functions; these require semantic review rather than blanket EXECUTE revocation.

## Safety boundary

This migration does not change data, table grants, SECURITY DEFINER function grants, E2E policy predicates, migration ownership, or the Supabase default-ACL remediation. Broad `supabase db push` remains blocked pending full live-schema diff and migration replay.
