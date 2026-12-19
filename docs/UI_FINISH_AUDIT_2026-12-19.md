# RIM UI finish audit — 2026-12-19

## Scope and evidence

Repository: `dikijkot965-cpu/Rim`

The audit covered the current `main` source, all branch pages exposed by the GitHub connector, searchable pull requests, selected branch-to-main comparisons, the settings and channel controllers, primary navigation, chat header markup, the core stylesheets and the repository's verification workflow.

- Branch listing: 100 entries on the first page and 3 on the second page (103 total).
- Pull-request search: 96 PRs returned, including open and closed entries.
- Recent commit sample: 30 commits.
- Local Git branches were not available through the connected GitHub interface.
- Tags/releases were not independently enumerated because no tag-list operation was exposed by the connected GitHub interface.

## Branch and PR disposition

### PR #93 — mobile chat navigation and composer

Head: `9efdc4bb37683d3852bd76f5839ae57caaaf1a3a`

Compared with the then-current main, this branch was 54 commits ahead and 1,114 behind. It includes a useful batch of mobile and asynchronous-state fixes, but it is not safe to merge as a whole.

The current main contains later or stronger implementations in overlapping files:

- `conversation-list-controller.js`: main has secret-chat identity and accessibility markers absent from the branch snapshot.
- `read-receipt-controller.js`: main binds read-receipt state to the user identity as well as conversation and sequence, closing an account-switch race.
- `forward-message-service.js`: main validates source attachment metadata and requires cleanup confirmation rather than silently proceeding with partial attachment state.
- `lite-writer.js`: main contains the later v31 layout, while the branch contains the earlier v30 layout.
- `message-list-renderer.js` and styles: main already contains an accessible dialog structure and a later seasonal stylesheet with the mobile sheet layout.

Decision: keep main's newer implementations; do not merge the stale branch. The branch's remaining unique fixes should be evaluated individually against current tests before any cherry-pick.

### PR #96 — Telegram bridge and settings UX

Head: `56f530bb9f2685a0ac4727b08e09fb8f1c28e6f0`

Compared with main, the branch was 22 commits ahead and 689 behind.

The current main's `src/application/channel-settings-controller.js` has the same blob SHA as the PR branch's copy, so the channel-settings controller work is already present in main. The branch's settings-shell copy is older: it lacks the current New Year theme option and the administrator-only Zlydia profile entry. Its stylesheet is also an older snapshot.

Decision: do not merge PR #96 wholesale. The relevant channel settings implementation is already in main; keep the newer main settings shell.

### Other inspected branches

- `fix/login-brand-marker-rim`: one commit ahead, 3,079 behind; not suitable for whole-branch integration.
- `fix/search-result-navigation-iteration-183`: 18 ahead, 3,002 behind; stale baseline, inspect any remaining unique search changes individually.
- `fix/main-build-channel-settings-controller-20261216`: one ahead, 1,114 behind; not suitable for whole-branch integration.
- `release/production-readiness-20261217`: 12 ahead, 689 behind; documentation and workflow snapshot, not a design patch.
- `iteration-179-stability`: 31 ahead, 3,063 behind; overlaps many current core files and is not safe to merge wholesale.
- The design import branch contains a workflow-only change, not a current UI implementation.

## Implemented on main

### 1. Final UI layer

Added `assets/css/rim-ui-finish.css`, loaded after feature styles from `index.html`.

It adds:
- Consistent keyboard focus indicators.
- Safe-area-aware padding for the auth screen and modal backdrops.
- Modal viewport height and scroll containment.
- Better wrapping and min-width behavior for settings cards and actions.
- A bounded, sticky footer for channel settings.
- Reduced-motion handling.
- Responsive presentation of the disabled call placeholder.

This is an additive layer; it does not replace the existing theme system or rewrite feature styles.

### 2. Direct-chat header

Added `#rimChatCallPlaceholder` before `#rimChatMoreBtn`. The control is disabled and has an explicit accessible label. It is a visual placeholder only; no call functionality is claimed or wired.

