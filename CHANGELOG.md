## Community creation composition TypeScript source — 2027-01-02

- Migrated the shared group/channel creation composition boundary to an authoritative TypeScript source with generated JavaScript runtime parity.
- Typed browser globals, DOM access, profile lookup, dependency container, lifecycle, logger, notification and group/channel command ports.
- Kept existing modal routes, validation, secret E2E-required mapping and command-adapter ownership intact.
- Fixed unhandled failures from directory/secret-chat navigation callbacks; missing handlers and rejected promises now produce diagnostics and a visible fallback message.
- Updated source-contract tests to inspect the authoritative TypeScript file while runtime behavior remains covered through the generated JavaScript entrypoint.
- No database schema, RLS policy, message payload or production deployment changes.

## Chat audience ownership and pinned-message removal — 2027-01-02

- Replaced direct chat-audience global assignments with ownership-aware leases that restore prior handlers and ownership flags on disposal.
- Routed active-conversation access through the injected getter with a compatibility fallback for older embedders.
- Added a user-, conversation- and message-scoped `unpinMessage` operation; pinned modal removal now awaits persistence before reopening.
- Migrated the chat-audience and pinned-message controller runtime to authoritative TypeScript sources with generated JavaScript parity.
- Verification: TypeScript/runtime parity, 2,687 unit/regression tests, 6 Signal Relay tests, browser smoke, Cloudflare build, isolated bot-runtime image smoke, and PostgreSQL 17 checks passed. No schema changes.

## Message composition TypeScript sources — 2027-01-02

- Migrated `message-timeline-surface` and `message-commands-surface` to authoritative TypeScript sources with generated JavaScript browser-runtime parity.
- Injected timeline rendering, conversation navigation, mark-read, composer resize and reply cancellation through composition ports; retained bounded compatibility fallbacks for existing embedders.
- Typed the message-command composition boundary across repository, E2E runtime, storage, lifecycle, browser-global, queue/outbox, reply and forwarding integrations.
- Preserved send, retry, E2E encryption, persistence and authorization semantics.
- Verification: TypeScript/runtime parity passed; 2,686 unit/regression tests, 6 Signal Relay tests, browser smoke, Cloudflare build and isolated bot-runtime image smoke passed. No production schema or data changes.

## Imperial cabinet notification fallback hardening — 2027-01-02

- Hardened the existing TypeScript-owned imperial cabinet controller so an unavailable or throwing notification counter cannot prevent the modal from opening.
- Added compile-time contract assertions and regression coverage for fractional, negative, non-finite and throwing notification counts.
- This is a hardening change to an already registered TypeScript runtime pair; it does not change the migration inventory. No database or authorization behavior changed.

## Composition TypeScript and lifecycle follow-up — 2027-01-02

- Added authoritative TypeScript composition/runtime pairs for conversation opening, social actions and Favorites Workspace, bringing TypeScript-owned runtime modules to 179 of 203 (88.2%).
- Replaced broad composition `any` ports with service-owned user, conversation, message, repository, client, lifecycle, logger and browser-global contracts; added compile-time contract tests.
- Moved social and feature browser routes to ownership-aware leases, preserved previous handlers and later owners, disposed modal/player/editor resources, and corrected Favorites save/delete failure handling.
- Preserved forwarding hide-sender/caption options and prevented Favorites activity indicators from updating when message persistence fails.
- No database schema, RLS policy, production deployment or production data was changed by these application-layer migrations.

## Production SECURITY DEFINER migration — 2027-01-02

- Applied migration 20270102062304 to the active Supabase project after PostgreSQL 17 integration passed.
- Verified all six replaced RPCs retained SECURITY DEFINER, postgres ownership, authenticated/service_role grants and their original search_path values.
- Confirmed zero pending E2E conversations/groups after application; the 24 stale bot updates remain untouched pending runtime deployment.

## Dependency security — 2027-01-02

- Upgraded the locked Supabase JavaScript client from 2.49.8 to 2.50.0, which brings Auth SDK 2.70.0 (patched) and Realtime 2.11.10.
- Added a project-check invariant preventing the vulnerable Auth SDK floor from returning.
- A full npm audit of the resolved lockfile reported zero vulnerabilities.

## SECURITY DEFINER RPC input hardening — 2027-01-02

- Promoted fail-closed NULL validation for friend requests, channel moderation/roles and bot runtime requests into a versioned migration.
- Added E2E pending/required channel-invite rejection without changing existing membership, ban, expiry or use-limit semantics.
- Preserved current channel role values, function search paths and ACLs; added a PostgreSQL 17 integration fixture covering NULL rejection, valid paths and grants.

## Audit hardening — 2027-01-02

- Aligned the tombstone/media-namespace migration filename with the version already recorded by the active Supabase project (`20270102051959`); the PostgreSQL 17 migration check follows the canonical filename.

## Conservative offline shell — 2027-01-02

- Extended the existing push service worker with network-first navigation and a cached application-shell fallback.
- Added runtime caching only for same-origin static app assets and the web manifest. Auth, REST, Storage, Realtime, cross-origin requests and non-GET requests remain outside the cache.
- Added regression coverage for offline navigation fallback and the static-cache boundary. This enables reopening the shell after a prior online visit; it does not claim offline message synchronization or uploads.

## Settings global lifecycle — 2027-01-01

- Moved appearance, E2E device-link, recovery, seed-only, MCP, Telegram, block-list, profile and privacy entrypoints to ownership-aware global leases.
- Replaced one-way ownership-flag resets with restoration of prior values and retained the existing device-lock, MCP, block-list and profile controller disposal hooks.
- Added a lifecycle regression that checks the settings route set, later external replacements, and device-lock listener removal.

## Message command global lifecycle — 2027-01-01

- Global leases now distinguish an absent property from an own property explicitly set to `undefined`, preserving the exact pre-bind property-presence state during teardown.
- Moved message send/edit/delete/react, reply, forwarding, conversation-list, and plaintext/E2E outbox window globals to ownership-aware leases.
- Replaced unconditional outbox and forwarding global deletion with restoration of previous owners; later external replacements remain intact.
- Added regression coverage for all command routes, outbox ownership markers, and online/document listener cleanup.

## Conversation and timeline global lifecycle — 2027-01-01

- Conversation navigation entrypoints (rimBeginConversationNavigation, rimIsConversationNavigationCurrent, rimCommitConversationSelection, backToChats, and chat-focus marking) now use ownership-aware restoration. A later owner is preserved during teardown.
- Message timeline and reply entrypoints (search, jump, reply/cancel, load, subscribe, and reset) now restore their prior handlers instead of deleting or leaving stale globals.
- Added teardown for the E2E media click delegate and both history controls. Timeline listeners and global handlers are released with the surface lifecycle.
- Added regression coverage for previous-handler restoration, external replacement preservation, and listener cleanup. Existing route names and message/E2E data contracts are unchanged.

## Shell global lifecycle ownership — 2027-01-01

- Added a reusable TypeScript-owned global lease helper for legacy browser routes and ownership flags. Nested owners and out-of-order disposal restore only live predecessors; unrelated later replacements are never overwritten.
- Applied leases to the shell surface's sign-out, notification, member-card, calls, navigation, tabbar, connection-status, compose-chat, imperial-cabinet and search globals so lifecycle teardown restores pre-existing handlers instead of leaving stale closures behind.
- Migrated the section-navigation and imperial-feature global bindings to the same lease contract. Their disposal now restores prior handlers, removes modal/bulletin listeners, and clears the bulletin binding marker so a later controller can bind cleanly.
- Added regression coverage for nested scopes, out-of-order teardown, foreign replacements, prior-handler restoration and modal/listener cleanup. No user-facing route names or backend contracts changed.
- Runtime TypeScript ownership increases by one helper module; the existing navigation and imperial controller TypeScript sources remain authoritative.

## E2E protocol provider TypeScript ownership — 2027-01-01

- Promoted `src/security/e2e/protocol-provider.ts` to the authoritative TypeScript source while preserving the existing JavaScript ESM runtime entrypoint.
- Added explicit contracts for provider modules, RIM protocol client/config, relay inspection and lazy module importers. Invalid module namespaces and relay connection-state values are rejected at the adapter boundary.
- Preserved memoized lazy SDK/storage/client imports, fallback storage initialization, group-state store construction, the RIM post-quantum/BRAID profile and SDK method receiver semantics.
- Added compile-time provider/client/config contract checks and runtime tests for receiver preservation and relay-state validation.
- Runtime TypeScript ownership is now 175 of 202 JavaScript entrypoints (86.6% by module count); 27 runtime modules remain JavaScript-only.
- No vendor SDK version, Signal envelope, message payload, relay API, database schema, storage behavior or production deployment changes.

## E2E media crypto TypeScript ownership and memory-safety hardening — 2027-01-01

- Promoted `src/security/e2e/media-crypto.ts` to the authoritative source while preserving the existing JavaScript ESM entrypoint and AES-256-GCM descriptor contract.
- Snapshot caller-provided plaintext before asynchronous digest/encryption, preventing mutation races between the authenticated digest and ciphertext generation; clear the owned plaintext copy and raw content key in `finally`.
- Move descriptor nonce/digest/ciphertext parsing inside content-key cleanup so malformed metadata cannot bypass zeroization. Validate untrusted descriptor object shape before field use.
- Added regressions for caller-buffer mutation, malformed descriptors and content-key zeroization, plus compile-time API coverage.
- Runtime TypeScript ownership is now 174 of 202 JavaScript entrypoints (86.1% by module count); 28 runtime modules remain JavaScript-only.
- No Signal envelope, descriptor field, message payload, storage path, database schema, RLS or deployed service changes.

## Channel section navigation and composer layout — 2027-01-01

- Restored the channel section tabs to normal document flow instead of keeping them sticky over the publication timeline. The information/header action remains the entrypoint for section navigation.
- Preserved the compact single-line channel composer and the existing Telegram-style card, reaction and media layout.
- The current channel feed controller already closes post menus and reaction pickers with Escape; the full project regression suite now checks that contract against the current mainline controller.

## Group notification isolation — 2027-01-01

- Guarded group-composition notification callbacks so unavailable toast adapters cannot convert successful RPC mutations into apparent failures or mask the original command error. Added regressions for both successful and failed public-group joins.

## TypeScript composition boundaries and group route lifecycle — 2027-01-01

- Added `src/composition/features-surface.ts` as the authoritative typed composition boundary for Favorites, Lite Writer and local music.
- Added `src/composition/groups-surface.ts` as the typed composition boundary for group settings, group commands, public group discovery and the Zladen group console. Browser globals remain compatibility adapters.
- Typed user/message identity, browser routes, logger, lifecycle and conversation-list activity ports while preserving existing JavaScript ESM imports and browser-global names.
- Feature and group composition teardown now restores only routes still owned by the disposing composition instance, preserving handlers installed later by another owner. Nested route and ownership-flag leases also handle out-of-order teardown without resurrecting an already-disposed owner. Group-surface disposal is idempotent and disposes its controllers.
- Added compile-time API coverage and runtime teardown regressions; updated existing music/bootstrap regressions to assert the generated route-registration and error-state contracts rather than implementation-specific comments or source formatting.
- Registered the existing per-conversation message send queue as a TypeScript-owned runtime module. Expanded queue tests for blank/numeric IDs, synchronous operations and synchronous failures; compile-time coverage checks generic results and rejects invalid arguments.
- Runtime TypeScript ownership is now 173 of 202 JavaScript entrypoints (85.6% by module count); 29 runtime modules remain JavaScript-only. This is not a line-of-code or feature-completion percentage.
- Corrected group command input types so absent DOM form values are represented explicitly and validated by the service instead of being hidden by overly narrow TypeScript signatures.
- Added group composition lifecycle/route ownership tests and TypeScript API coverage. The Cloudflare build regression now checks the exact set of JavaScript-only source modules instead of a brittle total-file threshold as TypeScript shims are removed from static output.
- No SQL, RLS, storage, message payload, cryptographic protocol or production deployment changes.

- Promoted the privacy-preserving E2E diagnostics reporter to typed source, with explicit event, status, metadata and persisted-row contracts.

- Completed the music provider layer: Audius, YouTube Music and MusicBrainz catalog implementations now have typed sources and runtime parity entries; temporary declaration shims were retired.

## Music feature TypeScript migration — 2026-12-30

- Added typed contracts for the Android native music bridge, provider registry and media conversion adapter.
- Preserved request correlation, provider deduplication, first-page search behavior, HTTPS-only conversion endpoints, credential omission and file-size limits.
- Added Android bridge and provider registry regression tests plus compile-time API coverage.

- Replaced source-comment assertions in direct-chat E2E guards with checks for the actual membership/device-readiness contract, so runtime generation does not depend on explanatory comments.

## E2E scope authorization hardening — 2026-12-30

- Fixed scope authorization trusting caller-supplied group/channel privacy flags: E2E eligibility is now re-evaluated from persisted Supabase privacy state.
- Rejects a caller-supplied scope type that differs from the stored conversation type before membership/device readiness queries.
- Added regression coverage for public-group/public-channel flag spoofing and direct/group ID confusion.

## E2E scope and device repositories — 2026-12-30

- Promoted E2E scope normalization/readiness, Supabase scope authorization, and public device/prekey registration to typed TypeScript sources.
- Preserved fail-closed handling for secret direct chats, pending E2E scopes, stale scope epochs, membership revocation, and invalid signed prekeys.
- Added compile-time contract coverage and focused device repository regression tests; generated JavaScript remains the browser/runtime compatibility surface.

## Message integrity and per-conversation delivery — 2026-12-30

- Fixed outbox lost updates during concurrent enqueue/flush and classified typed/localized server timeouts as retryable while preserving the original client message ID.
- Added per-account/per-conversation FIFO composer queues: optimistic bubbles appear immediately, sends within a chat remain ordered, and different chats progress independently.
- Preserved reply/topic metadata and monotonic enqueue timestamps across plaintext and encrypted offline-queue handoff.
- Moved image and sticker sends onto the per-conversation queue with stable client IDs; image retry reuses the same ID and Storage path, and sticker replies retain their reply metadata.
- Added server-side message tombstones, paginated reconnect catch-up, deleted-message rendering, and attachment metadata cleanup.
- Restricted direct chat-message mutations, server-stamped message timestamps, verified forwarding provenance, and added a serialized per-conversation server-side send limit.
- Preserved trusted nested SECURITY DEFINER bot replies. New E2E activation enters `pending` only after all members are ready; existing one-member pending groups without encrypted history are restored to `off`, while ciphertext-bearing groups remain unchanged.
- Added PostgreSQL 17 migration replay and regression coverage for the security and delivery paths.
- Applied the message-integrity migration to production Supabase as version `20261230101843`; verified server guards, column-level UPDATE grants, DELETE revocation, attachment cleanup and E2E group recovery. Repository filename alignment is in PR #285.

## Local E2E timeline adapter TypeScript ownership — 2026-12-30

- Added a typed source of truth for decrypted device-local E2E timeline records and their merge contract.
- Preserved local-only/encrypted markers, outbox states and local-record precedence over server placeholders.
- Fixed timestamp handling so epoch zero remains valid and out-of-range dates cannot throw during ISO conversion.
- Added timestamp regression coverage and a compile-time public contract test. No cryptographic or server mutation behavior changed.

## RIM MCP OAuth bridge TypeScript and redirect hardening — 2026-12-30

- Migrated the browser OAuth handoff implementation from JavaScript plus a declaration-only file to a typed TypeScript source of truth.
- Kept the existing generated JavaScript runtime path and registered the source/runtime pair.
- Tightened the final callback validation: exactly one state must match, and the callback must contain exactly one non-empty `code` or `error`; missing, duplicate or contradictory parameters are rejected.
- Enforced the canonical 43-character PKCE S256 challenge length and added a regression for overlong challenges.
- Added compile-time public API coverage and redirect regression cases. No OAuth server, database schema, token format or production deployment was changed.

