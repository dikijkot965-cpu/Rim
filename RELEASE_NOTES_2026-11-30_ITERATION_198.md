# RIM 4.1.8 — Iteration 198

Date: 2026-11-30

## UI reliability
- First paint now has a bounded wait for slow profile/conversation reads; the authenticated shell becomes usable while those reads finish in the background.
- Main community creation waits on the app-module readiness promise instead of depending on a possibly already-fired ready event.
- Community creation is registered before optional bot-platform UI so an optional bot failure cannot prevent the group/channel form from binding.
- The alternative community-creation entry is integrated into the existing "Ещё" grid; duplicate creation tiles were removed from Tools.
- Favorites is now a permanent pinned row and is restored after every conversation-list repaint, including the empty-list state.

## Feed reliability
- Successful posts are written to the local read cache immediately after the Supabase insert succeeds, then the authoritative remote refresh runs.
- The composer can be cancelled by its button, backdrop, or Escape; text/topics are retained as a draft while temporary attachments are discarded.
- A small local Feed renderer is installed only if the main renderer is unavailable, so a successful post is not silently hidden behind a missing optional global.

## SQL recovery
- Restored 54 previously missing applied migration source files from the executable statements retained in supabase_migrations.schema_migrations.
- Reconciled the production migration ledger with all 127 applied versions.
- Supabase did not retain rollback arrays for these 54 entries; no rollback scripts were invented.
- Production db push remains blocked pending a complete schema diff and local replay/equivalence validation.

## Verification boundary
- GitHub Actions is the required build/test gate for the updated source and generated browser bundle.
- No authenticated browser acceptance test or two-account production E2E is claimed until the create-group, create-channel and Feed display paths are exercised in an authenticated session.
