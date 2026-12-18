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
- Repository test/build checks must run in CI after the main-branch commits. No local test result is claimed.