## Channel feed repository TypeScript ownership — 2026-12-30

- Added a typed source boundary for channel shell reads, signed media, channel assets, scheduling, moderation/audit reads and existing server-authorized mutations.
- Preserved the existing generated JavaScript runtime path and registered the TypeScript source in the runtime manifest.
- Added a compile-time contract covering the repository's public methods and input shapes.
- No SQL schema, RLS policy, RPC name or production configuration was changed.

## Channel post search and pagination TypeScript boundary — 2026-12-30

- Extracted channel post search and older-post cursor reads into a typed TypeScript module with generated ESM runtime.
- Preserved escaped search patterns, cursor validation, stable timestamp/ID ordering, bounded limits and existing signed-media hydration.
- Normalized query and media-signing failures into Result errors.
- Added regression coverage for metacharacter escaping, pagination order, invalid cursors, media URLs and query failures.

## Channel scheduled posts TypeScript boundary — 2026-12-30

- Extracted scheduled channel post reads into a typed TypeScript module with generated ESM runtime.
- Preserved the scheduled-only filter, ascending schedule order, selected fields and bounded 1–200 result limit.
- Normalized synchronous query-builder exceptions and PostgREST errors into Result failures.
- Added regression and compile-time contract tests.

## Channel comments TypeScript boundary — 2026-12-30

- Extracted channel post-comment and author-profile reads into a typed TypeScript module with generated ESM runtime.
- Preserved ascending comment ordering and the repository-configured comment limit.
- Normalized synchronous query-builder exceptions and rejected profile lookups into Result errors; skipped profile queries when no comments are returned.
- Added regression tests and a compile-time contract.

## Channel admin read models TypeScript boundary — 2026-12-30

- Extracted channel join requests, admin roster and admin audit-log reads into a typed TypeScript module with generated ESM runtime.
- Centralized bounded query limits, stable ordering, profile enrichment and safe handling of synchronous query-builder exceptions and rejected PostgREST operations.
- Preserved Result-based error propagation and skipped profile lookups when there are no rows to enrich.
- Added regression and compile-time contract tests.

## Channel feed enrichment TypeScript boundary — 2026-12-30

- Extracted reaction, poll-vote and author-profile enrichment reads into a typed TypeScript module with a generated ESM runtime.
- Query-builder exceptions and rejected PostgREST promises now become explicit Result failures; empty identifier lists skip network queries and repeated IDs are deduplicated.
- Added regression coverage for empty input, synchronous builder exceptions, PostgREST errors and rejected promises.

## Channel profile analytics resilience and TypeScript ownership — 2026-12-30

- Extracted optional channel profile analytics reads into a typed TypeScript module and registered its generated ESM runtime.
- Query-builder exceptions and rejected PostgREST promises are normalized. Failed daily aggregates return a Result error that the channel UI displays as unavailable instead of plausible zero metrics; successful empty count results remain zero and failed count reads are represented as unavailable (`null`).
- Added regression coverage for synchronous query-construction failures and rejected analytics reads. Core channel publication and membership reads remain strict.

## Channels composition TypeScript ownership — 2026-12-29

- Migrated the channels composition root to TypeScript with typed dependency ports and return contracts for the directory, feed, settings, command and create controllers.
- Preserved the shared plaintext gate, legacy browser-command bridge, invite creator validation and lifecycle cleanup.
- Current runtime inventory: 151/195 JavaScript modules have TypeScript-owned source (77.4%); 44 remain JavaScript-only.

## Chat runtime composition TypeScript ownership — 2026-12-29

- Migrated the in-chat composition root to TypeScript with explicit dependency ports and a typed controller-graph return contract.
- Preserved read-receipt, message-decoration, list-renderer, pinned-message, voice, typing and own-presence initialization order, global ownership flags and lifecycle disposal.
- Current runtime inventory: 150/195 JavaScript modules have TypeScript-owned source (76.9%); 45 remain JavaScript-only.

## Channel settings controller TypeScript ownership — 2026-12-29

- Migrated `ChannelSettingsController` to TypeScript with explicit channel, repository, ancillary-result and dependency contracts.
- Kept the controller responsible for modal lifecycle, delegated events, authorization checks and Telegram bridge orchestration; HTML rendering stays isolated in the TypeScript-owned renderer module.
- Preserved existing controller and renderer exports; no database, RLS, Edge Function or E2E cryptography changes.

## Conversation session composition TypeScript ownership — 2026-12-29

- Migrated the conversation-session composition root to TypeScript and defined explicit contracts for its Supabase client, controller dependencies, global window hooks, event bus, container, lifecycle and logger ports.
- Preserved controller construction order, list hydration, E2E preview subscriptions, auth-state synchronization, global ownership restoration and disposal order.
- Added the composition source to the central generated-runtime manifest; no database, RLS or E2E cryptography changes.

## Channel settings renderer decomposition and TypeScript ownership — 2026-12-29

- Split channel settings presentation from the controller: shell, member roster, moderation, group options and invite rendering now live in a dedicated renderer module.
- Added explicit TypeScript contracts for channel/member/role/moderation/group/invite data and permissions; generated the JavaScript ESM compatibility module from the TypeScript source.
- Preserved the controller's existing named exports through re-exports, keeping legacy imports stable. Added regression coverage for HTML escaping, owner protection, role rendering and expired/revoked invites.

## TypeScript migration continuation — feed and legacy composition — 2026-12-29

- Migrated the feed publisher composition root and legacy bootstrap entrypoint surface to TypeScript-owned source.
- Typed feed service/container/lifecycle ports and legacy controller dependencies/window wrapper registry.
- Preserved feed publisher global restoration, legacy entrypoint names, auth startup sequencing, and background message-decoration/read-receipt scheduling. No database or security behavior changes.

## TypeScript migration continuation — recovery codes runtime — 2026-12-29

- Moved the recovery-code service runtime to strict TypeScript-owned source and connected the public wrapper to typed session, auth, function and user contracts.
- Retired the handwritten runtime declaration file and added the generated JavaScript ESM entrypoint to the central sync manifest.
- Preserved session account-switch checks, server-only recovery credential handling, phrase validation, one-time code format checks, seed-only flows and Supabase Auth exchanges. No SQL, Edge Function or cryptographic algorithm changes.

## TypeScript migration continuation — report service runtime — 2026-12-29

- Moved the report service implementation from JavaScript plus a handwritten declaration file to strict TypeScript-owned source using the existing report contracts.
- Connected the public TypeScript wrapper directly to the typed runtime and added the runtime to the central generated-JavaScript manifest.
- Preserved report reason/type allowlists, self-report protection, details limits, username normalization, persistence payloads, modal listener ownership and lifecycle disposal. No SQL/RLS or moderation policy changes.

## TypeScript migration continuation — chat audience composition — 2026-12-29

- Migrated the chat audience composition root to TypeScript-owned source with explicit Supabase query, browser-window, logger, state-container and lifecycle ports.
- Connected ChatInfoController and PinnedMessagesController through their existing contracts; normalized numeric user IDs only at the ChatInfo string-ID boundary.
- Added composition lifecycle and message-pin upsert regression coverage. Preserved existing global entrypoints, conflict target and notifications; no SQL, RLS or E2E changes.

## TypeScript migration continuation — chat audience composition — 2026-12-29

- Migrated the chat audience composition root to TypeScript-owned source with explicit Supabase query, browser-window, logger, state-container and lifecycle ports.
- Connected ChatInfoController and PinnedMessagesController through their existing contracts; normalized numeric user IDs only at the ChatInfo string-ID boundary.
- Preserved existing global entrypoints, message-pin upsert conflict target, modal ownership and disposal behavior. No SQL, RLS or E2E changes.

## TypeScript migration continuation — channel directory controller runtime — 2026-12-29

- Moved the channel directory DOM/runtime controller from JavaScript-only implementation to strict TypeScript-owned source, connecting the existing wrapper directly to typed runtime and repository contracts.
- Typed directory records, user identity, browser event targets, filter controls, navigation actions, logger and repository results. Preserved category/search/subscription filtering, safe media URL handling, action delegation, request-sequence stale-response protection and dispose cleanup.
- JavaScript ESM runtime remains generated by the central sync manifest. No SQL, RLS, channel membership mutation or publishing behavior changed.

## TypeScript migration continuation — composer chrome — 2026-12-29

- Migrated the composer chrome controller to strict TypeScript-owned source, with narrow browser document/window ports and typed event, logger, notification and send-message contracts.
- Hardened lifecycle calls when document/window globals are unavailable and made DOM hook installation retryable for controls mounted after bootstrap while preventing duplicate attach-button listeners.
- Added no-DOM lifecycle, retry/idempotency and compile-time contract coverage. Existing ESM bridge names and message/attachment ownership are preserved; no persistence or upload behavior changed.

## TypeScript migration continuation — channel read boundaries — 2026-12-29

- Migrated the read-only channel directory and channel settings Supabase repositories to strict TypeScript query/result contracts. Preserved bounded reads, optional avatar signing, manager-role checks, opt-in invite loading, moderation RPC ownership and JavaScript ESM runtime paths.
- Migrated the strict classic-bootstrap legacy bridge to a typed, fail-fast state-port boundary and the E2E lab marker parser to an explicit scope union.
- Added compile-time boundary coverage and E2E marker parser regression tests. No SQL, RLS, membership mutation or Signal Protocol behavior changed.

## TypeScript migration continuation — MCP management — 2026-12-29

- Migrated the scoped MCP connection service and settings controller to strict TypeScript ports. Preserved least-privilege scope validation, account-switch response quarantine, one-time token handling, modal-generation guards, and automatic revocation of undisclosed late tokens.
- Added compile-time MCP service/controller contracts; existing MCP lifecycle and security tests remain the runtime regression suite.

## TypeScript migration continuation — 2026-12-29

- Migrated the read-only profile enrichment repository and manager-scoped group settings projection to strict TypeScript contracts. Query ports now describe Supabase thenables explicitly; returned profile, membership, and group projection shapes are typed.
- Preserved the existing table projections, RPC authorization boundary, manager-only roster/invite loading, and JavaScript runtime compatibility files. Added profile repository regression coverage and compile-time contract checks.

## Unreleased

- TypeScript: migrate Zladen bot lifecycle and public group-directory RPC adapters. Coalesce installation per authenticated user, isolate telemetry failures, and fail closed on malformed private/secret/E2E visibility flags.

- TypeScript: migrate the central-bank policy decision, rate pass-through, liquidity operation, facility quote and reserve-compliance domain to typed contracts. Preserve exact BigInt/minor-unit arithmetic and the ledger-derived reserve input boundary; type the authenticated policy service and RPC-only Supabase repository without introducing direct table access. Migrate the banking application service and RPC repository with closed role, status, repayment and minor-unit command contracts. Migrate username-handle and general marketplace services and RPC adapters; reject non-canonical minor-unit strings and prototype-sensitive product attribute keys.

- TypeScript: migrate marketplace product and username-listing domain rules to typed contracts while preserving the existing JavaScript ESM boundary. Enforce canonical integer minor-unit product prices; preserve buyer, seller-ownership, moderation, and age-eligibility guards.

- Security/reliability: channel leave, invite revocation and destructive moderation now fail closed when the browser confirmation API or injected confirmation adapter is unavailable. Added a regression proving no RPC is issued without explicit confirmation.

- TypeScript: migrate local/cloud music track validation and music statistics to strict typed domain modules while preserving JavaScript ESM imports. Reject extensionless non-audio files when MIME metadata is empty, clamp negative daily counts, and normalize non-finite formatting inputs; add runtime and compile-time regression coverage.

- TypeScript: migrate Telegram OIDC authentication to a typed service boundary; validate the one-time PKCE record and always release the callback processing lock when browser history cleanup fails.

- TypeScript: migrate the Supabase conversation repository to a typed PromiseLike query contract, preserving paginated membership reads, batched peer resolution, and the existing JavaScript runtime boundary.

- Security: require an explicit ordinary-conversation record before reading the encrypted offline message cache. ID-only reads are rejected so a stale cache entry cannot be displayed after a conversation changes to secret/E2E mode. AES-GCM records now authenticate account and conversation identifiers, preventing ciphertext substitution across conversations; legacy unbound records are treated as cache misses. A late IndexedDB open success after an `onblocked` rejection is closed. Added regression coverage for all three cases.

## Unreleased — TypeScript financial accounts and holds

- Move account normalization, normal-side balance calculation, active-hold reservation, overdraft-aware spend checks and one-way hold transitions to TypeScript-owned source.
- Define explicit account, owner, status, hold, balance and spend-check contracts.
- Add compile-time checks and run existing financial-domain and overdraft regression suites before and after runtime generation.
- Preserve BigInt minor units and keep persistence, authorization and transactional posting server-side.

## Unreleased — TypeScript double-entry ledger domain

- Move journal construction, per-currency debit/credit balancing, transfer journal creation and decimal-string serialization to TypeScript-owned source.
- Define explicit journal entry, journal, transfer, serialized journal and debit/credit side contracts.
- Add runtime and compile-time coverage for multi-currency balance, unbalanced journals, fee-account postings and serialization round-trips.
- Preserve BigInt minor units and keep persistence, authorization, locking, RPC and SQL responsibilities server-side.

## Unreleased — TypeScript banking operations

- Move credit affordability, payment calendar, reserve, refinancing, treasury cashflow, exchange fee, dividend, interbank netting, bank risk, deposit settlement and loan late-fee rules to TypeScript-owned source.
- Define explicit input/output contracts and closed decision, payment-status and risk-warning unions.
- Preserve BigInt minor-unit calculations, half-even rounding, deterministic dividend allocation, zero-sum interbank positions and complete-24-hour deposit accrual.
- Fix early deposit settlement with omitted optional penalty basis points by normalizing the product first and honoring its zero default.
- No SQL, RLS, ledger RPC, settlement service or persisted schema changes.

## Unreleased — TypeScript exchange order book

- Move limit-order validation and deterministic price-time matching to TypeScript-owned source.
- Define explicit order, fill, self-trade prevention and match-result contracts.
- Add deterministic equal-time ID tie-break and input-immutability regression coverage.
- Preserve resting-order execution price, expiry handling and self-trade prevention; no funds reservation, settlement or persistence behavior added.

## Unreleased — TypeScript deposit and loan domain

- Move deposit and loan product validation, maturity calculations, amortization schedules and repayment allocation to TypeScript-owned source.
- Define explicit product, day-count, compounding, repayment-method, installment and allocation contracts.
- Remove a duplicated early-repayment boolean validation branch found during review; runtime behavior remains unchanged.
- Add compile-time and runtime regression coverage while preserving BigInt minor-unit calculations and UTC due-date behavior.
- No bank service, SQL, RLS, ledger RPC or persisted schema changes.

## Unreleased — TypeScript currency and exchange domain

- Move currency definition, issuer authorization, transfer/trading eligibility, rational FX quote validation and exchange calculation to TypeScript-owned source.
- Define explicit issuer/status unions, currency and quote contracts, exact BigInt amount inputs and exchange result types.
- Add runtime coverage for issuer-only issuance, supply caps, status gates, quote lifetimes, exact large-integer exchange values, fee deductions and invalid inputs.
- Preserve existing JavaScript exports and financial semantics; no SQL, RLS, ledger RPC or persisted schema changes.

## Unreleased — TypeScript recovery phrase domain

