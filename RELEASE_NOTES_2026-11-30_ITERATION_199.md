# RIM 4.1.8 — Iteration 199

Date: 2026-11-30

## Legacy reduction
- Removed the obsolete floating creation-sheet implementation and its generated DOM route.
- The main floating action and the designed More tile now converge on the single community creation surface.
- Updated the Feed source annotation: the read model is Supabase-backed with a local cache, not a pre-SQL local-only implementation.
- Added a legacy dependency audit documenting which compatibility pieces remain active and why they cannot yet be deleted safely.

## Release lineage
- Iteration 198 restored 54 applied SQL source files from the live migration statement history.
- Iteration 198 fixed first-paint waiting, Feed optimistic visibility and composer cancellation, community creation ordering, More-grid integration and pinned Favorites.
- Iteration 199 is a narrow follow-up cleanup; no production SQL is executed.

## Verification boundary
- GitHub Actions build, architecture checks, unit/regression suite, Signal relay integration and Pages deployment are the release gates.
- Authenticated manual acceptance for group creation, channel creation and the existing post's appearance remains a separate browser test.
