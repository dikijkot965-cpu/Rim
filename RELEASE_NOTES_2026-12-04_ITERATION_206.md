# RIM 4.1.8 — Iteration 206

Date: 2026-12-04

## Security and UI changes

- Removed inline JavaScript handlers from the chat-info modal, profile editor, member-card dialog, imperial feature dialogs, notification settings, block list, report form, admin panel, forward target chooser, and pinned-message dialog. Actions are represented by escaped DOM data attributes and delegated event handlers.
- Conversation and peer identifiers are placed in escaped HTML data attributes, not interpolated into JavaScript source.
- Message action-sheet identifiers are escaped before being written into `data-message-id` attributes.
- Message rows and media placeholders are found by comparing `dataset` values against opaque IDs; no ID is interpolated into a CSS selector.
- Escaped the first-character avatar glyph derived from profile display names before inserting it into the member list markup.
- Escaped the registration number rendered in the imperial member card.
- Replaced message-ID interpolation in message-decoration CSS selectors with fixed selectors plus direct dataset comparison.
- Added regression tests for attribute-breaking peer identifiers, profile/member-card/imperial/notification/block-list/report/admin/forward/pinned action dispatch, hostile profile names and registration numbers, message IDs containing attribute-breaking HTML, and opaque-ID DOM lookup.

## Verification boundaries

- No production SQL migration or Supabase schema mutation.
- No Signal SDK, Signal wire format, key derivation, or E2E protocol change.
- These changes harden several high-traffic profile, chat, and message UI paths; they are not a complete application-wide XSS audit.
- Iteration 205 remains preserved as the previous release.

## Verification

- GitHub Actions verification passed: 922/922 unit and regression tests, 2/2 Signal relay integration tests, syntax/architecture checks, Cloudflare public build, browser smoke, ZIP packaging and GitHub release publication. This is not Android-device acceptance or production load certification.