- Move the RIM-specific recovery phrase generator, normalizer and validator to TypeScript-owned source with explicit Crypto and supported word-count contracts.
- Preserve the existing custom 12-word and 24-word encodings, dictionary ordering, entropy lengths, SHA-256 checksums, normalization and JavaScript import path.
- Add deterministic WebCrypto round-trip tests, checksum tamper rejection, dictionary cardinality checks and unavailable-crypto/invalid-format coverage.
- No Edge Function, HMAC/HKDF derivation, auth/session, database, RLS or Signal protocol changes.

## Unreleased — TypeScript HTML escaping and script-context hardening

- Move the canonical HTML escaping helpers to a TypeScript-owned module and remove the parallel declaration-only file.
- Preserve the existing JavaScript ESM import path and helper names while deriving types from the implementation.
- Extend quoted JavaScript string escaping to encode U+2028 and U+2029, in addition to quotes, backslashes, CR/LF and the less-than sign.
- Add runtime regression coverage for arbitrary unknown inputs, script-closing tags and JavaScript line terminators, plus compile-time helper contracts.
- No DOM callsites, database schema, RLS policies, auth payloads or E2E protocol behavior changed.

## Unreleased — TypeScript core error contracts
- Move RimError and normalizeError to TypeScript with explicit retryability, correlation and cause contracts.
- Preserve existing RimError identity and unknown-failure normalization behavior.

## Unreleased — TypeScript runtime configuration
- Move readConfig to TypeScript and define the immutable runtime configuration contract.
- Fix invalid numeric configuration propagating NaN into request timeout and page-size settings; retain page-size bounds and existing defaults.

## Unreleased — TypeScript core Result contract
- Make the shared immutable Result helpers TypeScript-owned with discriminated-union and Supabase response contracts.
- Preserve the existing Ok, Err and fromSupabase runtime surface; add compile-time and runtime regression coverage.

## Unreleased — TypeScript authentication and username domain rules
- Move credential validation and username normalization/validation to TypeScript-owned modules.
- Add explicit success/failure unions and compile-time contracts while preserving existing input coercion, Russian messages and password bytes.

## Unreleased — TypeScript lifecycle ownership
- Move DisposableScope to TypeScript with typed disposer, listener and observer contracts.
- Fix per-target cleanup for observers that support unobserve, preventing one released target from disconnecting all remaining targets.

## Unreleased — TypeScript structured logger
- Move Logger to TypeScript with typed sink, context and unknown-error contracts.
- Preserve the structured runtime log shape and caller correlation ID behavior.

## Unreleased — TypeScript event bus contracts

- Move EventBus to a TypeScript-owned generic event map with event-specific payload and subscription contracts.
- Add compile-time checks for event names and payload types, plus runtime tests for synchronous dispatch, reentrant once listeners, AbortSignal cleanup and async rejection isolation.

## Unreleased — TypeScript VoiceMessageController migration and send reliability

- Move the voice recording, preview, upload and E2E delivery controller into strict TypeScript with explicit browser, storage, message and Signal relay contracts.
- Generate stable client message IDs before any Storage upload and fail closed when WebCrypto is unavailable.
- Ensure E2E message-ID generation failures always release the in-flight send lock.
- Treat message-refresh and navigation failures after message/attachment commit as non-fatal, preventing duplicate-send prompts.
- Compensate attempt-scoped Storage objects and inserted message rows when pre-commit operations fail.
- Add compile-time API coverage and regressions for upload cleanup, post-commit refresh failure and missing crypto.
- No database schema, RLS policy, Signal protocol or Storage bucket changes.

## Unreleased — Channel active-context and scheduled-action race fixes

- Replace a tautological channel self-comparison in `ChannelFeedController.reactToPost` with a reusable active-channel/account/state guard.
- Abort reaction, scheduling and scheduled-publication mutations when the active channel changes during asynchronous E2E preflight.
- Roll back a newly created scheduled row if navigation occurs while the schedule write is pending.
- Keep scheduled-publication audit writes bound to the captured originating channel and avoid refreshing a stale channel view after navigation.
- Add regression coverage for preflight cancellation, schedule rollback and post-commit audit scoping.
- No database schema, RLS policy, E2E protocol, reaction payload or cryptographic behavior changes.

## Unreleased — TypeScript MessageDecorationsController migration

- Move the message-decoration controller implementation into strict TypeScript while retaining the existing JavaScript ESM import path.
- Add explicit contracts for message rows, reaction query results, Storage signed URLs, browser actions and logging.
- Rebind delegated reaction handlers when the rendered message root changes, including empty message lists.
- Discard late reaction and signed-attachment responses after account changes; clear stale per-account reaction ownership markers.
- Re-check the current message row and attachment path before painting a signed URL, preventing stale DOM decoration.
- Add controller API type coverage and account-switch/lifecycle regression tests.
- No database schema, RLS policy, E2E protocol or cryptographic behavior changes.

## Unreleased — TypeScript FeedPostCommandService migration

- Make FeedPostCommandService TypeScript-owned while retaining the existing JavaScript ESM import path and Supabase/Storage contracts.
- Add strict composer, account, media-item, logger and publication-result contracts; reject non-finite, empty and oversized files and honor the configured per-file byte limit in validation messages.
- Preserve account-switch cancellation, upload-attempt-scoped media compensation and post-commit UI-effect isolation.
- Add compile-time API coverage and run feed publisher regressions against both committed and generated JavaScript runtimes.
- No database schema, RLS policy, E2E protocol or cryptographic behavior changes.

## Unreleased — RIM Market production activation

- Apply the catalogue, Ledger escrow/dispute, seller inventory/review, shipment tracking and foreign-key index migrations to the connected RIM production database.
- Make the PostgreSQL 17 marketplace fixture replay the exact production migration files; reconcile the repository ledger to 225 applied versions and one remaining Telegram migration.
- Verify RLS on all six marketplace tables, no direct browser-role table grants, authenticated-only RPC execution, age-restriction guards and all 12 marketplace FK support indexes.
- Align Cloudflare Workers Builds with the real production Worker: run `npm run build:cloudflare`, deploy with pinned `npm run deploy:wrangler`, and set the Wrangler script name to `rim`. The deployment is blocked until the missing Cloudflare GitHub App repository grant is reauthorized.
- Keep external payments and carrier verification explicitly out of scope; Market checkout uses internal Ledger units only. No fake sellers, listings, orders or balances are seeded.

## Unreleased — RIM Market completion and direct Tools entry

- Expose RIM Market as a first-class item in Tools and provide a direct route into the marketplace workspace.
- Add product detail/gallery and verified-review discovery, seller inventory and per-currency seller dashboard metrics.
- Require seller-provided carrier/tracking metadata for shipment transitions; show HTTPS tracking links with an explicit unverified-carrier disclosure.
- Keep all new marketplace SQL under `supabase/archive/unapplied`; production schema changes remain blocked pending isolated PostgreSQL 17 replay and live schema/RLS/function parity review.

## 2026-12-26 — TypeScript message list renderer migration

- Migrated `MessageListRenderer` to strict TypeScript with explicit message, profile, Supabase storage/query, browser-window, DOM and pointer-event contracts; retained the generated JavaScript ESM compatibility entrypoint.
- Fixed multi-pointer interference in long-press/swipe gestures so unrelated touch pointers cannot replace or cancel the active gesture.
- Close message action sheets and clear pending pointer timers when conversation/account context changes or the renderer is disposed; use the injected document for cleanup.
- Added multi-pointer and action-sheet lifecycle regressions plus a compile-time renderer API contract.
- No database/RLS, message encryption, Signal protocol, Edge Function or production configuration changes.

## 2026-12-26 — TypeScript conversation-state controller migration

- Migrated `ConversationStateController` to strict TypeScript with explicit conversation/message, repository, local E2E store, Supabase query and Realtime contracts; retained the generated JavaScript ESM compatibility entrypoint.
- Added a shared timestamp/message-ID ordering rule so equal-timestamp stale E2E events and local-cache hydration cannot regress the sidebar preview.
- Added regressions for both decrypted realtime projection and local E2E-store hydration, plus a compile-time controller API contract.
- No SQL/RLS, Signal protocol, Edge Function, or production configuration changes.

## 2026-12-26 — TypeScript conversation-list controller migration

- Migrated `ConversationListController` to strict TypeScript with explicit conversation/profile, repository, account-state, browser-window and DOM contracts; retained the generated JavaScript ESM compatibility entrypoint.
- Registered the module in the TypeScript runtime manifest and added a compile-time controller contract.
- Kept sidebar refresh and cached identity/preview/avatar rendering available when the optional direct-peer lookup temporarily fails.
- Added regression coverage for stale account snapshots and peer-enrichment transport failures.
- Reconciled the current channel-settings regression fixture and corrected its malformed regular expression, which had blocked the repository-wide syntax gate.
- No SQL/RLS, Edge Function, Signal protocol, E2E cryptography or production configuration changes.

## 2026-12-26 — TypeScript direct-chat service migration

- Migrated direct-chat discovery/start and compose entrypoints to strict TypeScript with explicit Supabase profile/RPC, user-session, logger and navigation callback contracts.
- Prevented stale in-flight chat creation from opening a conversation after the active account changes; duplicate-operation keys are now account-scoped.
- Both direct and secret chat creation fail closed when Supabase returns no usable conversation ID.
- Added case-normalized username lookup and regression coverage for account switches, missing RPC IDs, and compose flow behavior.
- No SQL/RLS, Edge Function, E2E cryptography, Signal payload or token protocol changed.

## 2026-12-26 — TypeScript auth form controller migration

- Migrated the email, registration, recovery, Telegram and Google auth-form orchestration to strict TypeScript with explicit Supabase Auth, browser, DOM, logger and callback contracts.
- Preserved the existing generated JavaScript ESM entrypoint, form IDs, button state transitions, user-state bridge and dedicated Telegram/recovery services.
- Added declaration boundaries for the existing credential validator, Telegram OIDC service and recovery-code service; runtime validation and server-side authorization remain authoritative.
- Retained bounded sign-in/registration waits and the contained Telegram callback rejection path. Hardened the state mirror so logger failures cannot interrupt user-state synchronization, and fail closed when Google OAuth returns no redirect URL. No OAuth provider configuration, database schema, RLS or token protocol changed.

## 2026-12-26 — TypeScript auth entrypoint and Telegram callback failure containment

- Migrated the early browser auth entrypoint to strict TypeScript with explicit window, document, Supabase-client and bootstrap-barrier contracts while preserving its generated JavaScript ESM path.
- Fixed an unhandled-rejection path: unexpected Telegram callback bootstrap failures are now reported through auth status and contained diagnostics instead of escaping from fire-and-forget initialization.
- Added auth entrypoint and callback regression coverage plus compile-time adapter contracts.
- Existing email, Google, Telegram, recovery and MCP OAuth flows retain their current runtime services; no auth provider configuration, database schema, RLS or token protocol was changed.

## 2026-12-26 — TypeScript session lifecycle and sign-out boundary
- Migrated the session sign-out coordinator to strict TypeScript contracts for Supabase auth, Realtime cleanup, browser state, DOM status, lifecycle hooks and diagnostics.
- Preserved local-device-only sign-out, fail-closed session verification, independent bounded channel cleanup, legacy lexical-state clearing and the existing JavaScript ESM entrypoint.
- Added a compile-time adapter contract and retained the full sign-out lifecycle regression suite; no database, RLS or cryptographic behavior changed.

## 2026-12-26 — TypeScript profile realtime and avatar image processing
- Migrated profile Realtime subscriptions, profile projection and active-header updates to strict TypeScript while retaining the JavaScript ESM entrypoint.
- Migrated avatar validation and center-crop processing to strict TypeScript; reject oversized decoded images and invalid output dimensions before canvas work.
- Added runtime regressions and compile-time contracts for profile updates, avatar processing, decode limits, crop geometry and browser fallback.

## 2026-12-26 — TypeScript reply-target controller and malformed-ID guard

- Migrated reply-bar state and composer focus orchestration to strict TypeScript with typed message and DOM contracts.
- Reject null, missing and blank message identifiers before lookup; malformed rows without IDs can no longer be selected accidentally by stringifying two missing identifiers.
- Preserve the existing reply/cancel UI behavior and JavaScript ESM import path.
- Added regression tests for malformed IDs and disposal, compile-time contracts, runtime sync, CI and ADR coverage.

## 2026-12-26 — TypeScript peer-avatar service and disposal safety

- Migrated signed avatar URL batching/cache and sequence-safe DOM painting to strict TypeScript with explicit Storage, peer, logger and DOM contracts.
- Fixed a lifecycle leak: disposal now settles queued and already in-flight signed-URL promises immediately, invalidates the batch generation and prevents late responses from repopulating the cache or painting disposed UI.
- Treat disposal as terminal and make repeated disposal safe; calls after disposal return no URL.
- Preserve both Supabase `{ data }` and raw-array signed-URL batch adapter results.
- Added regression coverage for in-flight and pre-flush disposal plus compile-time contracts, runtime synchronization, CI and ADR updates.

## 2026-12-26 — TypeScript connection-status controller and listener lifecycle fix

- Migrated the browser connectivity/status controller to strict TypeScript while preserving its JavaScript ESM entrypoint.
- Made online/offline listener binding atomic: if the second registration fails, the first is rolled back; failed rollback state is retained so a later dispose can retry cleanup without duplicating listeners.
- Made disposal attempt both listener removals independently so one throwing removal cannot prevent cleanup of the other.
- Avoid false `bound` state when the browser event APIs are unavailable; contain logger failures during cleanup.
- Added runtime regressions, compile-time adapter contracts, CI coverage and an architecture decision record.

## 2026-12-26 — Message mutation and account-switch correctness

- Fixed successful message edits/deletes to refresh the message timeline instead of only reaction badges.
- Prevented stale edit/delete/reaction completions from refreshing a newly selected conversation.
- Recheck account identity after sticker-send E2E preflight to prevent delayed sends after account switching.
- Added regressions for timeline refresh, navigation races and sticker account-switch races.

## 2026-12-26 — TypeScript own-presence controller migration

- Migrate the authenticated-user heartbeat controller to strict TypeScript and preserve the generated JavaScript ESM runtime entrypoint.
- Guard session/environment adapter failures and contain logger exceptions so visibility/network callbacks cannot create unhandled rejections.
- Revalidate authenticated identity, client and lifecycle generation before invoking the temporary legacy profile-update fallback when the RPC is missing; sign-out/stop and disposal invalidate in-flight fallbacks.
- Keep the server-authoritative RPC as the normal path; direct profile updates remain limited to the explicit missing-RPC compatibility fallback.
- Add compile-time adapter contracts, account-switch/disposal/stop regressions, ADR and CI coverage.

## 2026-12-26 — TypeScript conversation shell controller migration

- Clear active shell state and cancel long-press timers when returning to the chat list; preserve suppression after a completed long-press when the pointer is cancelled.

- Migrate the chat-shell controller to strict TypeScript while retaining the generated JavaScript ESM runtime entrypoint.
- Cancel pending long-press actions when the selected conversation changes and fence the timer against stale conversation IDs.
- Render signed group avatars with DOM image nodes instead of interpolated HTML; reject non-HTTP(S) URLs and allow HTTP only for local development hosts.
- Make disposal idempotent and clear the active conversation; contain asynchronous list-renderer failures.
- Add compile-time contracts, stale-gesture/avatar regressions, ADR and CI coverage.

## 2026-12-26 — TypeScript conversation-open service migration

- Migrated the modular conversation opener to strict TypeScript contracts while preserving its JavaScript ESM runtime entrypoint.
- Reject mismatched conversation resolver results and fail closed when the history loader or navigation commit adapter is missing.
- Recheck account/navigation ownership after each asynchronous subscribe and read operation, preventing stale opens from marking the newly selected conversation read or recording stale analytics.
- Contain synchronous and asynchronous shell/list decoration failures without leaving unhandled rejections.
- Added compile-time adapter contracts and regressions for resolver identity, missing adapters and stale asynchronous side effects.

