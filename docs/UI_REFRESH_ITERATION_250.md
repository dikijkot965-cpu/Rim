# RIM UI refresh — Iteration 250

## Scope
- Reworked the own-profile editor into a large identity header and separated personal-data, birthday-visibility and name-appearance sections. Existing form IDs, save validation, private birthday storage and avatar processing remain unchanged.
- Added a public profile reader that selects only public profile columns; it does not query `profile_private_details`.
- Group member rows now open the selected user's public profile through a delegated action.
- Increased settings typography, section spacing and touch targets so the screen reads as a messenger settings hub rather than a compact finance panel.
- Added a selectable New Year theme with a winter-blue palette, snow animation, festive accents and reduced-motion support.

## Architecture and data boundaries
- No database schema or RLS changes.
- Birthday values remain in `profile_private_details` and are never selected by the public profile method.
- The seasonal theme is persisted locally and represented as the existing `imperial` value in `user_settings` to avoid introducing an unsupported database enum/check value. On hydration, the local seasonal preference is retained when it corresponds to the stored alias.
- The snow overlay is CSS-only, pointer-transparent and disabled for users who request reduced motion.

## Validation
- Added unit/contract coverage for profile markup, member-profile navigation and New Year theme persistence.
- GitHub Actions on main: Cloudflare/browser build step passed; required Playwright browser smoke passed (3 tests). The architecture/check step then failed before unit tests with an existing repository-ledger inconsistency: migration `20261218083000_rim_zladen_russian_command_runtime.sql` is not reconciled with the production migration ledger and repository migration counts are stale. This migration belongs to the concurrent Zlydia work, not this UI change. Full unit/regression tests were skipped after that failure.
- The checked-in `assets/js/rim-app.bundle.js` was verified to be stale and does not yet contain the new profile-controller implementation. The workflow's publish step was skipped, so source changes are on `main` but the generated runtime bundle has not been published and the UI is not yet confirmed live. The new stylesheet is loaded directly by `index.html`.

## Iteration 251 follow-up

- Chat header actions are grouped into a left action rail; the overflow menu is isolated at the far right. The redundant pinned shortcut was removed from the header; pinned messages remain accessible from chat information/menu.
- Direct chats no longer paint the generic "Личная переписка" label while peer data is being resolved. Cached peer identity/presence paints synchronously; asynchronous presence refresh updates it only when the navigation token is still current.
- New Year styling now includes a visible topbar garland, colored bulbs, tree identity, stronger layered snowfall, festive chat header/composer accents, and reduced-motion handling.
- Lite Writer has a more readable title/header, larger formatting controls, horizontally scrollable mobile toolbar, improved mobile title/folder layout and explicit expanded state for the Documents/Formatting controls.
- The Zlydia group analytics migration was subsequently recreated by concurrent work as `20261218085334_rim_zladen_group_analytics_rpc.sql` in `supabase/migrations/`. The repository ledger currently still records 201 entries through `20261218084848`; its production application state must be verified before reconciling the ledger. No claim of production deployment is made here.
- GitHub Actions for the earlier UI commit confirmed the Cloudflare asset build succeeded; platform hardening failed before full tests because of the untracked Zlydia analytics migration. The follow-up migration-ledger reconciliation is now committed and awaiting a fresh CI run.
