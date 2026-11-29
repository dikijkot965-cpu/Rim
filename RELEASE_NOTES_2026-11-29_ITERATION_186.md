# RIM 4.1.8 — Iteration 186

Date: 2026-11-29
Status: candidate branch / pull request #21, not merged to `main`.

## Reliability and architecture changes

### Chat composer isolation
- Navigation commit captures the previously active conversation before replacing active state.
- Commit hooks receive both the next and previous conversation.
- The composer is cleared only after a different conversation successfully commits. Failed or stale navigation does not clear the text.
- Added a regression test for the navigation hook context.

### Feed and create-action wiring
- Replaced static click handlers for the floating create menu with document-level capture-phase delegation.
- Added the same delegated approach for feed compose open, compose close and publish actions.
- The publisher remains late-bound so the asynchronous publisher wrapper is called at click time.
- Missing feed composer markup now emits a diagnostic and visible toast rather than silently returning.
- Added regression checks for group/channel route resolution, delegated handlers and late-bound publishing.
- This is a hardened event-wiring fix. Final acceptance still requires testing on the user's actual Android/browser session.

### Android keyboard / viewport
- Track `visualViewport.height` and `visualViewport.offsetTop`.
- Account for focus, blur, resize, scroll and orientation changes.
- Remove event listeners and temporary CSS properties on disposal.
- Add viewport controller regression tests.

### Local music durability and feedback
- Write selected audio Blobs to IndexedDB before attempting cloud synchronization.
- Request `navigator.storage.persist()` when the browser supports it.
- Show a live status for local save, cloud upload results and failure counts.
- Cloud synchronization failure does not roll back the already completed local IndexedDB write.
- Persistent browser storage is best-effort; it cannot protect against manual site-data deletion, app removal, origin changes or a browser denying the request.

### Release metadata and maintainability
- Align package.json, package-lock, runtime logger, module map, browser cache keys and login-screen version marker to Iteration 186.
- Correct the main messenger's auth subtitle to “Императорский Мессенджер”.
- Refresh README, current status and next-session handoff.
- Update the GitHub Actions packaging workflow to derive ZIP name, artifact name and release tag from package.json rather than hardcoding Iteration 184.

## Verification

GitHub Actions completed successfully on the candidate branch:
- Architecture check: PASS.
- JavaScript syntax check: PASS.
- HTML audit: PASS.
- Unit/regression suite: 777/777 PASS.
- Signal relay adapter tests: 2/2 PASS.
- Cloudflare build: PASS.
- Signal SDK 14.7.0 import and browser-store files: PASS.
- Public-output boundary check: PASS.
- Full source ZIP integrity: PASS.

The relay suite uses an in-memory adapter backend. It is not a live production two-account Supabase test. Real Android acceptance is still required.

## Database and E2E scope

- No Supabase migration was added or applied in Iteration 186.
- No Edge Function changed.
- No Signal SDK version, key material, relay contract, E2E scope policy or ciphertext path changed.
- Existing Iteration 184 production migrations remain historical context and are not repeated here.

## Explicitly not completed in this iteration

- Final Android reproduction/acceptance of feed post, group and channel creation.
- Birth-date visibility policy and RLS review.
- Public group search UX, avatar signing and search history.
- LiteWriter section/chapter navigation.
- Offline cached-chat reader.
- Music playlists, repeat/next queue and reliable background playback.
- Voice-message transcription/playback controls.
- QAuth authorization server and Cloudflare R2 adapter.
- Full decomposition of the large feed controller and broader legacy-global removal.

These remain separate workstreams; no incomplete feature is represented as finished.