## 2026-12-26 — Typing/presence lifecycle hardening

- Detect Supabase Realtime's resolved `error` and `timed out` send results so typing transport failures are observable even when the promise does not reject.

- Require Realtime send and channel-removal capabilities before accepting a channel; clear stale peer status and send a final `typing=false` event when unbinding.

- Unbind stale typing channels when identity or conversation preconditions disappear.
- Rebind the same conversation when the authenticated account changes and reject stale-account broadcasts.
- Validate peer identities and membership rows; clear typing idle timers on blur and disposal.

## 2026-12-26 — TypeScript typing/presence controller migration

- Added strict TypeScript contracts for conversation-scoped typing, peer presence, Supabase queries, Realtime channels, timers, and DOM listeners.
- Preserved the JavaScript ESM runtime entrypoint through the existing TypeScript synchronization pipeline.
- Added compile-time adapter contracts and CI coverage for the existing typing/presence regression suite.
- Hardened malformed Realtime payload and peer/profile result handling without changing the broadcast payload or database schema.

## Unreleased — TypeScript read-receipt controller and malformed-row guards

- Migrated the read-receipt controller to strict TypeScript with typed Supabase query, Realtime, user, conversation, message, preference and logger contracts.
- Preserved the browser JavaScript ESM entrypoint and existing receipt UI/query semantics.
- Hardened runtime parsing so non-array containers and malformed rows cannot crash timestamp aggregation; missing sender IDs no longer accidentally match stringified missing identifiers.
- Injected document/window references and clear the bound account identity on unbind.
- No SQL/RLS, Signal protocol, ciphertext or message wire-format changes.

## Unreleased — stable parallel chat-list hydration and complete channel previews

- Chat-list startup now publishes one membership snapshot and hydrates direct-peer identity and message activity concurrently.
- Added a first-paint token that suppresses intermediate Realtime/profile refreshes and DOM paints until both hydration paths finish; account changes, invalidation and failed loads clear the token safely.
- Activity hydration accepts a render-suppression option so it cannot paint a partially hydrated list.
- Channel latest-post previews are fetched concurrently with conversation/channel metadata and in bounded batches, removing the previous 200-channel truncation.
- Added regression coverage for concurrent hydration, held Realtime paints, concurrent channel-post queries and more than 200 channels.

## Unreleased — TypeScript channel publication renderer and malformed-row isolation

- Migrated the Telegram-style channel publication card renderer to strict TypeScript with explicit options and runtime record narrowing.
- Fixed feed crashes caused by malformed/null publication or reaction rows; invalid rows are now ignored, and malformed dates safely use the existing fallback.
- Preserved E2E post suppression of plaintext reaction/comment controls, manager-only actions, escaped reaction attributes, date separators and media rendering.
- Added malformed publication/reaction regressions and compile-time option contracts.

## Unreleased — TypeScript channel media renderer and malformed-row handling

- Migrated channel media markup generation to strict TypeScript with an explicit post input contract and runtime narrowing for untrusted attachment rows.
- Fixed malformed media entries (nulls, primitives and non-object values) so they render a safe unavailable placeholder instead of throwing during post rendering.
- Preserved URL allowlisting, HTML escaping, native video/audio controls, attachment size formatting and the legacy single-image fallback.
- Added malformed attachment regression cases and compile-time input contracts.

## Unreleased — TypeScript channel-feed render helpers and malformed-input guard

- Migrated channel-feed HTML escaping, reaction categorization and aggregation helpers to strict TypeScript with explicit return contracts.
- Fixed a runtime exception where malformed/non-string reaction values could reach `codePointAt` and break feed rendering; invalid values now safely map to the neutral `symbols` category.
- Made aggregation tolerate non-array containers and primitive/null rows without throwing, while preserving numeric-string aggregation behavior.
- Added malformed reaction and malformed aggregate regression cases and compile-time contracts.

## Unreleased — TypeScript channel-feed policies and input validation

- Migrated channel-feed date formatters, gesture validation, media URL allowlisting, tab policy/rendering and the fail-closed plaintext/E2E gate to strict TypeScript contracts.
- Preserved the existing JavaScript ESM import surface through the TypeScript runtime synchronization manifest.
- Added direct regressions for malformed pointer data, horizontal swipe thresholds, unsafe media URL schemes, credential-bearing URLs and root-relative media paths.
- Added compile-time contracts for formatter inputs, tab policy options, gesture validation and the E2E scope repository port.
- No database schema, RLS policy, Signal protocol, encrypted payload or message wire-format changes.

## Unreleased — TypeScript pinned-message controller and stale-result guards

- Migrated 'PinnedMessagesController' to strict TypeScript with typed Supabase query, user, conversation, DOM, modal and result contracts; preserved the generated JavaScript ESM entrypoint.
- Added account/conversation identity guards after asynchronous pin reads so a response from a previous account or chat cannot replace the current pinned banner or modal.
- Made modal click-listener binding idempotent and added deterministic disposal.
- Hardened modal error handling and HTML escaping without changing database schema or pin storage semantics.

## Unreleased — TypeScript forwarding service and E2E source-scope protection

- Migrated `ForwardMessageService` to strict TypeScript with explicit Supabase query/storage, conversation, user, E2E-scope, result and modal event contracts; preserved the generated JavaScript ESM entrypoint.
- Added a source-scope E2E preflight in addition to the existing destination-scope check. Forwarding stops if the source conversation cannot be identified, its scope cannot be verified, it is E2E-required/pending, or the message row contains encrypted payload metadata.
- Fixed duplicate delegated modal listeners on repeated picker opens and added deterministic listener disposal.
- Replaced an unguarded global crypto reference for copied attachment names with an explicit secure-random-ID availability check.
- Standard plaintext forwarding remains supported for verified non-E2E direct/group conversations and channels. Cross-scope E2E forwarding is still not implemented; no SQL, RLS or Signal wire-format changes.

## Unreleased — TypeScript message timeline migration and Realtime catch-up hardening

- Migrated the 506-line message timeline controller to strict TypeScript with explicit repository, Realtime channel, account, offline-cache, E2E local-history and history-window contracts.
- Preserved the existing JavaScript ESM entrypoint through generated runtime output and added compile-time/runtime regression coverage.
- Fixed a stale Realtime catch-up race: a response from a detached/replaced subscription can no longer overwrite the active timeline, including when the same conversation is reopened under the same account.
- Bound catch-up commits to the subscription epoch as well as conversation and account identity; no database schema, RLS, Signal wire-format or ciphertext changes.

## Unreleased — TypeScript message search migration

- Moved conversation-scoped message search orchestration to strict TypeScript with explicit repository, encrypted local-store and timeline ports.
- Added request-generation and active-conversation guards so delayed search responses cannot overwrite results for a different conversation or navigate from stale results.
- Wrapped asynchronous result navigation in an error boundary; search failures now surface through the existing toast/logger path rather than becoming unhandled promise rejections.
- Preserved local-only E2E search and server-side search for ordinary conversations.

## Unreleased — TypeScript E2E outbox migration

- Added strict TypeScript contracts for the encrypted E2E offline outbox, including its encrypted local-store port, stable message identity, account scope, send options, auth/relay listeners and browser lock boundary.
- Guarded scope-epoch conversion so malformed runtime values return a typed error result rather than escaping as an unhandled exception.
- Kept E2E message persistence on the encrypted IndexedDB store; no plaintext localStorage fallback, SQL changes, Signal wire-format changes or protocol changes were introduced.
- Extended TypeScript runtime generation and CI regression coverage for E2E outbox account binding, retry, relay reconnect and delivery-state behavior.

## Unreleased — TypeScript application-service migration

- Added a typed TypeScript source for `MessageCommandService`, including explicit constructor ports for the message repository, current user/conversation accessors, authorization, local message updates, notifications, and refresh callbacks.
- Added compile-time contract tests for required repository dependencies and callable account/context accessors.
- Extended TypeScript runtime synchronization and CI compatibility coverage so the browser JavaScript entrypoint is generated from the TypeScript source before the full message-command regression suite.
- Preserved the existing message send, forwarding, sticker, image, edit, delete, reaction, outbox, and fail-closed E2E behavior; the existing `tests/message-command-service.test.js` remains the runtime regression contract.

## 2026-12-25 — TypeScript message repository and send policy

- Migrate the Supabase message repository to strict TypeScript with typed query, message-row, cursor, realtime-event, bounded-history and reaction contracts.
- Preserve composite cursor ordering, request timeouts, idempotent `client_message_id` upserts, canonical payload conflict detection and conversation-scoped edits/deletes.
- Preserve fail-closed server-side search: message-body queries run only after the conversation is explicitly confirmed as plaintext (`e2e_mode === 'off'`).
- Migrate send-rate and rolling-burst rules to typed TypeScript policy options and a discriminated decision result.
- Add generic declarations for the existing `Ok`/`Err` helpers, compile-time contract tests and pre-/post-generation runtime regression checks.
- Full TypeScript CI, browser build/smoke tests, architecture/syntax checks, unit/regression suite, Signal relay integration and platform hardening passed. Pages deployment completed successfully.

## 2026-12-25 — TypeScript channel and membership domains

- Migrate channel title/handle/post validation and publication authorization to strict TypeScript result contracts.
- Migrate membership role normalization and moderation/settings/removal rules to a closed role union.
- Preserve existing JavaScript runtime imports and add compile-time contract tests without changing role policy or authorization semantics.

## 2026-12-25 — TypeScript conversation domain

- Migrate pure conversation identity, title, activity ordering, filtering, subtitle and message-preview helpers to strict TypeScript contracts.
- Preserve existing ordering, search, preview and Russian fallback behavior while retaining the generated JavaScript runtime import surface.
- Add compile-time checks for conversation fields and date inputs.

## 2026-12-25 — TypeScript connection-status domain

- Migrate the pure connectivity/transport status resolver to strict TypeScript with closed status and severity unions.
- Preserve offline-first precedence and the reconnecting state until transport confirmation; retain the JavaScript runtime import path through generated output.
- Add compile-time checks for valid transport states and severity values.

## 2026-12-25 — TypeScript delivery-status domain

- Migrate the pure message-delivery status rules to strict TypeScript with explicit message, context and presentation-result contracts.
- Preserve the existing JavaScript ESM entrypoint by generating it from the TypeScript source during the repository sync step.
- Add compile-time checks for the closed delivery-state union and numeric receipt timestamp contract; retain the existing runtime regression tests.

## 2026-12-25 — TypeScript conversation navigation controllers

- Migrate `ConversationNavigationController` and `ConversationOpenCoordinator` to strict TypeScript source with explicit conversation identity, request-token, preflight, opener, post-open and logger contracts.
- Keep generated JavaScript runtime entrypoints for the existing browser/Node ESM import surface.
- Extend the TypeScript runtime synchronization manifest and add compile-time contract tests for navigation identity and coordinator callback shapes.
- Preserve latest-request-wins behavior, stale-token rejection, account-switch cancellation and fail-closed preflight behavior.

## 2026-12-25 — Mobile chat viewport and timeline stability

- Bind the active mobile chat to the measured visual viewport so the message timeline fills the available height and the composer remains anchored through Android keyboard resize.
- Separate visual viewport panning from resize/focus behavior; panning updates viewport CSS variables without changing message history scroll position.
- Preserve the user's scroll position when a same-chat full DOM rerender replaces the message timeline while the user reads older history.
- Migrate the viewport controller implementation to TypeScript with generated JavaScript runtime compatibility.
- Add regression coverage for viewport panning, composer anchoring and message scroll-anchor preservation.
- No Signal wire format, E2E cryptography, relay authorization, Supabase schema or RLS changes are included.

## 2026-12-25 — E2E device-link CORS repair

- Add `x-client-info` to the browser CORS allowlist for `rim-e2e-device-link`.
- Supabase JS sends `x-client-info` on browser requests. The deployed function previously returned a successful OPTIONS response without allowing that header, so the browser could block the following POST before it reached the function.
- Add a regression test that checks the device-link and E2E relay CORS contracts.
- No Signal protocol, ciphertext format, JWT verification, device authorization, or database policy changes.

## 2026-12-24 — Message delivery identity and sparse history windows

- Added secure, validated `client_message_id` generation for normal online sends and preserved the same operation ID when a failed send moves into either plaintext or E2E outbox.
- Extended `MessageRepository.insert` to use the existing `(sender_id, client_message_id)` unique index for every message insert, resolve duplicate acknowledgements, and reject reuse of an operation ID with a different immutable payload.
- Applied the stable ID contract to direct message inserts used by forwarding and plaintext voice-message creation.
- Added forward pagination (`getAfter` / `loadNewer`) and retained bounded, account-scoped disjoint history windows when jumping to arbitrary messages. Overlapping windows are merged; older and newer boundaries remain independently tracked. Added a visible control to load newer messages from an older search/pin context.
- Enabled encrypted E2E image and voice Storage uploads by default after confirming the live private bucket, E2E-only `.bin` upload rule, membership-scoped read policy, and plaintext-write guards; an explicit runtime config false still disables the feature.
- Confirmed the production database already has the required unique index, message RLS, private `chat-files` bucket, E2E-only `.bin` upload guard, member-scoped E2E object read policy, and active JWT-verified `rim-e2e-relay` function. No production migration or deployment was applied.
- E2E local message search already runs against the encrypted local store and does not send plaintext search terms to Supabase. E2E forwarding and reactions remain blocked until encrypted event and media re-encryption contracts are implemented.

## 2026-12-20 — Staged bank deposit and loan contract API

- Added validated BankingService commands and Supabase RPC adapters for deposit opening/closure, loan applications and review, installment reads, repayments and eligible early payoff.
- Added the staged-only bank contract SQL proposal and a separate PostgreSQL 17 lifecycle fixture; the proposal is not promoted into executable production migrations.
- Added application and migration-contract regression tests for canonical integer minor units, signed-bigint bounds, ISO dates, idempotency, RLS, authenticated RPC grants and bank review separation.
- Documented the deployment boundary and remaining customer-workspace integration in `docs/FINANCIAL_BANK_CONTRACTS_STAGED.md`.
- Added a read-only Supabase live audit documenting the messenger migration head and current security/performance advisor findings.
- No production database mutation or deployment is included.

## 2026-12-20 — Chat loading, preview and message-action regressions

- Fixed a stale DOM-render cache in MessageListRenderer: when the timeline host was replaced by a loading placeholder, unchanged message IDs/signatures could make the renderer incorrectly skip repainting. The cache now includes the active conversation ID and verifies that the rendered message DOM still matches its cached IDs before using the no-op/append path.
- Added regression coverage for reopening the same conversation after a loading placeholder replaces the DOM, and for switching between conversations that happen to reuse the same message ID.
- Changed initial conversation-list hydration to paint the complete membership list before waiting for direct-peer identity enrichment, avatars or preview hydration. Existing peer identities are retained; genuinely unresolved direct peers use a neutral loading label rather than a misleading generic conversation name.
- Added the actual last-message creation time and direct-chat read ticks to the sidebar preview. Peer read cursors are projected from conversation_read_state; one tick means sent/unread, two ticks mean read. Peer read-state Realtime events refresh the ticks, and the existing showRead privacy preference suppresses them and avoids the peer-cursor query. Group/channel rows do not claim direct-message read receipts.
- Added a fallback lookup for quiet conversations omitted when a highly active chat saturates the global latest-message batch. Empty conversations no longer display their creation date as a message-send time.
- Restored the message action sheet on a normal message tap while preserving long-press and desktop context-menu entry points. The existing action sheet continues to expose reply, copy, forward, delete where permitted and the expanded emoji picker.
- Hardened channel opening so avatar-signing failures and optional poll/pinned/count panel failures (including rejected query promises) do not block the core publication feed. Degraded optional panels are logged explicitly.
- Added targeted regression tests for list-first loading, sidebar time/read ticks, saturated preview batches, message action-sheet taps, renderer cache invalidation, channel optional-panel failures and E2E legacy-event isolation. Legacy plaintext hydration and server Realtime message projection explicitly exclude device-local E2E conversations.
- GitHub Actions passed on final code commit afd97ff41f5bcdf80ff847b026e738c0984c5d98: browser smoke tests, architecture/syntax checks, isolated bot runtime image, full unit/regression suite, Signal relay integration tests, source packaging and platform hardening. GitHub Pages deployment also succeeded. Release publication was skipped; no Cloudflare production deployment is claimed.
## 2026-12-20 — Channel administration audit

