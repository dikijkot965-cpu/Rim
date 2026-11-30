# Legacy dependency audit — Iteration 199

Date: 2026-11-30

## Removed in this pass
- The old floating create-sheet implementation in index.html (openCreateSheet and generated rimCreateSheet DOM).
- The old route duplicated the unified community creation form and had no remaining call sites after the primary action was switched to rimOpenCommunityCreate.

## Still active — do not delete yet

### Runtime/auth compatibility
- assets/js/rim-runtime-bootstrap.js establishes the app runtime, auth/session callbacks and module-readiness barrier.
- src/compatibility/legacy-bridge.js is still constructed by src/app.js and supplies the Supabase client plus the current-user, active-conversation and message-state adapters.
- createLegacyBridge explicitly requires db, getUser, getActiveConversation, getMessages and setMessages. Several application surfaces still consume these adapters.

### Inline shell and Feed
- index.html still owns auth markup, shell markup, some delegated UI events, the Feed rendering/read path, local cache/draft behavior and compatibility entrypoints.
- The Feed read path now queries Supabase and merges a local cache; the local cache is an optimistic/read fallback, not the authoritative store.
- Removing the inline Feed code before moving its query, mapping, interactions, retry states and cache merge into dedicated modules would reintroduce the post-not-visible bug.

### Safe migration order
1. Move Feed read/query/mapping and rendering contracts into a dedicated application read service and composition surface.
2. Move auth and shell event delegation out of index.html into tested composition surfaces.
3. Replace remaining legacy global access in application services with explicit injected ports.
4. Only then remove createLegacyBridge and retire runtime-bootstrap compatibility hooks.

## Safety boundary
No active compatibility bridge or global was deleted in this pass. Removal candidates are documented separately from proven dead code. Production schema changes remain blocked until a full live-schema diff and local replay/equivalence validation are complete.