The existing rightmost overflow action remains rightmost. No pin action was reintroduced.

### 3. Settings modal binding race

`SettingsShellController.open()` now captures the modal element created for that open operation and passes that exact element to the binder. A monotonically increasing sequence prevents an older queued microtask from binding after a newer settings modal has opened.

Theme and language controls are now resolved within the captured modal instead of using document-global ID lookup. This avoids binding to duplicate IDs in another modal.

### 4. Primary navigation semantics

The static tab bar is now a `nav` landmark with a Russian accessible label. The initial Chats button declares `aria-current="page"`.

`NavigationSectionController.show()`:
- accepts only Chats, Feed, Channels and Music;
- falls back to Chats for an unknown section;
- synchronizes `aria-current="page"` with the selected tab;
- removes current-page state from Tools and More when switching to a primary section.

## Regression tests added

- `tests/ui-finish-styles.test.js`: stylesheet ordering, mobile/modal/accessibility contracts and call-placeholder placement.
- `tests/settings-shell.test.js`: latest-modal-only event binding.
- `tests/navigation-section-controller.test.js`: active-tab semantics and invalid-section fallback.

## Verification

The UI stylesheet commit `5fbc9edce3d94055c1fc22db3f408eea1aaca9f2` passed both GitHub Actions workflows:
- RIM build and verification: success.
- RIM platform hardening verification: success.

Later commits add settings binding, call placeholder and navigation behavior. Their GitHub Actions runs must be checked separately before claiming the latest HEAD is green. No local npm command or browser session was run in this audit.

## Additional fixes published to main during the 2026-12-19 continuation

### Full direct-chat header tap target

`src/application/conversation-shell-controller.js` now opens the peer profile when the user taps any non-control area of the direct-chat header, not only the avatar or title. Buttons and other controls remain isolated. Existing long-press search remains active on free header space, and scroll movement still cancels it.

Regression coverage was extended in `tests/chat-header-layout.test.js` for free-space profile taps and action-button isolation.

### Public profile full-page presentation

`assets/css/rim-ui-finish.css` now promotes the public profile from a constrained 500px modal card to a full-viewport surface. The profile content remains vertically scrollable, uses safe-area insets, and is capped to a readable content width on larger displays. This is a presentation change only; profile data access and action semantics are unchanged.

Regression coverage was extended in `tests/ui-finish-styles.test.js` to enforce the full-viewport layout contract.

Commits published directly to `main`:
- `c57c2e761d9cb3261af705db4f62aaf22f02db77` — full-header profile tap behavior.
- `79657f1aa63405a45a7e7f8365f2372648241c5f` — header interaction regression coverage.
- `b7e094d3fc53e322782afaec5eec7c71ffc02bbe` — full-page public profile styling.
- `8730f4c10a9d88ad048676a8c02924383dc4c4ce` — full-page profile layout regression test.
- `c49348edd49f7269f6aacfccee5b8a3e8427b33c` — selector assertion formatting correction.

The `main` HEAD is `c49348edd49f7269f6aacfccee5b8a3e8427b33c` at the time of this update. GitHub Actions was triggered for this HEAD; its result must be checked before declaring the changes verified.

## Remaining work

This audit is not a claim that every visual detail in RIM is finished. The following still needs real-browser review and, where needed, targeted fixes:

1. Screenshot review at narrow Android widths and short viewport heights.
2. Runtime check of all five navigation destinations, including injected Tools and More entries.
3. Full direct-chat header verification across direct, group and channel conversations.
4. Message composer and keyboard behavior under Android resize and pan modes.
5. Channel profile, post, media gallery and settings screens in both light/dark and seasonal themes.
6. Lite Writer and Favorites workspace open/close transitions on mobile.
7. Keyboard-only and screen-reader review of modal dialogs and dynamic lists.

No full branch was force-merged. No database migration or production deployment was performed.