- Added `channel_admin_action_log` as an append-only, channel-scoped audit table with RLS: channel managers can read, authenticated actors can insert only as themselves, and client roles cannot update or delete records.
- Added the manager-only **Журнал действий** tab and profile-enriched audit entries.
- Recorded successful pin/unpin, post edit/delete, join-request decisions and scheduled publish/cancel operations.
- Audit failures are non-blocking: a failed log write does not turn an already successful channel mutation into a reported failure.
- Production migration `20261220070647` was applied and the migration ledger reconciled.

## 2026-12-20 — Modular channel publication cards and channel feature audit

- Extracted complete channel publication-card markup into the pure `channel-publication-renderer.js` module; the feed controller now owns lifecycle/state while the renderer owns card presentation.
- Preserved publication dates, author identity, media attachments, reaction counts and picker, comment/reply entry, pinned state and contextual actions.
- Escaped reaction emoji before inserting them into HTML attributes and text nodes; added regression coverage for hostile strings and E2E-only restrictions.
- Corrected sports emoji categorization so common symbols such as ⚽, 🏀 and 🏆 appear in the activity category.
- Reconciled production migration documentation and regression contracts with the live 216-migration ledger; the channel comment-reply migration is applied, while three unrelated migrations remain pending.
- Channel search is explicitly scoped to publications already loaded in the feed; server-wide full-text search remains a separate follow-up, not a claimed completed capability.

## 2026-12-20 — Channel Feed rendering helper extraction

- Extracted HTML escaping, reaction categorization and aggregation into a pure application helper module.
- Added direct regression tests for escaping boundaries, reaction categories and aggregation semantics.
- Kept the controller's existing rendering output and helper behavior unchanged.

## 2026-12-20 — Extract channel feed date formatters

- Moved channel post/activity date and time formatting into a pure application module, reducing DOM-controller responsibilities while preserving valid-date locale output.
- Invalid timestamps now consistently render as an em dash (or "Без даты" for day separators) instead of leaking "Invalid Date" into the interface.
- Added deterministic tests for today/yesterday, locale output, invalid strings and values that make the Date constructor throw.

## 2026-12-20 — Strict channel comment gesture input validation

- Tightened the extracted swipe-reply policy to accept only finite numeric PointerEvent coordinates and a finite positive threshold; malformed values are rejected instead of being coerced into a gesture.
- Added regression cases for null, string, array, NaN and infinite coordinates, plus invalid thresholds.
- Added the extracted policy module to the canonical module map. No UI, database, or migration behavior changed.

## 2026-12-20 — Channel feed input-policy extraction

- Moved the pure swipe-gesture and media-URL validation policies out of the 100 KB+ channel feed DOM controller into a focused application module.
- Kept the controller's existing named exports intact, so current callers and tests retain their public import contract.
- No UI, database, network, or runtime behavior change is intended; existing URL-safety and gesture regression tests remain the compatibility gate.

## 2026-12-20 — Read-receipt privacy regression coverage

- Added direct regression tests proving group and channel views never interpret one participant's cursor as a universal read receipt.
- Added an account-switch race test proving a late read-state response cannot update the newly signed-in account's message state.
- No runtime or database behavior changed; the tests lock down existing privacy and stale-async guards.

## 2026-12-20 — Signed integer storage bounds for financial operations

- Enforced PostgreSQL signed-bigint limits at the financial and channel-securities application boundaries, rejecting overflow before issuing RPC requests.
- Aligned channel-security domain issuance limits with the database's 1,000,000,000,000-unit constraint and bounded persisted minor-unit values to signed 64-bit range.
- Added coupon overflow protection and regression tests for boolean/array coercion, issuance caps and int64 overflow. No schema migration was introduced.

## 2026-12-20 — Canonical integer contracts for financial and securities amounts

- Centralized exact integer conversion in the money domain. BigInt values, safe integer numbers and canonical base-10 integer strings are accepted; hexadecimal/binary/octal notation, signs, whitespace, leading zeroes, exponent notation, decimal strings and unsafe JavaScript numbers are rejected.
- Applied the same boundary to channel-security domain objects, issuance and order placement so the UI/application/domain layers cannot silently normalize alternate numeric spellings differently.
- Added regression coverage for issuance quantities, order quantities, minor-unit prices and shared integer parsing. No database schema or production migration changes.

## 2026-12-20 — Message request bounds and channel media URL safety

- Applied the configurable repository request timeout to message insert/replay, edit, delete and reaction operations, returning typed errors instead of allowing write calls to hang indefinitely.
- Preserved idempotent offline replay through the existing sender/client-message conflict key; a timed-out request may still have reached the server, so retries continue to resolve the canonical stored message.
- Validated channel media URLs before using them in media element sources, download links, gallery tiles and the lightbox. Only HTTP(S) absolute URLs and same-origin root-relative paths are accepted; executable schemes, protocol-relative URLs, credentials and malformed inputs are rejected.
- Added regression coverage for stalled write operations and unsafe media URL schemes.
- Source and tests are committed to main. CI verification is running; no production database migration or security-setting change is required.

## 2026-12-20 — Telegram channel bridge hardening

- Corrected RIM → Telegram destination lookup: an authorized channel administrator now resolves mappings owned by the channel's current owner, rather than incorrectly searching for mappings owned by the acting administrator. Ownership transfers do not continue using stale mappings.
- Hardened the outbound claim RPC so a bridge can only claim a post belonging to its mapped channel, whose current owner still matches the bridge owner, and whose E2E mode is off.
- Split Telegram captions and message chunks by Unicode code point to avoid cutting surrogate pairs at the 1,024/3,800-character boundaries.
- Added contract tests for administrator publishing, current-owner mapping scope, cross-channel claim rejection, E2E exclusion and Unicode-safe chunking.
- These are source changes only. The bidirectional bridge migration remains pending production application and the updated Edge Function remains pending deployment. RIM → Telegram currently supports text, photos and GIF animations; video and arbitrary multi-attachment publishing are not yet supported.

## 2026-12-20 — Conversation ordering and Zlydya reply validation

- Initial conversation-list paint now uses the repository's persisted activity sort and does not await message-preview hydration. Preview hydration is background-only.
- Repository and realtime projection now share the same activity comparator. Older queued messages cannot replace a newer persisted activity timestamp, latest-message ID or preview.
- Added regression coverage for first-paint timing, stale hydration and out-of-order Realtime inserts.
- Added an isolated PostgreSQL 17 integration scenario for Zlydya's exact `Злыдя инструкция` command, reply-parent linkage, timestamp ordering, and secret/E2E exclusions. The test is wired into the security SQL workflow.
- The four unapplied migrations (bidirectional Telegram bridge, channel comment replies, monotonic activity watermark and Zlydya reply ordering) remain pending production application until their isolated SQL checks and schema-equivalence gates pass.

## 2026-12-20 — Settings navigation, channel settings and Zlydya

- Added an explicit close action to channel settings and split its controls into General, Members, Access/Roles, Moderation, Integrations and Security tabs. Role-only tabs are hidden when the current user cannot manage them.
- Nested pages opened from account settings now retain a return callback; closing a child screen restores the settings shell. The Done action clears the callback and closes settings normally.
- Chat-list repository reads persisted `conversations.last_message_at` and uses it for the first sort, so rows no longer start in creation order and jump after asynchronous hydration. The first paint is immediate; preview hydration remains in the background and cannot regress the persisted timestamp.
- Added regression coverage for channel tabs, settings return navigation, and stable initial chat ordering.
- Added the exact command `Злыдя инструкция`, which returns a Russian feature guide in a threaded reply. The guide covers implemented command families and notes permission/E2E boundaries.
- Updated Zlydya reply-parent handling so generated replies receive a timestamp at least 1 ms after the source message. The additive migration is committed but is **not yet applied to production Supabase**.

## 2026-12-19 — Chat navigation and startup reliability

- Chat focus mode now activates synchronously when a conversation is selected, before message history and presence work complete; the global «Римъ» bar no longer waits for asynchronous hydration to disappear.
- Returning from a direct chat invalidates pending navigation, resets the timeline, clears the active conversation and reply target, unbinds stale typing/read-receipt subscriptions, clears all full-screen/mobile shell classes, and routes through the canonical Chats section controller.
- Bumped the app bundle URL cache key so clients do not keep an older navigation bundle after the repair.
- Startup readiness now captures rejected app/chunk imports as well as script resource errors, and preserves the originating error instead of leaving users with generic module-not-ready fallbacks.
- Added regression coverage for immediate chat focus, complete shell close, back-to-list navigation and rejected module-import detection.

## 2026-12-19 — Channel reaction picker

- Added category navigation for faces, hearts, animals, nature, food, activities, travel and symbols while retaining the complete emoji catalog.
- Added Russian keyword aliases for common reactions so users can search by meaning, not only by the emoji character.
- Kept category and search filters composable, added live result counts, and tuned touch targets and scrolling for mobile screens.
- Added regression assertions for category controls and named search affordances.

## 2026-12-19 — Channel post forwarding\n\n- Connected the channel post action to an actual chat-target picker.\n- Sends the post text and canonical channel/post link into a selected direct chat or group; the picker clearly states that media remains on the original channel.\n- Added a targeted-send entrypoint to MessageCommandService, reusing the normal permission, send-policy and fail-closed E2E scope checks for the selected destination.\n- Exposed a narrow conversation-list and targeted-send bridge from the message command composition surface; lifecycle cleanup removes the bridge.\n- Uses UUID idempotency keys and cleans up picker listeners on completion, cancellation or channel close.\n\n## 2026-12-19 — Channel video gallery support\n\n- Extended the media viewer to play video attachments with native controls and inline playback.\n- Added a dedicated expand action for videos in posts and video previews in the media tab.\n- Mixed image/video navigation now shares one ordered viewer list; closing the viewer pauses playback.\n- Expanded controller regression coverage to include video posts.\n\n## 2026-12-19 — Channel media viewer\n\n- Added an in-feed image viewer for channel post images and the channel media gallery.\n- Added keyboard navigation (Escape, left/right arrows), previous/next controls, image captions and item counts.\n- Added responsive safe-area-aware mobile styling and reduced-motion-aware entrance animation.\n- Kept the viewer delegated through the channel root; no per-image listeners or new dependencies.\n\n# 2026-12-19 — New Year experience, reaction reliability and admin announcements

- Persist the exact selected theme in `user_settings.theme_preference`, while retaining the legacy `theme` value for compatibility with the existing database constraint. The migration is applied to the production RIM Supabase project.
- Make the locally stored theme authoritative over a stale in-memory default and restore the canonical server preference on sign-in, so New Year does not silently revert to Imperial.
- Extend the winter visual layer across finance accounts, securities, market listings, username exchange, feed posts, channels, public profiles, settings, announcement surfaces, and reaction controls.
- Add a dedicated New Year reaction category with seasonal symbols and decorations. Tapping an already active reaction now removes it; reaction updates refresh the badges in place instead of reloading the conversation.
- Keep the reaction picker open when a reaction request fails, show a visible error, and allow retry. Add regression tests for insertion, removal, database failures, picker catalog, and in-place refresh.
- Add a superadmin notification campaign center with image upload, design presets, delivery mode, earliest delivery time, per-user repeat interval and limit, and pause/resume controls. Campaign and delivery tables use RLS; login claims run as invoker under per-user policies.
- Seed one active New Year theme invitation with a one-tap “Включить новогоднюю тему” action. Each account receives its popup at most once, on its first app entry after the campaign becomes active.
- Campaign timing and repeats are evaluated when a user enters RIM; this iteration does not run a background scheduler for users who remain continuously online.

## 2026-12-19 — Chat lifecycle, voice recording and reactions

- Serialize Supabase Realtime channel teardown so reopening the same direct conversation cannot attach a new subscription while the previous channel with the same topic is still being removed.
- Remove the duplicate microphone click listener from the classic bootstrap; the composer controller is the single owner of microphone and attachment actions.
- Make voice recording cancellation race-safe across pending microphone permission prompts and the asynchronous MediaRecorder stop event. Cancelled audio is discarded and never sent.
- Add a searchable, category-based reaction picker with more than 200 emoji choices while preserving the quick-reaction row.
- Add regression tests for repeated direct-chat opens, Realtime teardown races, voice cancellation and the full emoji picker.
- Bump the relevant browser asset query keys so a new tab cannot keep using a stale cached bootstrap, stylesheet or application bundle after publication.

# 2026-12-19 — New Year festival visual polish

- Add a dedicated final CSS layer for the New Year theme, loaded after the shared UI finish sheet so its seasonal presentation is deterministic.
- Refine the midnight winter palette with pine/aurora gradients, animated multicolor garland lights, layered snowfall, warm gold accents, and coordinated chat, composer, modal and sticker surfaces.
- Improve seasonal sticker affordances and interaction feedback; retain the existing sticker-send pipeline and theme preference contract.
- Respect `prefers-reduced-motion` and keep the decoration layers pointer-transparent so they do not intercept app interactions.

# 2026-12-19 — Remove the last read-side user global fallback

- Make `ImperialFeaturesController` rely exclusively on its injected `getUser` port; `window.currentUser` remains only a write-through mirror for the remaining classic shell.
- Add a regression assertion that prevents the controller from reading the global user mirror.

# 2026-12-19 — Guard repository and message-state injection

- Add regression coverage proving ChannelFeedController cannot fall back to `window.db` or `__RIM_LEGACY_CONTEXT`.
- Add regression coverage proving message action lookup uses only injected message and conversation getters, not mirrored window caches.

# 2026-12-19 — Remove message and channel feed context fallbacks

- Inject `getConversations` into `bindMessageCommandsSurface`; remove duplicate reads from `window.messagesCache`, `window.conversations` and `window.__RIM_LEGACY_CONTEXT`.
- Resolve message actions exclusively from the injected message-state port.
- Require `ChannelFeedController` to use its repository client; remove fallback database lookup through `window.db`/`__RIM_LEGACY_CONTEXT`.
- Use the controller's owned channel state instead of falling back to `window.currentChannel` for publishing/reactions.

# 2026-12-19 — Centralize the legacy runtime context read

- Make `src/app.js` the only source module that reads `window.__RIM_LEGACY_CONTEXT`, passing it directly to the strict bridge constructor.
- Replace the remaining feature-surface direct context read for message state with the typed adapter's `getMessages()` port.
- Remove stale source comments that directed modules back to the global context object.

# 2026-12-19 — Remove shell composition fallbacks to the global legacy context

- Use the required injected Supabase client and `getUser` port for AuthFormController and ImperialFeaturesController; remove `__RIM_LEGACY_CONTEXT`/container/global fallback chains.
- Make AppBootstrapController use its injected `getUser` port exclusively instead of falling back to `window.currentUser`.
- Update regression coverage to prevent the shell composition from reintroducing direct global-context access.

# 2026-12-19 — Remove unused classic rendering helpers

