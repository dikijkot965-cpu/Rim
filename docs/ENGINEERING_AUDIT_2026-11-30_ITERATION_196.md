# RIM engineering audit — Iteration 196

Date: 2026-11-30
Scope: current GitHub main source and Iteration 196 changes. This is a source/architecture audit, not a penetration test or production browser acceptance report.

## Executive assessment

The creation-flow defect had a structural cause: several client-side paths could create the same kind of object. Groups and channels had separate UI surfaces, ComposeChatService retained a prompt-based group path, and legacy files contained older create handlers. Feed publication had a localStorage writer, a later inline Supabase fallback, and a channel-to-home-feed cross-post path alongside the modular FeedPostCommandService.

Iteration 196 establishes one user-facing community-creation surface and one application-level routing contract. FeedPostCommandService becomes the only client-side feed_posts insert owner. Existing atomic group/channel RPCs are reused; no destructive SQL migration is introduced.

First-login startup had a concurrency weakness: AppBootstrapController returned immediately when initialization was already in progress. The auth-state callback and explicit sign-in completion could race, leaving one caller with no indication that hydration was still running. Initialization is now single-flight and restored INITIAL_SESSION events use the same path.

## 1. Architecture

### Strengths
- Active code is organized into application services, composition surfaces, repositories, domain validators, security/E2E modules and a compatibility bridge.
- Group/channel creation already has atomic server RPCs. Ownership and creator membership are written together.
- Secret scope creation is server-enforced. The secret flag reaches the RPC and SQL writes e2e_mode='required' during creation.
- FeedPostCommandService provides a proper application boundary for post persistence and media handling.
- Historical migrations are preserved; Iteration 196 does not rewrite applied SQL history.

### Structural weaknesses
- index.html still contains a large legacy-compatible script surface: navigation, modal delegation, feed rendering, local draft/cache behavior and Supabase read helpers remain coupled to the document.
- Legacy JavaScript files remain in the repository. Iteration 196 removes old group/channel create functions while preserving unrelated compatibility and ownership guards.
- src/app.js remains a large composition root. This is an acceptable dependency assembly point, but feature binding should continue moving into focused surfaces.
- ChannelFeedController combines loading, permissions, rendering, post management, comments, media, scheduling and moderation. It should later be split into read-model, composer, moderation and rendering responsibilities.

## 2. First-login startup

### Root cause
The previous initialize() guard returned while this.initializing was true. Supabase can emit an auth-state event while AuthFormController is also awaiting sign-in completion. The second caller did not await the first caller's work, so behavior depended on timing.

### Change
- One in-flight initialization promise is stored per user id.
- Concurrent callers for the same user await that promise.
- A different user waits for the current attempt to settle before starting its own hydration.
- Unexpected initialization errors are rethrown after safe UI fallback and diagnostics.
- INITIAL_SESSION is treated as a valid restore event.

### Remaining verification
- Exercise first login on a cold Android WebView with slow network and a warm browser cache.
- Verify repeated sign-in taps, auth refresh during hydration, account switch during hydration, and a failed profile/conversation load.
- Confirm the deployed generated bundle contains the new AppBootstrapController.

## 3. Group and channel creation

### Previous risks
- Separate group/channel modals duplicated validation, submission lifecycle and event delegation.
- ComposeChatService.newGroup implemented a separate prompt-driven group path with a different RPC argument set.
- Legacy modules retained older create handlers and direct table writes.
- UI visibility is not an authorization boundary; server RPCs remain authoritative.

### New contract
CommunityCreationService accepts kind and visibility:
- public -> isPublic=true, isSecret=false;
- private -> isPublic=false, isSecret=false;
- secret -> isPublic=false, isSecret=true.

The shared surface validates usernames before command dispatch, limits invited members, uses one delegated modal-root click handler, and preserves optional Zladen invitation for non-secret groups. Existing GroupCommandService and ChannelCommandService remain domain-specific RPC adapters, not competing UI flows.

### Data safety
No table or column is dropped. Existing RPCs and RLS remain responsible for authorization and atomic ownership/member creation. Secret creation must not fall back to plaintext or a post-creation toggle.

## 4. Feed publication

### Previous risks
- An early inline publishFeedPost created a local-only post and persisted it through localStorage.
- A later inline wrapper attempted another Supabase insert/media path and fell back to the local publisher when the modular publisher was unavailable.
- Channel composer and channel-post menu could create another feed post through a mirroring/cross-post bridge.

### New invariant
Only FeedPostCommandService may insert into feed_posts. index.html resolves the modular publisher at click time, waits for app-module readiness when needed, and reports a visible error if the service is unavailable. It never writes a local-only post.

Channel publications remain channel-scoped. The channel-to-home-feed checkbox, action, helper and insert path are removed. Existing historical cross-post metadata and migration files remain untouched.

Draft text, topic preferences, cached remote reads, likes, comments and saved-post functionality are not intentionally removed.

## 5. Database and security

### Strengths
- Atomic group/channel RPCs exist and are reused.
- RLS is part of the production design; the client is not an authorization boundary.
- Secret mode is selected at creation transaction time.
- Iteration 196 does not change schema or permissions.

### Outstanding risks
- 54 historically applied migrations are missing their local SQL source. This is a deployment blocker for replaying the local migration folder.
- Existing security review notes include unindexed foreign keys, unused indexes, overlapping permissive policies, tables with RLS enabled but no explicit policies, and SECURITY DEFINER functions requiring individual review.
- Leaked-password protection remains an account-level Supabase configuration item.
- Storage policies and signed URL lifetimes need continued review, especially media cleanup after partial failures.
- Do not run supabase db push, reset production, or delete historical migrations until missing SQL sources are recovered and live schema equivalence is established.

## 6. E2E limitations

Known limits remain as documented in docs/CURRENT_STATUS.md: voice audio is not Signal-encrypted, channel attachments are not yet implemented for E2E-required scopes, device registration is required, peer identity verification is separate, and local-store encryption at rest remains incomplete. Iteration 196 does not weaken these boundaries or introduce plaintext fallbacks.

## 7. Verification status

- GitHub Actions must run the full suite, restore locked dependencies and build/deploy generated assets.
- The local working container did not contain node_modules or the expected offline SDK bootstrap ZIP. No npm install/npm ci retry was attempted and no local production bundle build is claimed.
- Full tests, Cloudflare build, artifact creation and deployment must be checked from the workflow run triggered by this commit.
- No live Android browser acceptance, production two-account relay test, load test or penetration test is claimed.

## 8. Prioritized follow-up

1. Confirm GitHub Actions test/build/deploy success and inspect the generated bundle diff.
2. Run cold-start login acceptance on Android with a clean cache and an existing session.
3. Exercise all six community combinations (group/channel × public/private/secret) with two accounts and verify membership, catalog visibility and e2e_mode in Supabase.
4. Verify Feed creates exactly one row per click, rejects duplicate concurrent submits, and never creates a local-only post.
5. Recover the 54 missing migration sources before any schema deployment.
6. Split ChannelFeedController and reduce index.html inline responsibilities without changing behavior.
7. Review SECURITY DEFINER functions, RLS policy overlaps, FK indexes and storage object cleanup.
