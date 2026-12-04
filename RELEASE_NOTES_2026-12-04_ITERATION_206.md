# RIM 4.1.8 — Iteration 206

Date: 2026-12-04

## Security and UI changes

- Removed inline JavaScript handlers from the chat-info modal. Actions are represented by `data-rim-info-action` attributes and dispatched through one delegated click handler.
- Conversation and peer identifiers are placed in escaped HTML data attributes, not interpolated into JavaScript source.
- Message action-sheet identifiers are escaped before being written into `data-message-id` attributes.
- Message rows and media placeholders are found by comparing `dataset` values against opaque IDs; no ID is interpolated into a CSS selector.
- Escaped the first-character avatar glyph derived from profile display names before inserting it into the member list markup.
- Added regression tests for attribute-breaking peer identifiers, delegated action dispatch, hostile profile display names, message IDs containing attribute-breaking HTML, and opaque-ID DOM lookup.

## Verification boundaries

- No production SQL migration or Supabase schema mutation.
- No Signal SDK, Signal wire format, key derivation, or E2E protocol change.
- These changes harden the chat-info modal and message timeline/action sheet; they are not a complete application-wide XSS audit.
- Iteration 205 remains preserved as the previous release.

## Verification

- GitHub Actions verification and build/package workflow results are tracked on the Iteration 206 commit. Treat only completed successful runs as passes.