- Delete the bootstrap-global `esc`, `initials`, `formatTime`, `formatDate` and `renderMentions` helpers after confirming there are no references in `src/` or `index.html`.
- Keep the message renderer, profile controller and imperial features on their own local formatting implementations; remove the duplicate global surface.

# 2026-12-19 — Remove duplicate ChatInfoController construction

- Delete the direct `ChatInfoController` instance in `src/app.js`; it was immediately superseded by `bindChatAudience`, creating duplicate stateful controllers and redundant lifecycle work.
- Make `bindChatAudience` the single owner and inject active conversation, conversation list, profile lookup, title formatting and modal presentation explicitly.
- Add lifecycle disposal for the single chat-info controller.
- Remove the now-unused classic `conversationTitle` global helper and update integration coverage.

# 2026-12-19 — Move back-to-chat navigation into the modular surface

- Make `ConversationOpenSurface` own the complete back-navigation DOM transition: invalidate pending open work, release the active timeline, remove chat focus/mobile state, and restore the sidebar.
- Replace the classic bootstrap's duplicate `backToChats` DOM implementation with a readiness-gated delegate.

# 2026-12-19 — Collapse classic bootstrap UI implementations into fail-visible trampolines

- Remove duplicate sign-in, sign-up and password-recovery network handlers from `rim-runtime-bootstrap.js`; `AuthFormController` is authoritative.
- Remove duplicate profile lookup from the bootstrap; `ProfileRepository`/`ConversationSessionSurface` owns profile batching.
- Replace classic message-key, composer sizing, reply, sticker, section-navigation and modal DOM implementations with explicit readiness-gated delegates.
- Remove classic modal HTML construction with inline `onclick` handling; `ShellModalController` owns the modal root and restores globals on disposal.
- Keep small fail-visible stubs so an unavailable modular surface produces an explicit status instead of silently running a second implementation.

# 2026-12-19 — Remove auth/profile/appearance ownership flags and duplicate queries

- Replace auth, sign-out, profile and appearance ownership-flag checks with direct function-identity delegation.
- Remove `__RIM_AUTH_FORM_OWNED`, `__RIM_SESSION_LIFECYCLE_OWNED`, `__RIM_PROFILE_OWNED` and `__RIM_APPEARANCE_OWNED` publications.
- Remove the classic profile and settings Supabase query implementations; modular `ProfileController` and `AppearancePreferencesService` are authoritative.
- Keep explicit fail-visible bootstrap fallbacks when a modular entrypoint has not yet registered.
- Update integration contracts to protect the new function-identity boundary.

# 2026-12-19 — Retire classic application initialization body

- Replace the classic `initializeApp` implementation with a readiness-gated trampoline to the modular `AppBootstrapController`.
- Remove the redundant `__RIM_APP_BOOTSTRAP_OWNED` flag and the classic profile/settings/conversation/channel hydration path.
- Make `AppBootstrapController.dispose()` invalidate future and in-flight startup work so a disposed app cannot reveal a stale session.
- Catch initial-session startup failures at the bootstrap boundary and show a user-visible error instead of leaving an unhandled rejection.
- Update regression contracts to assert lifecycle disposal rather than the retired ownership flag.

# 2026-12-19 — Remove redundant renderer ownership flags

- Make the classic bootstrap delegate to the wrapped modular `renderConversationList` and `renderMessages` entrypoints based on function ownership, without separate boolean flags.
- Remove `__RIM_CONVERSATION_LIST_RENDER_OWNED` and `__RIM_MESSAGE_LIST_RENDERER_OWNED` publications and cleanup.
- Extend integration contracts to prevent the flags from returning.

# 2026-12-19 — Remove obsolete conversation opener flags

- Delete the unused `__RIM_OPEN_CONVERSATION_OWNED` flag.
- Remove the bootstrap's dead `__RIM_MODULAR_OPEN_IMPL` branch; the wrapped public `openConversation(id)` entrypoint is now the sole handoff.

# 2026-12-19 — Remove the temporary modular conversation global

- Route the wrapped `openConversation` entrypoint directly to the injected `ConversationOpenService` closure.
- Remove the intermediate `window.__RIM_MODULAR_OPEN_IMPL` publication and lifecycle cleanup.
- Keep the existing public `openConversation(id)` UI contract while removing one mutable global integration point.

# 2026-12-19 — Remove global dependencies from conversation opening

- Inject the timeline loader, realtime subscription, mark-read action, reply cancellation, notifications, and conversation-list renderer into the open surface.
- Remove `window.loadMessages`, `window.subscribeToMessages`, `window.markConversationRead`, `window.cancelReply`, and global context lookups from the conversation-open service boundary.
- Remove the now-unneeded `windowRef`, `legacy`, and `context` dependencies from the open-service composition path.

# 2026-12-19 — Remove global conversation-list and timeline fallbacks

- Inject the modular conversation-list renderer into `ConversationOpenService` instead of looking it up on `window`/`globalThis`.
- Remove the fallback from the stable modular message timeline to the classic `window.loadMessages` function. Opening a chat now fails clearly if the modular timeline is not initialized.
- Extend open-service tests to verify the injected renderer is used.

# 2026-12-19 — Make conversation opening modular-only

- Replace the coordinator's `original`/receiver/argument forwarding contract with an explicit modular `opener(id)` contract.
- Remove the fallback from the modular conversation opener to the previous classic `openConversation` implementation; fail immediately if the modular opener is not registered.
- Update coordinator regression tests and architecture inventory to reflect the reduced compatibility surface.

# 2026-12-19 — Retire classic chat-list and message-render fallbacks

- Make `ConversationListController` the sole chat-list renderer; remove the `window.renderConversationList` fallback and inline-`onclick` ID parsing.
- Make modular conversation and message renderers authoritative in the entrypoint surface. Failed modular conversation loads now propagate instead of silently retrying through the classic loader.
- Remove 21 optional calls to bridge ports after making the runtime bridge contract strict.
- Add regression coverage proving legacy inline handlers and classic renderers are not used.

# 2026-12-19 — Tighten the runtime compatibility contract

- Make the legacy-state adapter fail fast unless the Supabase client and every state/notification port are present.
- Remove silent `getReplyTarget` and notification fallbacks; modular application code now calls required ports directly.
- Expand adapter contract tests for missing ports, invalid clients and immutable adapter shape.

# 2026-12-19 — Remove duplicate creation fallback

- Removed the redundant `rim-creation-fallback.js` runtime script and its HTML entrypoint. Feed composer open/close, draft persistence, media handling and publishing already have canonical handlers in the main Feed controller and publication in `FeedPostCommandService`.
- Confirmed the fallback's local-only Feed renderer was unreachable during normal startup because the inline Feed code registers the canonical renderer first; its fallback-create selector had no matching markup.
- Added regression tests to prevent the retired script from being reintroduced and to preserve the canonical Feed publisher wiring.

## Unreleased — исправление публикации интерфейса и ID публичного профиля — 2026-12-19

- Исправлена причина незаметных изменений: исходные ES-модули обновлялись, но собранный браузерный bundle не публиковался без отдельного release-коммита.
- Добавлено копирование полного ID профиля из публичной карточки; в интерфейсе показывается компактный идентификатор, полное значение копируется отдельной кнопкой.
- Добавлены регрессионные проверки для действия копирования ID.
- Обновлены cache-busting ключи интерфейсных CSS и браузерного bundle.

## Unreleased — Telegram-style profile, reliable direct-chat reopening and New Year skin — 2026-12-19

- Remove all pin/pinned/закреп controls from the direct-chat header by semantic matching across the complete header, covering legacy runtime variants rather than a short list of IDs.
- Rebuild the public user profile as a full-viewport vertical destination modeled on Telegram's Android profile hierarchy: colored identity cover, left-aligned avatar and identity, floating message action, information rows, biography and secondary actions.
- Add a working username-copy action while keeping public profile reads restricted to public profile columns.
- Separate the disabled call placeholder into its own bordered action island, visually distinct from conversation search and overflow.
- Treat Back to chats as a navigation boundary: invalidate pending open tokens, invalidate the conversation coordinator and detach the message timeline subscription.
- Force a fresh realtime subscription on every explicit conversation open and bind the history load to the expected conversation ID, preventing a previously active same-DM runtime from being reused.
- Publish a complete New Year application palette with midnight blue, pine green, cranberry and warm gold; seasonal garland, animated snowfall, twinkling decorations, themed profile and message surfaces, an original vector winter-night wallpaper, and an expanded seasonal sticker set.
- Expose the New Year theme during registration, bump CSS and JavaScript cache keys, and add regression tests for all five reported defects.

## Unreleased — RIM Market v1 workspace and server foundation — 2026-12-19

- Add staged PostgreSQL seller onboarding, administrator moderation, product catalogue, inventory, atomic Ledger-backed checkout, order lifecycle and verified-purchase reviews.
- Add an RPC-only marketplace repository and authenticated application service with exact integer minor-unit price validation, HTTPS-only images, bounded catalogue pagination and idempotent order requests.
- Add service, migration-contract and isolated PostgreSQL integration tests; extend the financial-ledger workflow to exercise checkout, stock, payment and order-state invariants.
- Integrate a first Finance → Exchanges → RIM Market workspace with catalogue search, seller onboarding, product draft creation, checkout, shipment/receipt transitions and administrator moderation queues.
- Migration remains in `supabase/archive/unapplied`; it is not production-applied. The frontend Pages deployment succeeded, but the live RIM database does not yet expose Market RPCs. The workspace therefore reports the backend as not activated. The workspace is an MVP: no multi-item cart, product detail pages, seller analytics, refunds, shipping-provider integration, escrow or age-verification contract.
- CI caught and exposed SQL delimiter, URL validation, account-state and RPC-type defects during implementation. After fixes, the PostgreSQL 17 financial integration workflow passed on main commit `b4914c23` (including RIM Market checkout, seller/product moderation, stock, order lifecycle, channel securities, bank deposit/loan and central-bank contract tests). Full build/regression verification remains separate.

## Unreleased — UI completion and navigation/accessibility hardening — 2026-12-19

- Add a dedicated final UI stylesheet after feature styles to normalize keyboard focus visibility, mobile safe-area padding, modal viewport bounds, settings-card overflow and channel-settings footer behavior.
- Add a visibly present but explicitly disabled call control to the direct-chat header; preserve the rightmost overflow menu and do not imply that calling is implemented.
- Bind settings controls to the exact modal instance created by the latest open operation. This prevents a queued microtask from attaching handlers to a replacement dialog and scopes duplicate IDs to the correct modal.
- Make the primary section bar a semantic navigation landmark and keep `aria-current="page"` synchronized with the selected section.
- Normalize unknown section requests to the Chats view instead of leaving every primary section hidden.
- Add regression tests for modal replacement races, primary navigation state, invalid section fallback and the call-placeholder/overflow-menu order.
- Branch audit: all 103 listed branches and 96 searchable pull requests were reviewed. PR #93 and PR #96 were not merged wholesale because their heads are substantially behind/diverged from main; see [UI finish audit](docs/UI_FINISH_AUDIT_2026-12-19.md) for the comparison and safe-integration rationale.
- The previous UI stylesheet commit passed the repository's build/verification workflow. The latest navigation/settings changes have new GitHub Actions runs pending; do not treat them as green until those runs complete.

## Unreleased — direct-chat UI, profile gestures and seasonal polish — 2026-12-19

- Rework the public user profile into a single-column, vertically scrolling surface with a centered identity header, larger avatar, stacked metadata and full-width actions; prevent horizontal overflow on Android-sized viewports.
- Bind the 520 ms long-press search gesture to free space in the direct-chat header; movement cancels the gesture, and ordinary taps on the header open the peer profile. Interactive controls remain isolated.
- Make the profile override stylesheet load last and bump CSS cache keys so mobile clients do not keep the previous layout.
- Remove the redundant information and pinned-shortcut controls from the direct-chat header. The right action rail is ordered as disabled call placeholder → conversation search → overflow menu, with overflow at the far right.
- Restyle the message action sheet as a touch-friendly bottom sheet on narrow screens, with a compact reaction grid, clear action rows and safe-area spacing.
- Keep the existing voice button under one click-handler owner and test the single-listener contract alongside profile long-press behavior.
- Add regression coverage for reaction upsert conflict keys, profile/header contracts, action-sheet semantics, voice button ownership and profile gesture timing.
- The source and CSS changes are on main. The generated browser bundle remains release-gated by the repository's explicit [release] workflow condition; a source commit alone must not be reported as a production bundle deployment.

## Unreleased — direct-chat profile and seasonal interface completion — 2026-12-19

- Convert the public peer profile from a constrained dialog into a full-viewport vertical page with a sticky back/title row, centered identity hero, scrollable profile sections and responsive actions. Public profile reads remain restricted to public profile columns.
- Keep one owner for peer-profile activation: the chat shell handles header click and keyboard activation, while the asynchronous header painter only updates identity and accessibility attributes. This prevents duplicate profile opens from bubbling click handlers.
- Move the direct-chat search action into the right header rail immediately before overflow. Remove the information action and stale pin shortcuts; keep calling explicitly disabled until calling is implemented.
- Keep the 520 ms long-press search gesture on free header space, cancel it when the pointer moves, and suppress the synthetic click after a successful long press. Short taps on the free header surface open the peer profile.
- Extend the New Year sticker shelf with a star, candy, fireworks, candle and stocking. The seasonal shelf remains hidden unless the selectable New Year theme is active; existing garland, snowfall and winter palette are retained.
- Keep the Telegram-inspired message action sheet and its reaction row, accessible action buttons, responsive bottom-sheet behavior and safe-area spacing; add regression coverage for its layout contract.
- Remove the obsolete profile-local long-press handler so profile scrolling cannot unexpectedly launch chat search.
- Update the seasonal stylesheet cache key and add tests for the full-screen profile, header action order, gesture ownership, single profile activation and holiday sticker availability.

## Unreleased — RIM Bot Runtime lifecycle and queue fairness — 2026-12-18\n\n- Drain the in-flight runtime tick during SIGINT/SIGTERM and authenticated `/admin/stop`: stop new polling, close HTTP intake, allow up to 5 seconds for HTTP connections and 10 seconds for the active tick, then dispose isolates. A timed-out claimed update is recovered after its lease expires.\n- Correct bot pagination at the end of the active-bot list: do not merge the tail and head into one poll. Process the short final page, reset the cursor, and start from the first page on the next tick to avoid duplicate work and unfair rotation.\n- Add unit coverage for pagination cursor boundaries and shutdown wiring; include `node --check bot-runtime/server.mjs` in the root `npm run verify` pipeline.\n- No bot runtime host was provisioned and no production data, migration, Edge Function or deployment was changed.\n\n## Unreleased — Zlydya command and privacy hardening — 2026-12-18

