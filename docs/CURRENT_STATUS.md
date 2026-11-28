# RIM current status — Iteration 186

Date: 2026-11-29. The current codebase retains the modular architecture introduced from iteration.97 onward; archived legacy scripts are not loaded as standalone script tags. Package version on the candidate branch: `4.1.8-iteration.186`. Pull request: #21. Base branch: `main` at `99ec7e66590835419fbe082d6273ac2f796f7cf8`. The pull request is intentionally separate from production `main`.

## Iteration 186 — completed in source

- **Chat composer isolation:** navigation commit now passes previous and next conversations to its hook. The composer is cleared only after a different conversation has successfully committed.
- **Create/feed event wiring:** menu creation, feed composer open/close and feed publishing use document-level capture-phase delegation. This avoids binding critical actions only to DOM nodes that may later be replaced. Missing feed composer markup reports a visible diagnostic instead of silently returning.
- **Mobile viewport:** `ViewportController` tracks `visualViewport.height` and `offsetTop`, handles focus/blur and orientation changes, and removes listeners/CSS variables on disposal.
- **Music:** selected files are persisted to IndexedDB before cloud synchronization. The app requests `navigator.storage.persist()` when available and exposes a live status for local save and cloud upload outcomes.
- **Version provenance:** package, lockfile, app logger, module map, browser asset cache keys and login-screen version marker are aligned to Iteration 186.

## Verification performed in GitHub Actions

The PR verification workflow completed successfully:
- `npm run check`: PASS.
- `npm run check:syntax`: PASS.
- `npm run audit:html`: PASS.
- `npm test`: 777/777 PASS.
- `npm run test:e2e:relay`: 2/2 PASS.
- `npm run build:cloudflare`: PASS.
- Signal SDK 14.7.0 entrypoint and both browser-store files: PASS.
- Public output boundary checks: PASS.
- Complete source ZIP artifact generated and ZIP integrity tested.

The relay suite uses an in-memory adapter backend. It does **not** prove live Supabase two-account delivery. GitHub CI also does not replace a real Android acceptance test.

## Data, migrations and security

- Iteration 186 introduces **no SQL migrations** and no Edge Function changes.
- No E2E protocol, key material, SDK version, relay contract or protected-scope policy was changed.
- Music files are stored locally before any cloud upload attempt. A failed cloud upload does not undo the local IndexedDB write.
- Persistent browser storage is best-effort. The browser may still delete data after the user clears site data, removes the app, changes origin, or the storage request is denied.
- Existing RIM storage and Supabase RLS policies remain authoritative; this iteration does not weaken access rules.

## Known issues still requiring work

1. **Create post/group/channel on-device acceptance:** event delegation is now hardened and regression-tested, but the reported no-op must still be reproduced on Android with console/runtime diagnostics and traced through the actual RPC result. Do not claim final closure until the user can create all three successfully.
2. **Profile birth date visibility:** inspect profile read projections and privacy settings before changing RLS or exposing data.
3. **Search:** verify public-group discovery against real RLS; add signed avatar URLs and per-account query history with navigation.
4. **LiteWriter:** improve section/chapter navigation without redesigning or replacing the existing editor.
5. **Offline:** cache previously opened non-E2E history for read-only access. Keep E2E ciphertext/device-local state separate; do not queue protected plaintext.
6. **Music:** add playlists, repeat/next queue behavior, then evaluate background playback separately.
7. **Voice messages:** finish recording, upload, playback-speed controls, transcription and delivery-state handling.
8. **QAuth + R2:** design RIM OAuth 2.1/OIDC with PKCE, scoped tokens, refresh rotation and revocation; keep R2 credentials in Cloudflare Worker secrets, never in client code or chat.
9. **Architecture:** continue decomposing large application controllers, remove stale global entrypoints only after call-site and regression analysis, and keep the module map/version/test counts synchronized.

## Platform constraints

- Local music can play offline while its audio file remains in browser storage.
- A web app may continue audio while backgrounded depending on browser/OS support, but a service worker cannot guarantee continuous playback after the browser process is force-closed. Reliable playback after closing the app may require a native Android foreground media service.
- Offline chat access is feasible for already-cached history; sending requires a safe queue policy and explicit treatment of E2E scopes.
- QAuth is an authorization server for RIM-connected services; it is not a storage provider. R2 is a separate object-storage backend.

## Next acceptance sequence

1. Deploy candidate to a test URL/device, not directly over the only working production build.
2. Test switching between two chats with unsent text.
3. Open keyboard, send first message, and verify composer remains above keyboard.
4. Open the create menu and create one public group, one private group, one public channel and one private channel.
5. Open feed composer, publish a text-only post, then a post with media.
6. Add one local audio file, reload the app, verify it remains listed and plays offline.
7. Return exact error text and browser console diagnostics for any failing action.
