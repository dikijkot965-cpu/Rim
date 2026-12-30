# ADR: TypeScript ownership for the channel feed repository

- **Date:** 2026-12-30
- **Status:** Accepted
- **Context:** The channel feed repository orchestrates required channel membership and post reads, optional panels, signed media, and typed read-model boundaries. It remained a JavaScript-only orchestration module after its adjacent read models had moved to TypeScript.
- **Decision:** Make `src/infrastructure/supabase/channel-feed-repository.ts` the source of truth and register its generated JavaScript counterpart in the TypeScript runtime manifest. Keep the existing JavaScript module path as the browser/runtime compatibility surface.
- **Safety:** Preserve query order, authorization-sensitive required reads, RPC names, signed URL bucket/TTL, pagination, and Result behavior. The typed client interface is an adapter contract; it does not change database schema or RLS.
- **Validation:** Run `npm run typecheck`, `npm run sync:typescript`, `npm run check`, `npm test`, and the channel-feed repository regression suite.
- **Limitations:** No database migration or production configuration change is included. Generated runtime parity and CI results must be confirmed before merge.