- Align the RIM group-console allowlist with the complete server-side Russian command aliases; add a regression test that compares the SQL aliases with the client parser.
- Lock group-console forms while commands are pending to prevent duplicate moderation/configuration actions; preserve each submit button's original disabled state and expose `aria-busy`.
- Reject malformed successful Edge Function response envelopes instead of returning null, primitive or array values as successful Zlydya service results.
- Add a shared server-side privacy guard for pending E2E, required E2E and secret conversations; apply it to command, moderation-content, welcome, clan, game and automation dispatchers.
- Apply `20261218154535_rim_zladen_member_stats_install_scope` to production. The active `chat_messages` trigger now calls `private.rim_zladen_track_member_message()`, which records metadata only for ordinary groups where the active Zlydia bot is a member and excludes bot-authored messages.
- Stage a cleanup-only migration to remove 8 legacy direct-conversation activity-statistics rows left by the older unscoped trigger. The cleanup is tested but not yet applied to production.
- Extend the group analytics RPC privacy check to reject secret conversations before reading group statistics.
- Harden the active `conversations_read_access` RLS policy and `rim_group_join_public` RPC so secret groups and pending/required E2E groups are neither publicly discoverable nor joinable; preserve member/creator access and group-ban enforcement.
- Add the first RIM public group catalogue slice: dedicated read-only repository, server-side searchable cards, 100-row pagination with deduplication, signed avatars, membership-aware open/join actions and integration through the existing RPC-backed group command service. Secret and pending/required E2E rows are filtered server-side and client-side.
- Replace direct table reads with the authenticated-only `rim_group_directory_list` SECURITY DEFINER projection. No new table grants were added. `authenticated` has no SELECT on `conversations`; its pre-existing `conversation_members` SELECT grant remains protected by the `is_conversation_member(conversation_id)` RLS policy. The client reads neither table directly; the RPC returns only public group fields and the caller membership bit.
- Add isolated PostgreSQL 17 RLS integration coverage for public-group visibility, secret/E2E exclusions, existing-member/creator access and RPC join rejection.
- Add Node contract coverage and a PostgreSQL 17 integration check for the shared privacy predicate.
- The 1,596-line privacy migration was fully replayed on PostgreSQL 17 and applied to production as `20261218153228_rim_zladen_e2e_scope_hardening`. The exact source is reconciled under `supabase/migrations/`; the production ledger is 210/210. It excludes Zlydia command/content/automation dispatchers and analytics from pending/required E2E and secret conversations. The activity-statistics trigger scope is now guarded in production; only legacy direct-conversation counters remain pending cleanup.

## Unreleased — live Supabase security/performance inventory — 2026-12-18

- Re-run production advisors and catalog queries against PostgreSQL 17: 191 public SECURITY DEFINER functions, 104 authenticated-executable, zero anon-executable, all with explicit search_path; 102 authenticated-callable definitions reference auth.uid(), and the remaining two are read-only catalogue functions.
- Reconcile 90 RLS-enabled/no-policy advisor findings to 73 public, 2 private and 15 rim_private relations; direct anon/authenticated table privileges are absent on those 90 relations.
- Refresh advisor counts to 23 unindexed foreign keys and 259 unused-index observations. No blanket index drops or speculative FK indexes were applied because sampled affected tables have negligible row counts.
- Keep the leaked-password protection and pg_net platform warnings open for administrator-level configuration review.

## Unreleased — production evidence reconciliation — 2026-12-18

- Synchronize README and the production-readiness tracker with the verified 208/208 migration ledger and latest applied migration `20261218113046`.
- Record the latest completed full CI evidence (1,846 unit/regression tests and 6 Signal Relay tests) separately from the newer main HEAD whose workflow is still running.
- Preserve the release NO-GO gates: two-account/device E2E acceptance, Android acceptance, Auth leaked-password protection, backup/restore rehearsal, and staging load tests.

## Unreleased — Zlydya async lifecycle hardening — 2026-12-18

- Preserve the system-bot service Result contract when Supabase Edge Function calls reject or return malformed responses; the requested action cannot be overridden by payload fields.
- Validate Zlydya avatar uploads (non-empty, at most 3 MiB, supported image MIME) and best-effort remove uploaded objects when profile updates fail.
- Prevent stale group-console requests, delayed analytics and in-flight command submissions from crossing conversation boundaries after navigation.
- Disable command-producing controls until Zlydya is confirmed as a member of the selected RIM group.
- Catch rejected UI event-handler promises and show a controlled failure notification.
- Add regression coverage for service failures, action precedence, group switching, stale analytics, membership gating and network failures. Full verification run `50293610830` passed on `986eac390abf203edacdc7e7de6b711c64ffb03f`: 1,846/1,846 unit/regression tests, 6/6 Signal Relay tests, browser smoke, syntax and Cloudflare build passed.

## Unreleased — custom bot runtime delivery hardening — 2026-12-18

- Add leased bot update claims, durable retry/backoff and dead-lettering after five failures.
- Rotate active bot workers fairly and claim runtime ownership with per-instance heartbeat leases.
- Block user-bot message capture and sends in E2E/secret conversations; bound isolate input and validate command metadata.
- Add PostgreSQL integration coverage for queue leases, retries, ACLs and privacy boundaries. Runtime host provisioning remains separate.

## Unreleased — production verification — 2026-12-18

- Reconcile the current production migration ledger and architecture map at 208/208; keep broad `db push` disabled pending the live-schema replay and equivalence gate.
- Register the applied Zlydya command-runtime, Russian-copy and analytics migrations against their exact production ledger versions; preserve exact migration parity.
- Verify production RIN v17 and E2E device-link v3/relay v4 against mainline source; record the remaining two-account and device-recovery acceptance gates.
- Fix two stale test contracts for the music API rate limiter and RIM Auto Lab JWT validation; full verification run `50293610830` passed on `986eac390abf203edacdc7e7de6b711c64ffb03f` with 1,846/1,846 unit/regression tests and 6/6 Signal Relay tests.
- Serialize Android emulator CI, extend boot timeout, and retain the Android 15 emulator smoke as a release gate until it completes.
- Record the Supabase Auth, pg_net, media-rights and financial-compliance limitations; do not mark the product production-ready solely from a successful container build.
- Harden message-forward rollback: delete confirmation must return the exact inserted message ID before cloned Storage objects are removed; zero-row deletes preserve the files and emit a rollback diagnostic.
- Restore the Zlydya group-console filter controls and restrict Russian command entry to known command roots, preventing ordinary chat text from being treated as a bot command.
- Add a Russian-first server command normalizer and shared subcommand parser for moderation, filters, clans, triggers, aliases, command permissions and supported utilities; retain legacy slash aliases.
- Add a central BEFORE INSERT reply-parent hook so supported Zlydya command responses render as replies beneath the originating user message.
- Localize the remaining purchase-command usage response so command guidance is Russian-first.
- Redesign the group picker with an explicit onboarding sequence, E2E warning, no automatic admin grant, awaited add-result handling and direct opening of the management console.
- Add an owner/admin-only group analytics RPC and console dashboard for membership, activity, moderation counts, top participants and recent actions.
- Keep unreviewed game-content migrations archived and out of production.
- Correct the chat-info XSS regression assertion to verify escaped malicious IDs cannot break out of the `data-user-id` attribute.

## Unreleased — native Android host and origin-scoped MediaStore bridge

- Add a standalone Android Gradle application wrapping the HTTPS RIM deployment.
- Replace the broad JavaScript interface with AndroidX WebMessageListener, restricted to the configured HTTPS origin and main frame.
- Add an asynchronous request/response adapter for MediaStore permission and catalog calls.
- Add Android runtime audio permission declarations, WebView navigation/SSL/mixed-content hardening and debug APK CI artifact publication.
- Keep content URIs on-device; local Android tracks are never uploaded automatically.

## Unreleased — local music library across web, PWA and Android

- Add File System Access API folder linking with persisted handles, permission revalidation, bounded rescans and playback from original files without copying audio bytes.
- Add Android MediaStore bridge source and JavaScript integration for metadata/content-URI discovery behind READ_MEDIA_AUDIO.
- Keep the ordinary file picker and copy-to-IndexedDB fallback for browsers without folder-handle support.
- Keep local source references on-device and preserve authenticated cloud playback.
- Android host registration and physical APK acceptance remain pending because this repository does not contain an Android host project.

## Unreleased — release provenance and production-readiness hardening

- Harden GitHub Release publishing so an existing release or Git tag cannot be overwritten or retargeted.
- Verify a newly published tag resolves to the commit selected by the release publisher; fail closed on an existing version.
- Add an evidence-based production-readiness tracker and reproducible read-only Supabase SECURITY DEFINER inventory.
- Record the v4.1.8-iteration.242 tag/Release metadata mismatch without rewriting the historical tag.
- This source-only hardening does not claim general-availability readiness or alter production database, Edge Functions, secrets, Auth settings or user data.
- Require every human participant to opt in before RIN can analyze shared-chat messages; require unanimous background consent for cached context and purge all conversation context on revocation. Deployed as production `rim-rin` v17 and verified byte-for-byte against `main`; two-account acceptance remains outstanding.
- Add regression coverage for unanimous RIN shared-chat consent, fail-closed membership checks and conversation-wide cache purging.
- Require an explicit `[release]` commit marker before publishing a GitHub Release; normal main pushes build and verify without publishing, while `[skip-release]` remains a hard veto.
- Harden the optional Music API CI to build the actual container, verify FFmpeg inside it and smoke-test its health endpoint; the sidecar remains undeployed and audio conversion remains disabled by default.

## 4.1.8-iteration.247 — 2026-12-17

- Added the channel securities market backend: channel-owner/admin equity and bond issuance, exact integer-unit position journal, limit-order matching and per-market price-time priority.
- Coupled each trade fill to the existing cash Ledger in one PostgreSQL transaction; buy cash and sell security units are reserved, and cancellation/expiry release the unfilled reservation.
- Added idempotent issuance and order placement, self-trade prevention, account-status checks, append-only trade/position journals and non-negative user positions.
- Added market catalogue, depth snapshot, recent trades, personal positions/orders and authenticated-only Realtime quote ticks that omit trader/account identifiers.
- Integrated the securities workspace into Exchanges with owner-channel discovery, equity/bond issue form, order book, trade tape, portfolio, order cancellation and live quote refresh.
- Added isolated PostgreSQL 17 integration coverage and Node service/migration/UI contract tests.
- Bond coupon terms are recorded, but coupon accrual, record-date snapshots, payouts and maturity redemption are not implemented.
- Migration 20261217150000 is staged in PR #95 and has not been applied to production. No real-money, custody, payment-provider or external brokerage functionality is claimed.

## 4.1.8-iteration.242 — 2026-12-17

- Completed the existing Web Push path for accepted E2E messages: the client sends only opaque message/scope references and the Edge Function validates active E2E scope and membership before sending a generic notification.
- Protected-chat notifications never include decrypted message previews, ciphertext, sender profile details or remote avatar URLs.
- Rate-limited opaque E2E notification requests per sender and conversation to prevent forged push wakeups.
- Fixed per-device unsubscribe semantics: removing one browser subscription no longer disables push on other devices; account push is disabled only when no registered endpoint remains.
- Added regression coverage for E2E push routing, generic notification privacy, and multi-device unsubscribe behavior.
- Added `docs/WEB_PUSH.md` with Dashboard/CLI VAPID setup, deployment boundaries and Android acceptance steps.
- Hardened VAPID key validation and key rotation; deduplicated concurrent subscription attempts and modal event handlers.
- Deployed the updated `rim-push` Edge Function to the production RIM Supabase project (version 10); no secrets were changed.
- No production database migration or production secret mutation was performed. `rim-push` version 10 is deployed; push delivery still requires valid VAPID secrets to be present. Secret changes take effect immediately and do not require redeployment.


## Telegram Channel Bridge and private bot — 2026-12-17

- Unified Telegram webhook is deployed as Supabase Edge Function v11; Telegram OIDC remains v12. Channel posts support text, photos, video, GIF animation, stickers, video notes, audio, voice notes, documents, live photos, polls, locations, venues and contacts. Protected content is not copied; E2E/secret RIM destinations are excluded.
- Fixed a real media-path runtime defect: the Edge Function previously referenced an undeclared MIME allowlist. The allowlist now lives in the pure media helper module, is imported explicitly, and is covered by positive/negative MIME tests. Telegram file downloads also have an 8-second timeout in addition to the streamed 20 MB byte cap.
- Private bot linking requires an existing authenticated RIM account and the same Telegram identity. It supports `/chats`, `/use N`, `/last [N]`, `/notify_on`, `/notify_off`, and `/stop`; private-bot media, edit and delete synchronization remain unimplemented.
- RIM-to-Telegram notifications are opt-in and default off. The outbox stores message references and delivery state only, excludes E2E/secret chats, clears pending work on disable/unlink, and uses a two-minute lease with stale-worker recovery. Dispatch is capped at 10 concurrent jobs, each Telegram API call times out after 8 seconds, and pg_net uses a 25-second request timeout.
- Production migration parity is 190/190. Migration `20261217101500` also hardens `/last` by excluding message-level E2E markers even if conversation metadata is stale; production confirms anon/authenticated cannot execute the history RPC and service_role can. Cron is active; its latest five dispatch requests returned HTTP 200 with zero sends and zero failures. There are currently no linked bot users, channel mappings or delivery rows, so live user/media acceptance remains outstanding.
- Main verification run `50028434355` passed 1,661/1,661 unit/regression tests, 6/6 Signal Relay integration tests, required browser smoke tests, architecture/syntax checks, Cloudflare build and release packaging. Platform-hardening run `50028434377` and Pages deployment run `50028433045` passed.

## E2E/Signal hardening — 2026-12-13

### Security and delivery
- Require verification of the exact protected conversation scope before direct, group or private-channel E2E sends; unverified scopes fail closed before Signal transport.
- Add an E2E-only offline text outbox. Pending bodies are AES-GCM encrypted in the account-scoped IndexedDB local-message store; E2E plaintext never enters the generic localStorage outbox.
- Persist scope type and epoch as encrypted local metadata so queued messages can be restored after app restart without relying on an in-memory cache.
- Bind queued delivery to the originating account, E2E-enabled state, stable client message ID and exact scope epoch. A changed account, disabled E2E scope or changed epoch prevents delivery and plaintext fallback.
- Flush the encrypted queue after browser network recovery, auth restoration and Signal Relay reconnection. Expose runtime relay-state notifications so the queue can recover even when the browser remains online.
- Show a pending-delivery state in the E2E timeline.
- Enable the client primary-device proof flag for trusted device linking. Production device-link Edge Function V2 and relay Edge Function V3 are active; primary approval keys are enrolled when a primary runtime initializes. Production inventory still has no active secondary devices, so live device-link acceptance remains outstanding.
- Offline queue scope is currently text in direct chats and private groups. Offline private-channel posts and media/voice attachments are not yet queued.

### Tests and verification
- E2E workflow: 350/350 passed, including PQ/Braid two-account relay-adapter round-trip, offline-device delivery, realtime recovery, private group/channel fan-out, secondary-device delivery, encrypted offline queue, scope metadata persistence and relay-reconnect flushing.
- Full verification at commit 2a218eab9a49ddb832c1d8e75ebe0b404fe06f0b: 1,526/1,526 tests; 6/6 relay integration tests; 3/3 Chromium smoke tests; architecture/syntax checks and browser/Cloudflare builds passed.
- Platform-hardening verification passed. Pages deployment of current main b28820d19282af3d3af4db6beae50809a4bd75c3 succeeded.
- The release publisher refused stale assets because main advanced during the build. No stale bundle was pushed; a fresh main-branch release run is required.
- No financial code, RIN runtime, production SQL migration or Supabase Edge Function was changed by this E2E client batch.

## 4.1.8-iteration.239 — 2026-12-11

### Security
- Validate Web Push navigation targets against the app origin before storing or opening them; reject protocol-relative, external, malformed and backslash-based URLs.
- Restrict notification icons to same-origin paths to avoid remote tracking requests from push payloads.
- Revalidate notification data at click time and recover from stale app-window navigation failures.
- Bind private message-search results to the account that started the request; discard responses after an account switch.
- Resolve profile avatar URLs concurrently instead of serially blocking the complete search result.
- Harden 15 non-E2E/non-financial/non-RIN SECURITY DEFINER functions against temporary-schema shadowing by putting pg_temp last in search_path.
- Add supporting indexes for 87 eligible foreign keys; leave E2E, banking/finance, RIN/MCP, wallet and ledger scopes unchanged.
- Keep the connection indicator in reconnecting state until Realtime confirms subscription after network recovery; treat unexpected channel closure as a transport failure.
- Bind asynchronous MCP token creation, rotation and management responses to the originating modal and authenticated account; revoke tokens created or rotated after the originating window is closed so undisclosed credentials do not remain active.
- Retry own-presence heartbeat after browser network recovery.
- Coalesce overlapping own-presence heartbeat triggers into one follow-up, make online-listener binding idempotent, and suppress queued retries after disposal.
- Reset the typing-event throttle when changing conversations and prevent a delayed channel-unbind completion from overwriting the connection state of a newer conversation.
- Require distinct staging-account token pools for k6 load profiles (maximum ten VUs per test account), rejecting duplicate tokens so 10,000-VU tests cannot silently become single-account stress tests.
- Add staging-only k6 REST/Realtime load suites and an Android Chrome emulator smoke workflow; neither is represented as a completed 10,000-user or physical-device test.

