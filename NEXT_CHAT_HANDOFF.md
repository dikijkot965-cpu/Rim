# RIM Iteration 186 — engineering handoff

Date: 2026-11-29  
Package: `4.1.8-iteration.186`  
Branch: `fix/iteration-186-chat-input-viewport-music`  
Pull request: https://github.com/dikijkot965-cpu/Rim/pull/21  
Base: `main` / `99ec7e66590835419fbe082d6273ac2f796f7cf8`

## What changed

1. ConversationNavigationController captures the previous active conversation and passes it to `onCommit(next, previous)`. The composition surface clears `#messageInput` only when the committed conversation ID actually changes.
2. Create menu actions are delegated from document capture phase. Feed compose-open, compose-close and publish actions are also delegated. The publish function is resolved at click time, preserving its later asynchronous wrapper.
3. Missing feed composer markup now produces a console diagnostic and user-visible toast instead of a silent no-op.
4. ViewportController now tracks visual viewport height and top offset, retains stable event callback references, and removes all registered listeners and temporary CSS variables on dispose.
5. LocalMusicLibrary writes file Blobs to IndexedDB before attempting cloud synchronization. It requests persistent browser storage when supported and shows live save/sync status. Cloud upload returns uploaded/failed/skipped counts.
6. Login screen has a visible build marker; app branding now says “Императорский Мессенджер”. Browser cache keys and package/runtime/module-map versions are aligned to 186.

## Verification

GitHub Actions on PR #21:
- architecture check: PASS;
- syntax check: PASS;
- HTML audit: PASS;
- unit/regression suite: 777/777 PASS;
- Signal relay adapter suite: 2/2 PASS (in-memory adapter, not production relay proof);
- Cloudflare build: PASS;
- Signal SDK 14.7.0 import and browser store checks: PASS;
- public bundle privacy boundary check: PASS.

A complete source ZIP was produced by the GitHub Actions packaging workflow and passed `unzip -t`. The workflow artifact excludes `node_modules` and environment files, retains the project vendor SDK tarball, and includes generated browser/Cloudflare assets.

## What was deliberately not changed

- No Supabase migration or Edge Function was added.
- No Signal SDK version, key, relay, E2E protocol, protected-scope policy or ciphertext path was changed.
- No LiteWriter editor redesign.
- No promise of audio playback after force-closing the browser.
- No direct push to `main`; the changes remain in PR #21 pending review and device acceptance.

## Critical next task: prove create flows on a real browser

The user reports that feed post, group and channel buttons do nothing. The code now delegates click actions so handlers survive replaced DOM nodes, but this must be validated on the actual Android/browser session.

Trace each operation from:
`click → delegated handler → open form → submit handler → command service → Supabase RPC → returned ID → list refresh/open`.

Do not modify SQL until the trace identifies a backend contract or RLS failure. If the click never reaches the handler, inspect runtime errors, overlays, pointer-events, script execution and whether the deployed HTML/bundle version marker is 186. If the handler runs but route is missing, inspect module readiness and global entrypoint ownership. If the RPC runs, preserve its exact code/message/details/hint.

## Remaining user requirements (priority order)

1. Complete feed/group/channel creation flow and on-device acceptance.
2. Isolate composer drafts and confirm keyboard behavior on Android.
3. Profile birth date visibility: determine intended audience and check RLS/read projections.
4. Search public groups; add avatar rendering, query history and navigable user/channel/group results.
5. LiteWriter chapter/section navigation while preserving the current editor design.
6. Local offline read access to cached chats; never downgrade E2E to plaintext.
7. Music playlists, repeat/next queue, and then background playback.
8. Voice messages: recording, reliable upload/delivery, playback speed, transcription.
9. QAuth: RIM-owned OAuth 2.1/OIDC authorization server, PKCE, scoped access, rotating refresh tokens, revocation and audit. Cloudflare R2 is an independent storage adapter; credentials belong in Worker secrets, not frontend code or chat.
10. Continue architecture decomposition and remove global compatibility paths only after usage analysis and regression coverage.

## Important implementation notes

- Browser persistent storage is best-effort; it does not survive clearing site data or changing origin.
- Local IndexedDB files are not automatically copied to cloud unless a user is signed in and upload succeeds.
- A PWA may keep audio alive while backgrounded on supported Android/browser combinations, but service workers cannot guarantee playback after the browser process is terminated. Reliable closed-app playback may require a native foreground service.
- Offline history can be read if previously cached. Offline sending must be queued only when the policy permits it; E2E-required conversations need a separate encrypted outbox.
- The existing offline SDK bootstrap workflow is the fallback for local environments with EAI_AGAIN. Do not replace root `package-lock.json` with the bootstrap lockfile or retry npm downloads indefinitely.
