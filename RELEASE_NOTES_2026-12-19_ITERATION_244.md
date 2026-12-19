# RIM 4.1.8 — Iteration 244

## Chat navigation and startup reliability

- Entering a direct conversation now switches to full-screen chat mode synchronously, before message history and presence requests finish. The global «Римъ» header no longer lingers while messages load.
- Returning to the chat list now invalidates pending navigation, releases the message timeline, clears the active conversation and reply target, unsubscribes stale typing/read-receipt channels, removes all mobile/full-screen shell classes, and delegates layout restoration to the canonical Chats section controller.
- Startup readiness now reports rejected application/chunk imports as well as script resource errors, retaining the underlying failure instead of leaving users with generic module-not-ready messages.
- Updated browser asset cache keys and release version so clients request the rebuilt application bundle rather than retaining the previous release.

## Scope and compatibility

- No financial ledger, banking, market, RIN, MCP, Supabase migration, RLS or E2E protocol changes.
- Existing message encryption and authentication paths remain unchanged.
- Added regression coverage for immediate chat focus, complete shell close, back navigation, active-state cleanup and startup module-import failures.