### Tests
- Add isolated service-worker tests for unsafe URLs, same-origin routing, remote icons, malformed payloads, stale-window recovery, focus-only windows and client-enumeration failure.
- Add Realtime typing tests for conversation-switch throttling and asynchronous unbind/bind races.

## 4.1.8-iteration.236 — 2026-12-09


## 4.1.8-iteration.242 — runtime and security hardening (2026-12-17)

### Runtime correctness
- Bind conversation projection and read-cursor mutations to the authenticated account that started the request; discard stale completions after account changes.
- Give Realtime startup and shutdown a generation token so concurrent account transitions cannot attach an obsolete subscription.
- Rebind read-receipt subscriptions when either the active conversation or authenticated account changes.
- Prevent a single peer cursor from being represented as a universal group/channel read receipt.
- Guard modular conversation opening against stale account/navigation results before post-open effects.
- Restore the mobile composer focus after keyboard or pointer send when the composer previously owned focus.
- Discard stale E2E channel startup results and wait for the selected RIN forwarding target to become active before filling the composer.
- Make Favorites tab loads account- and generation-scoped; closing the overlay restores the mobile conversation list.

### RIN and build integrity
- Acquire the RIN trigger idempotency claim before reading source-message content.
- Reject oversized RIN Edge Function request bodies with HTTP 413 before action dispatch.
- Align package/runtime/module-map iteration markers and validate the primary build cache-key convention.
- Reconcile the production migration ledger against the live Supabase migration inventory (175/175 exact versions); db_push_allowed remains false.

### Verification and known limits
- Added regression coverage for account-switch races, Realtime startup ordering, read-receipt rebinding, mobile focus, navigation cancellation, RIN forwarding, request-size limits and release marker consistency.
- GitHub Actions for the latest main commit are still running at the time of this entry; no claim of full-suite success or deployment is made here.
- Live Supabase lint still reports 101 authenticated-executable SECURITY DEFINER functions (no anon execution in the inspected set), one redundant permissive SELECT-policy pair on E2E diagnostics, and disabled leaked-password protection. These require function-by-function policy review; no blanket grant revocation was applied.

## Telegram private image history and v15 deployment — 2026-12-17

- `/last` now reads image-aware history from a service-role-only RPC. It returns canonical image paths for previews while excluding E2E and secret conversations and rows with encryption markers. Non-image attachments and stickers receive explicit placeholders.
- The private Telegram bot supports bounded image relay in both directions (JPG, PNG, WEBP, GIF up to 5 MiB). Permanent validation failures are acknowledged without webhook retry loops; transient errors remain retryable. Successfully persisted files are retained if the Telegram acknowledgement fails.
- Supabase Edge Function v15 is ACTIVE; deployed bundle SHA-256 `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`, source commit `5b98abec99ca3cab8ba6b93e5cc535ad0780f238`. Telegram OIDC remains v12.
- Production migration parity is 194/194. CI: 1,673/1,673 unit/regression tests, 6/6 Signal Relay tests, 3/3 Chromium smoke tests, PostgreSQL private-image/history integration, platform hardening, Cloudflare build and Pages deployment passed. Live linked-user acceptance remains outstanding.

- Enable RLS and revoke direct API-role access on the private E2E activation context; preserve trusted SECURITY DEFINER behavior with an isolated PostgreSQL regression test.

- Add five E2E foreign-key hot-path indexes after isolated PostgreSQL regression coverage; preserve exact 206/206 production migration parity.

- Add 13 RIN/Telegram foreign-key indexes after isolated PostgreSQL regression coverage; preserve exact 207/207 production migration parity.

## RIM Market escrow and buyer protection — 2026-12-19

- Stage Ledger-backed buyer escrow: order checkout reserves the buyer's balance instead of paying the seller immediately; seller settlement happens only after buyer receipt confirmation or an audited admin dispute decision.
- Add pre-shipment cancellation, dispute opening, seller response, append-only dispute events, admin refund/release-to-seller resolution and participant/admin UI controls.
- Keep the extension in `supabase/archive/unapplied`; require isolated PostgreSQL 17 replay and explicit production review before activation.

## Channel bond lifecycle — 2026-12-19

- Stage ACT/365 coupon schedules with fixed record dates, issuer-funded internal Ledger payments, retryable underfunded obligations, and automatic pg_cron processing when the extension is installed.
- Add maturity principal redemption, immutable bond terms, order/hold release at maturity, and a balanced securities-ledger burn of outstanding units.
- Expose holder cashflow history and admin obligation processing in the securities workspace. The migration remains under `supabase/archive/unapplied`; it is not production-applied.

## RIM Username Market — 2026-12-19

- Add a global username registry spanning profiles, channels and bot namespaces, with quarantine for pre-existing collisions and reserved platform handles.
- Add atomic user-to-user and platform-inventory username listings settled through the internal Ledger, idempotent purchases, cancellation and expiry processing.
- Add the Finance → Exchanges → Биржа имён workspace with browse, personal listings, user listing and superadmin inventory forms. The migration remains staged and is not production-applied.


## Channel UI modularization — 2026-12-20

- Extracted channel tab visibility, state normalization, accessible rendering and keyboard focus policy into the pure `channel-tab-policy` module.
- Added fail-closed handling for stale or unauthorized manager-tab state and guarded tab activation in the channel feed controller.
- Added accessible tab semantics and ArrowLeft/ArrowRight/Home/End navigation without changing the existing Supabase channel data contract.
- Added isolated unit tests for role-dependent tab visibility, invalid state normalization, rendered accessibility attributes and keyboard navigation.


- Extracted channel attachment markup into a pure media renderer with focused tests for safe URLs, escaped labels, native media controls and malformed metadata.

- Added isolated PostgreSQL 17 coverage for channel comment threading constraints, including cross-post references, self-links, longer cycles and parent deletion behavior.


## Supabase channel comment replies — production migration — 2026-12-20

- Applied the additive threaded-comment migration to the connected RIM production Supabase project as `20261220053400_rim_channel_comment_replies`.
- Verified that `channel_post_comments.reply_to_comment_id`, the reply guard function, the trigger and the partial reply index all exist after deployment.
- Renamed the repository migration file to the exact version recorded by Supabase and updated all test, workflow and module-map references to preserve migration-ledger parity.
- No existing comments were rewritten or deleted; the new reference is nullable and parent deletion detaches replies with `ON DELETE SET NULL`.


## Chat startup, feed performance and E2E transport — 2026-12-22

- Stabilize the conversation-list first paint: resolve direct-peer identity and latest-message metadata before publishing the new projection; hydrate avatars for direct chats, groups and channels together.
- Batch avatar signed-URL requests, prioritize visible sidebar/feed avatars, parallelize bounded conversation/profile/activity reads, and remove avoidable serial startup round-trips.
- Paint cached social-feed posts immediately; on cold reads, paint base posts after author/channel identity is available and enrich likes, comments, saved state and media in the background. Resolve author avatar paths before first paint.
- Paint channel content before starting the E2E incoming relay; sign channel media in bounded parallel batches.
- Remove the destructive "Перезагрузить RIM" button from module-startup failure notices while preserving the underlying error message and existing chat rows.
- Retry one transient Signal Edge Function transport failure with the identical clientMessageId; never retry application/authorization errors and never fall back to plaintext.
- Exclude device-local E2E message IDs from legacy plaintext read-state/unread writes, eliminating the observed RLS 403 for secret direct conversations.
- Extend the E2E live lab with device/prekey readiness checks, explicit distinction between Relay acceptance and receiver-side decryption, and a repaired clear-journal action.
- Cache the missing own-presence RPC condition after the first 404 so the same unavailable endpoint is not retried on every heartbeat.
- No production migration or RLS policy change was applied. A manual two-account E2E exchange and real Android WebView performance profile remain outstanding.
- Regression tests cover stable list paint, avatar batching, feed first-paint/enrichment, channel startup ordering, E2E read-state isolation, transport retry idempotency, lab readiness and startup failure notices.


## 2026-12-22 — Channel design v2

- Refined the Telegram-inspired channel header, profile, tabs, publication cards, context menus, reactions, comments, pinned items, admin surfaces, composer, media grid and media viewer.
- Added mobile safe-area handling, focus-visible states and reduced-motion rules.
- Added a stylesheet cache-key bump and design-contract tests.
- Documented the source audit and remaining visual-parity limitations in `docs/CHANNEL_DESIGN_V2.md`.
- No Telegram Android source files or artwork were copied into RIM.

## Iteration 263 — Channel directory

- Migrated the channel-directory public boundary to TypeScript with explicit repository and read-model contracts.
- Normalized subscription identifiers, validated avatar media URLs, and blocked open/click/keyboard actions for unjoined private channels.
- Added idempotent filter-control binding and disposal cleanup so a recreated controller can safely reuse existing DOM controls.

## Iteration 264 — Recovery codes and account security

- Added a TypeScript-owned recovery-service API and explicit Auth/Functions client contracts.
- Bound authenticated security operations to the captured bearer token and rejected stale results after account changes.
- Validated the exact server-generated recovery-code format and uniqueness; required explicit server confirmation for phrase saves.
- Made recovery phrase validation fail closed when WebCrypto is unavailable.


## Iteration 268 — Auth-state subscription ownership

- Migrated the core auth-state subscription helper to strict TypeScript while preserving its existing JavaScript ESM import path.
- Added explicit contracts for Supabase auth callbacks, subscription result variants and diagnostic logging.
- Normalized asynchronous unsubscribe thenables and isolated logger failures so cleanup diagnostics cannot interrupt auth startup or disposal.
- Added runtime and compile-time regression coverage for registration, idempotent cleanup and failure handling.
- Migrated the core HealthRegistry to TypeScript with explicit check/result/report contracts.
- Fixed stale disposer ownership: disposing an older same-name registration can no longer remove its replacement.
- Normalized non-finite timeout values and added runtime/type-level regression coverage.
- No database, RLS, auth payload, token, or E2E protocol changes.


## Iteration 269 — Group command service TypeScript boundary

- Migrated the group command application service to strict TypeScript with explicit Supabase, storage, user, conversation, callback and result contracts.
- Preserved group creation, membership/role changes, settings, avatar upload/cleanup, invite lifecycle, public/invite joins and ownership transfer RPC contracts.
- Narrowed malformed profile, group and settings payloads before use; malformed join identifiers now fall back to the requested group ID rather than being forwarded to navigation.
- Added a controlled missing-Supabase-client failure and runtime regression coverage for malformed response data.
- Registered the TypeScript source in the generated JavaScript ESM runtime manifest and added compile-time service API coverage.
- No SQL, RLS, E2E cryptography, or deployed infrastructure changes.

- Migrated the Zladen owner-settings controller to strict TypeScript with explicit service, browser DOM, owner-check and navigation contracts; retained the existing UI selectors and generated JavaScript ESM entrypoint.
- Narrowed owner-profile fields before DOM assignment and retained avatar preview URL revocation and file validation.

- Hardened the Imperial session projection against account-switch leakage: stale role/badge reads are discarded and the previous account's member number is cleared from the browser global.

- Migrated the Imperial Cabinet modal shell to strict TypeScript, preserving its existing feature routes and normalizing notification badge values before rendering.
- Destructive group/admin actions now fail closed when no confirmation UI is available; explicit `skipConfirm` remains the deliberate bypass for trusted call sites.


## Admin command service TypeScript boundary

- Added strict TypeScript ownership for the admin command application service, including typed identity, confirmation, campaign, notice, pagination and session-revocation inputs.
- Preserved existing JavaScript ESM entrypoint, Supabase table/RPC contracts, advertising storage behavior, result shapes and fail-closed session-revocation confirmation.
- Resolved the authenticated user and Supabase client into a validated admin context; malformed campaign IDs and profile IDs are rejected before dependent writes or RPC calls.
- Added regression coverage for malformed campaign identifiers, missing client and failed-closed session revocation.
- No database, RLS, ledger or deployed-resource changes.


## Imperial cabinet features TypeScript boundary

- Migrated the imperial bulletin, notifications, achievements and member-card controller to strict TypeScript with explicit Supabase query, user, browser and modal contracts.
- Added safe non-browser global binding, malformed row narrowing, invalid-date fallback and allowlisted bulletin moderation transitions.
- Preserved existing tables, UI selectors, delegated modal actions and JavaScript ESM compatibility.


## Calls placeholder and shell modal TypeScript boundaries

- Migrated the calls placeholder and global shell modal controllers to TypeScript with explicit page, DOM and browser-window contracts.
- Hardened modal global binding for non-browser contexts and preserved listener cleanup, nested settings restoration and previous-global ownership semantics.
- The calls page remains explicitly a placeholder; no call signaling or media transport was introduced.


## Zлыдя group console TypeScript migration

- Migrated the complete group console controller, Russian command allowlist, trigger/greeting command builders, group membership checks, E2E plaintext guard, command submission, duplicate-submit protection, stale-request guards and analytics rendering to TypeScript.
- Added explicit ports for Supabase, user identity, Zлыдя profile service, DOM and legacy window integration while preserving the existing JavaScript ESM import surface.
- Server-side authorization remains authoritative; the console does not grant the bot moderator privileges.


## Bot platform controller TypeScript migration

- Migrated the full bot-management workspace controller and project editor to TypeScript, including project-path validation, bot listing/creation, one-time token display and rotation, runtime lifecycle requests, multi-file upload, source editing, autosave, version snapshots, file navigation and stale-view guards.
- Added explicit browser/DOM and lifecycle contracts; retained server-side bot management APIs, Supabase table/RPC contracts and the isolated runtime boundary.
- Removed a duplicate bot-list refresh during workspace opening.


## TypeScript runtime ownership update — 2026-12-29

- The runtime manifest now contains 128 TypeScript-owned modules out of the 194-module inventory (66.0%).
- Newly migrated large controllers: Zлыдя group console and bot platform workspace/editor.


## Navigation pages controller TypeScript migration

- Migrated the secondary More/Tools navigation controller to TypeScript with typed page tiles, window actions and DOM section/tab contracts.
- Preserved financial workspace entries, RIN entry, navigation accessibility state, sidebar section switching and legacy action dispatch.


## Navigation pages TypeScript migration

- Migrated the More/Tools secondary navigation controller with typed page tile metadata, window actions and DOM section/tab contracts.
- Preserved financial workspace entries, RIN entry, navigation accessibility state, sidebar switching and legacy action dispatch.
- Updated runtime inventory to 129/194 modules (66.5%).


## Settings shell TypeScript migration

- Migrated the full settings modal shell to TypeScript with typed theme/language/privacy settings, browser-window action contracts and modal-scoped DOM controls.
- Preserved privacy preview toggles, all themes/languages, recovery and E2E device entries, Telegram/MCP integrations, admin-only Zлыдя settings and parent-modal restoration.
- Kept modal instance sequencing so stale microtasks cannot bind handlers to a replacement dialog.


## Settings shell migration inventory update

- Settings shell controller migrated to TypeScript; runtime ownership now 130/194 modules (67.0%).
