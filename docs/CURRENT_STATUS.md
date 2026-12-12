## Financial economy implementation — 2026-12-11 (iteration 242 working branch)

- Merged PR #87: currency creation and issuance now respect the selected currency's 0–6 fraction digits.
- Current branch fixes the bank catalogue selector so customers can browse active public banks, not only banks they own. Bank product creation now parses limits using each currency's configured precision; credit managers can access loan-product creation without receiving deposit-product permissions.
- Added bank staff assignment and bank audit views using the existing authenticated RPCs.
- Added customer deposit open/close, loan application, bank review/disbursement, installment schedule and repayment application flows.
- Added issuer-owned private virtual currencies: users can create up to 10 currencies, set 0–6 fractional digits and a supply cap, view their own currencies, and issue units to another user. Issuer checks, idempotency, supply caps and double-entry postings are server-side. SQL is staged in `supabase/staged/user-currencies-v1.sql`; it is not deployed. Added service/repository methods and disposable PostgreSQL 17 integration tests.
- The corresponding SQL is in `supabase/staged/bank-contracts-v1.sql`, outside executable migrations. It is NOT deployed. The UI will report the contract RPCs as unavailable until a CLI-generated migration passes isolated replay, production schema parity and the existing `db_push_allowed=false` gate.
- The contract implementation currently supports partial/full payment of the next scheduled installment; full early payoff/re-amortization and background daily accrual are not implemented. External cash rails, securities exchange, RCB, username market and channel monetization remain open work.
- No production database writes, E2E changes, RIN/MCP changes or real-money settlement were performed in this iteration.

## Current financial production state — 2026-12-10

- Production target: `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11.
- Migration parity: 172 applied / 172 repository versions / 172 exact matches; `db_push_allowed=false`.
- Financial domain: 28 guarded finance/bank/exchange RPCs; private ledger and banking schema are deployed.
- Live usage remains minimal: 2 currencies, 2 accounts, 0 posted transactions, 0 journal entries, 0 holds, 1 bank, 1 deposit product, no loan products or exchange orders/trades.
- Finance workspaces in Tools are split into Wallet, Currencies, Banks and Exchanges. RCB and financial analytics remain explicitly unavailable.
- External money rails, customer deposit/loan contracts, securities exchange and RCB are not implemented.
- Read-only security audit found 0 critical Supabase advisor findings. The broader warning inventory is documented in `supabase/audits/FINANCIAL_PRODUCTION_AUDIT_2026-12-10.md`.
- Finance FK index candidates are staged only; no production DB changes were made.

## Financial recipient identity — 2026-12-10

- PR #83 was merged into main as commit 96429064e0b5794a01f0c3f58db2c988578154cb.
- A typed @username is normalized and resolved through the authenticated profile repository; the immutable auth UUID is retained through explicit confirmation and passed to the existing transfer RPC.
- Confirmation displays the resolved profile and UUID. Username changes after resolution cannot redirect the submitted transfer. Direct UUID input remains supported; invalid, missing, mismatched or malformed identities fail closed.
- PR validation passed: RIM platform hardening verification, RIM build and verification, and RIM non-E2E security regression. Post-merge platform hardening passed; post-merge full build/verification is still running as of this status update.
- No financial schema, external payment rail, E2E code or RIN code was changed by this PR.

## Financial economy implementation boundary — 2026-12-10

- Production has a closed-loop virtual-currency ledger with append-only double-entry journal entries, idempotent transfers, account holds, internal currency issuance, account-scoped history, currency catalogue and private-currency limit-order execution.
- The wallet UI explicitly identifies its units as internal and states that real payments are not available. There are no deposit or withdrawal request flows, payment-provider integrations, external settlement or reconciliation.
- Bank creation, staff roles and deposit/loan product catalogues exist. Deposit and loan calculators are projections only; there are no persisted customer contracts, scheduled accrual jobs, loan origination, disbursement, repayment or bank-level financial statements.
- The private-currency order book is not the Perm securities exchange. No securities custody/settlement, issuer share registry, bonds, RCB monetary-policy engine, username marketplace, channel dividends or advertising marketplace were found in the implemented finance surface.
- Treat these as implementation gaps, not completed features. No external cash backing or guaranteed RUB/LUNA conversion is implied by internal supply or quotes.

## Platform hardening — 2026-12-10

- Production migration 20261210135537_rim_non_e2e_definer_search_path_hardening applied. Fifteen eligible non-E2E/non-financial/non-RIN SECURITY DEFINER functions now place pg_temp last in search_path; no function body, grants, or authorization behavior changed.
- Production migration 20261210135542_rim_non_e2e_fk_index_coverage applied. Supporting indexes were added for 87 eligible foreign keys. Catalog verification reports zero remaining unindexed foreign keys in the remediation scope; 16 remaining findings belong to explicitly excluded E2E, financial, RIN/MCP, wallet or ledger areas.
- Production catalog verification: 202/202 public tables have RLS enabled; no public SECURITY DEFINER function is executable by anon. The 95 authenticated SECURITY DEFINER linter findings remain under purpose-level review. A live read-only query found 62 non-E2E/non-financial/non-RIN authenticated functions: all 62 have pinned search_path and direct auth.uid() references, and zero contain dynamic EXECUTE. These are review signals, not proof of full authorization correctness; no blanket EXECUTE revocation was applied.
- Added a read-only database capacity/reliability audit query, staging-only k6 PostgREST and Realtime load suites with production project-ref hard blocks, and an Android Chrome emulator smoke workflow.
- Improved reconnect-state accuracy: offline takes precedence over stale reconnecting status, missing navigator.onLine is treated as unknown, Realtime typing-channel status updates the shared connection indicator, and own-presence heartbeats retry when browser connectivity returns.
- 10,000-user load testing has not yet been executed: production project refs are blocked by the harness and the Supabase project has zero development branches. Creating an isolated branch may incur cost and was not authorized. A production snapshot observed 8/60 DB sessions, 1 active query, 0 idle-in-transaction sessions and a 34 MB database; this is not a capacity test. The Android emulator workflow is prepared but has not been dispatched; physical-device acceptance remains outstanding.
- Leaked-password protection remains disabled at the Supabase Auth project setting and requires Dashboard-level activation. Supabase-managed default privileges owned by supabase_admin also remain outside the migration role's authority.
- Final verification passed: platform hardening run 48569206064 completed 1,411/1,411 unit and contract tests; full build run 48569206077 passed Cloudflare/browser builds, 3/3 Chromium smoke tests and 6/6 Relay integration tests. Pages deployment run 48569203506 succeeded.
- Release asset RIM_4.1.8_ITERATION_238.zip was refreshed (9,565,670 bytes; SHA-256 7e57b4740a619b66be53d1468bf301c8cbefd3e9875c0f477c88923a46919c71). The archive includes the latest functional source changes, and Pages deployment succeeded. The existing published tag ref still points to fe03da95487870b1c190d09458a5787872a933d6, while the release target_commitish and current main point to fb472045df3ef8f420ce8cc2647009576677e89f. The tag was not force-moved because rewriting an existing published tag is a separate release-history operation.

## Platform recovery follow-up — 2026-12-10

- Conversation switches now cancel both local typing-idle and peer-presence timers before the old Realtime channel is replaced. This prevents a delayed `typing=false` broadcast from being sent into a different conversation.
- Added a regression test that waits beyond the idle timeout after a channel switch and confirms the new channel receives no stale typing event. Stopping own-presence heartbeats now also cancels a coalesced retry, preventing a queued post-sign-out heartbeat.
- The read-only capacity audit now reports whether each SECURITY DEFINER function has a pinned search_path, directly references `auth.uid()`, contains dynamic EXECUTE, and belongs to the in-scope or excluded domain. Production query: all 62 in-scope authenticated SECURITY DEFINER functions have pinned search_path and auth.uid() references; zero contain dynamic EXECUTE. These are review signals, not automated authorization verdicts.
- Current production connection snapshot: 8/60 sessions, 1 active, 0 idle-in-transaction, 34 MB database. No Supabase development branches exist, so the 10,000-VU test remains blocked pending an isolated staging environment. Creating a branch may incur charges and was not authorized.

## Iteration 238 — Signal prekey maintenance and relay lifecycle — 2026-12-10

- The production read-only audit found 3 registered primary devices and no linked secondary devices. One offline primary device had no currently valid EC signed prekey or KEM last-resort prekey; its local private key material cannot be recreated server-side.
- The relay mailbox contained 13 unexpired envelopes, of which 7 were undelivered (5 ciphertext and 2 prekey bundles). The oldest undelivered envelope was created 2026-12-04 14:45 UTC. No ciphertext was read, deleted or changed.
- 300 EC one-time prekeys and 300 KEM one-time prekeys remain valid. Two of three devices have valid EC signed and KEM last-resort prekeys; two primary devices have not been seen in seven days.
- Added SDK 14.7 `rotatePreKeys()` maintenance after startup and on relay reconnection. Reconnect also runs `syncToServer()` and checks bounded one-time-prekey status.
- Bound browser visibility to the SDK's `bindSignalProtocolRelayLifecycle`: background suspends the subscription; foreground resumes it so retained messages can replay. A safe local fallback is used if the SDK lifecycle module cannot be loaded.
- Added regression coverage for startup rotation, reconnect maintenance, background suspension and foreground recovery.
- CI run 48386523601 passed: 1,379/1,379 unit/regression, 6/6 Relay integration, 3/3 Chromium smoke; architecture/syntax, browser/Cloudflare builds and release packaging passed.
- Pages deployment 48386516980 succeeded. Release `v4.1.8-iteration.238` published as `RIM_4.1.8_ITERATION_238.zip`; the accompanying `.sha256` sidecar is the checksum source of truth.
- One earlier Pages attempt failed on an OIDC token-request timeout; a subsequent default Pages deployment succeeded. No permanent Pages configuration change was required.
- No production database, relay data, key material, E2E activation flag, trust decision or Signal wire format was changed.
- Real Android and production two-account acceptance remain unverified. Secondary-device activation remains disabled.

## Iteration 237 — Signal peer-verification lifecycle hardening — 2026-12-10

- Replaced the async Promise executor in `RimSignalProtocolRuntime.verifyPeerExchange` with an explicitly observed send promise and a single-settlement state machine.
- ACK success, challenge-send failure, ACK timeout and runtime disposal now share idempotent settlement. Every terminal path clears the timeout and removes the matching pending nonce entry.
- Added bounded operational diagnostics: `failurePhase` (`send`, `ack_timeout`, `runtime_cancelled`) and a validated error class name. Raw error messages, message bodies, ciphertext, keys, tokens and nonce values are not added to telemetry.
- Added regression coverage for immediate Signal send rejection, pending-map cleanup and privacy-safe diagnostic fields.
- No Signal wire format, key derivation, trust decision, scope authorization, database schema, production data, Edge Function or secondary-device feature flag was changed.
- Verification status at commit time: pending. Iteration 236 baseline remains 1,377/1,377 unit/regression, 6/6 Relay integration and 3/3 browser smoke tests; these results do not yet cover Iteration 237.

## Iteration 236 verification and release — 2026-12-09

- Source verification: GitHub Actions run 1877 on commit 3f03f6a9670a81cc5637be8a1c31349cff56428c completed successfully.
- Results: browser smoke 3/3; unit/regression suite 1,377/1,377; Signal Relay integration 6/6; build, architecture, syntax and packaging all passed.
- GitHub Pages deployment run 1553 completed successfully on generated-assets commit 399af0192e720c364b3af02a0b16576a5ebfc33c.
- The generated-assets commit changed only assets/js/rim-app.bundle.js. Its blob hash matches the bundle in the release ZIP, so the ZIP content matches current main.
- Release archive: RIM_4.1.8_ITERATION_236.zip, 9,257,263 bytes, 1,166 files. SHA-256: 6e8fdb8cb94c331004c9f9905c665523b81eb2585249eb682630468b7ac3e717.
- MCP PostgreSQL 17 integration, financial-ledger integration and production SQL migration checks passed.
- No RIN/neural-network code was changed.

## Currency catalogue and RUB-RIM — 2026-12-09

- Added an authenticated read-only currency catalogue RPC and wired it into the wallet, transfer, reserve, issuance and bank-product currency selectors.
- Seeded RUB-RIM (Рубль RIM, ₽R) as an internal closed-loop currency. Its supply is zero, transfers are enabled, no maximum supply is configured, and no external redemption or backing is implied.
- Preserved the existing LUN ticker for Римская Луна to avoid breaking historical references. It also currently has zero supply.
- The catalogue displays active currency definitions, supply, maximum supply and enabled operations. Selectors no longer require users to type currency codes manually.
- No 1:1 exchange rate or guaranteed conversion between LUN and RUB-RIM is configured yet. Both currencies currently have trading disabled; a market requires an explicit policy change and real internal liquidity before orders can execute.
- Production migration 20261209184720_rim_currency_catalog_and_rubrim is applied. The currency catalogue RPC and RUB-RIM seed were verified against PostgreSQL.

## Platform bank review — 2026-12-09

- Added an admin-only bank directory RPC. It returns all bank statuses, including pending review, while the public directory continues to return active banks only.
- Authorization is enforced inside a SECURITY DEFINER function using app_user_roles (admin/superadmin); anon execution is revoked, authenticated execution is granted, and direct access to rim_private.banks remains denied.
- Added a bank review workflow in Tools → Finance: platform administrators can approve pending banks, pause active banks, resume paused banks, and return a bank from resolution. Closed banks are not offered a reopen action.
- The existing status-change RPC writes an immutable bank audit event. Product management remains restricted to bank owner/chair/director roles.
- Production migration 20261209184013_rim_bank_admin_directory is applied. Admin RPC grants and private-table access were checked directly.
- A repeated, idempotent application of the MCP scope migration produced a second production ledger version (20261209183741); both identical source files are tracked and the migration ledger is reconciled. No financial or message data was changed by the replay.

## MCP ordinary-message read scope — 2026-12-09

- Added a fifth independent permission, messages:read, to MCP connection creation and the MCP server contract.
- The new rim.conversations.messages tool requires an explicit scope, verifies the token owner's conversation membership, requires is_secret=false and e2e_mode=off, and excludes any message row with encryption_version or encrypted_payload set.
- The tool returns at most 50 recent plain-text messages in chronological order. It does not expose attachments, message sending, transfers, issuance or exchange order placement. Existing metadata-only connections do not gain this permission automatically.
- Added a forward-only migration to expand the MCP scope allow-list from four to five permissions. No existing token scopes or user data are changed.
- Regression tests cover scope validation, strict JSON Schema arguments, membership/privacy guards and the migration contract.
- Production migration is applied and both Edge Functions are active: rim-mcp v3 (verify_jwt=false; custom hashed bearer validation) and rim-mcp-manage v2 (verify_jwt=true). No existing MCP connection receives messages:read automatically; explicit user grant remains required.

## Financial workspace — bank product management — 2026-12-09

- Extended the existing Tools → Finance workspace with authenticated bank-owner/chair/director forms for creating deposit and loan product definitions.
- Product amounts are parsed into integer minor units with BigInt; rates are converted exactly to basis points without floating-point rounding. Invalid decimal precision and rates outside the supported range are rejected before RPC calls.
- Added product publication/pause controls. The PostgreSQL RPC remains authoritative: only permitted bank staff can change status, and a product cannot be activated until its bank is active.
- Public users continue to see only active products; authorized bank staff can see their own draft products. No direct client table writes were introduced.
- Added regression coverage for the workspace controls and exact rate parsing. Full GitHub Actions run 1877 passed, including the complete unit/regression suite.
- Explicit boundary: this is bank-product management, not deposit servicing or loan origination. No deposit contracts, loan applications, loan disbursements, interest accrual jobs, repayment schedules or interbank settlement were added in this change.
- Production Supabase schema and user data were not modified by this UI release.

## Signal SDK device identity correction — 2026-12-09

- Integrated the narrow, reviewed fix from debug/e2e-multidevice-prekey-diagnostics-20261209 rather than merging its stale branch wholesale.
- SDK 14.7.0 now receives the selected device slot as identity.deviceId; the unsupported top-level deviceId option was removed.
- Updated secondary-device, runtime-contract and two-account relay test harnesses to assert the SDK identity contract.
- Verified by full GitHub Actions run 1877: browser smoke, full unit/regression suite and Signal Relay integration all passed. This validates the SDK identity configuration in CI; real Android-device acceptance remains a separate gate.
- No production E2E schema, keys, device inventory, feature flags or relay Edge Functions were changed.

## E2E secret-chat and trusted-device server rollout — 2026-12-09

- Applied `20261209100623_rim_e2e_remove_legacy_direct_invitation_acceptance`: removed the two unused peer-acceptance SECURITY DEFINER RPCs and the empty acceptance table without CASCADE. Both membership rows are created atomically by the secret-direct-chat path; peer acceptance is no longer part of the production schema.
- Applied `20261209101443_rim_e2e_primary_device_link_proof`: deployed device-bound Ed25519 approval-key columns and V2 service_role-only device-link RPCs.
- Deployed `rim-e2e-device-link` V2 and `rim-e2e-relay` V3; both are ACTIVE with verify_jwt=true. The relay V3 includes the self-only device directory required by current mainline runtime.
- Live catalog verification confirms new columns/RPCs exist, old invitation objects are absent, authenticated cannot execute the device-link begin RPC, and service_role can.
- Production device inventory remains 3 primary devices, 0 secondary devices, and 0 pending link requests. The client device-link feature flag remains disabled until real browser/Android two-device acceptance.
- Migration/source ledger reconciled at 166/166. Broad supabase db push remains disabled pending full schema/function/RLS/policy equivalence.
- Current multi-device limitations and test boundaries: `docs/security/E2E_MULTI_DEVICE_RUNTIME_STATUS_2026-12-08.md`.

## Telegram OAuth Edge Function v9 — 2026-12-09

- Deployed telegram-auth version 9; status ACTIVE. Version 8 was superseded after source comparison found the request parser changes were absent from that artifact; version 9 was redeployed from main and verified byte-for-byte. The existing verify_jwt=false setting is unchanged because the endpoint validates Telegram's signed ID token, issuer, audience, expiry, nonce, redirect URI and PKCE exchange itself.
- Added a 16 KiB request-body cap, checks declared Content-Length when present, measures the actual UTF-8 body bytes, rejects malformed JSON and rejects null/array/non-object payloads before field processing.
- No database migration or identity/session data change was made. Regression coverage was added for body-size, JSON-shape and existing OAuth verification invariants.
- A full external Telegram OAuth round-trip was not executed as part of this deployment.

## Account security Edge Function v16 — 2026-12-09

- Deployed rim-account-security version 16 to production. Deployment returned ACTIVE; verify_jwt=false was preserved because the function validates bearer sessions internally and has unauthenticated recovery actions guarded by credential verification and rate limits.
- Deployed index.ts matches the committed GitHub source byte-for-byte (22,513 bytes). The companion recovery word dictionary was included in the deployment.
- Corrected production version 15 drift: whitespace-normalization and base64url regular expressions had been double-escaped in the deployed artifact. The current source uses canonical normalization consistently across legacy/v3 phrase hashing and seed-only enable/login/disable flows.
- Removed 24-word-only endpoint gates where the shared validator already supports both 12-word and 24-word formats. The validator remains responsible for dictionary and checksum validation.
- No account rows, recovery credentials, passwords, sessions, or user data were modified during deployment. Runtime traffic verification remains pending a non-destructive authenticated smoke test.

## Non-E2E RLS policy consolidation — 2026-12-09

- Applied production migration `20261209100558_rim_rls_policy_consolidation_non_e2e` to consolidate 13 non-E2E permissive-policy warning groups into single equivalent visibility predicates or action-specific write policies.
- The migration preserves each previous row-visibility/write predicate, keeps all restrictive `rim_seed_only_session_gate` policies, and does not alter any E2E policy, table, function, or key/relay object.
- Post-deployment catalog verification: zero duplicate permissive policy groups across the 13 target tables; 90 restrictive seed-session gates remain; all 203 public tables still have RLS enabled; 30 replacement policies are present.
- Supabase Performance Advisor multiple-permissive-policy findings decreased from 14 to 1. The sole remaining finding is the E2E diagnostics SELECT policy pair and was intentionally left untouched.
- After retiring the two legacy E2E invitation RPCs, the live catalog contains 163 public SECURITY DEFINER functions; 93 are executable by authenticated, zero by anon, and all 163 pin search_path. Function-by-function authorization review remains open; no broad EXECUTE revocation was attempted. Function-by-function authorization review remains open; no broad EXECUTE revocation was attempted.
- Unindexed foreign-key advisor count remains 120 and unused-index count is 161. These are separate workload/index-selection tasks; no bulk index creation or deletion was performed.
- Broad `supabase db push` remains blocked pending full live-schema diff and migration replay.

## Production migration parity re-audit — 2026-12-09

- Live Supabase migration inventory: 166 applied versions. Repository executable sources: 166. Exact version identifiers: 166/166. The latest applied version is `20261209101443` (`rim_e2e_primary_device_link_proof`).
- Recovered the missing feedback migration source from the production catalog: nine columns, user FK with cascade, rating/reason/excerpt bounds, `(user_id, message_id)` uniqueness, descending creation index, RLS enabled, no direct-client policies, and table privileges limited to `service_role`. The original SQL text was not present in GitHub; the recovered source is explicitly marked and covered by isolated PostgreSQL 17 integration tests.
- Corrected the RIN trigger-runtime source filename to the actual production version `20261208182236_rim_rin_trigger_runtime`. The stored production migration statement and local SQL were compared after removing SQL comments and normalizing formatting; their executable content matches.
- Reconciled the bank-directory source with the applied production definition: `rim_bank_add_member` preserves the immutable `owner` role in its ON CONFLICT update predicate. The loan-rate column is independently NOT NULL at the table level.
- Live security catalog after E2E invitation retirement: 163 SECURITY DEFINER functions; 93 executable by authenticated; zero executable by anon; all 163 have pinned search_path. The 12 bank RPCs are authenticated-only, and all five bank tables have RLS.
- Broad `supabase db push` remains blocked. Migration-history parity is not a substitute for a full schema/function/RLS equivalence review.

- Production migration ledger: 172 applied production migrations; 172 local SQL sources; 172 exact version matches; db push blocked.

## Banking directory v1 — production deployment — 2026-12-09

- Applied production migration `20261209063034_rim_banking_directory_v1` to PostgreSQL 17.11.
- Added private bank registry, bank staff memberships, deposit-product catalogue, loan-product catalogue and append-only bank audit events.
- Banks start in `pending_review`; only platform admin/superadmin may activate, pause, place into resolution or close a bank. Closed banks cannot be reopened.
- Staff roles: owner, chair, director, credit_manager, cashier, analyst and auditor. Product creation and audit access are role-gated in PostgreSQL.
- Deposit and loan product definitions use integer minor units, basis-point rates, bounded terms and explicit product states. Product activation requires an active bank.
- Production catalog verification: 5/5 bank tables have RLS; 12/12 bank RPCs are executable by authenticated; 0/12 by anon; 12/12 SECURITY DEFINER RPCs pin `search_path`.
- This release is a bank directory and product catalogue, not yet deposit/loan servicing: no user funds were moved, no contracts opened, no interest accrued, and no loans issued. No external payment rails were added.
- Browser UI integration and full CI are pending; this backend foundation is not being represented as a complete bank application.

## MCP argument-contract hardening — 2026-12-09

- The MCP endpoint now validates every `tools/call` argument object against the same JSON Schema published by `tools/list`.
- Unknown properties, missing required values, non-object payloads, coerced numeric strings/booleans, unsafe integers, out-of-range values and malformed UUIDs are rejected as `invalid_arguments` before database access.
- The validator is shared by the Deno Edge Function and Node regression tests. PostgreSQL schema, production data, scopes, token lifecycle and the six read-only tools are unchanged.
- Verification is pending the main GitHub Actions run and the dedicated MCP PostgreSQL/Deno workflow. The production Edge Function must be redeployed before this hardening is active.

## RIM MCP v1 — production deployment — 2026-12-09

- Applied production migration `20261209045346_rim_mcp_v1`. The migration creates three RLS-protected control tables and five SECURITY DEFINER helper RPCs restricted to `service_role`.
- Deployed Edge Functions: `rim-mcp` ACTIVE v1 with gateway JWT verification disabled only because the endpoint validates its own high-entropy RIM bearer token; `rim-mcp-manage` ACTIVE v1 with gateway JWT verification enabled and an additional Supabase `auth.getUser` check.
- MCP endpoint: `https://xxvcsaomkyknudoaixbs.supabase.co/functions/v1/rim-mcp`.
- Six read-only tools: own profile, ordinary conversation metadata, own virtual-currency balances, exchange markets, aggregated order book and own exchange orders.
- Per-connection scopes, SHA-256 token hashes, one-time token display, expiry (1–365 days), rotation, revocation, a maximum of ten active connections, 60 requests/minute and per-tool audit without storing arguments.
- Secret conversations and all E2E conversations are excluded. No message bodies, ciphertext, message sending, transfers, issuance or order placement are exposed.
- Production catalog: 3/3 MCP tables have RLS; 5/5 helper RPCs are executable by `service_role`; 0/5 by `authenticated` or `anon`; zero direct API-role table grants. No connection tokens, audit rows or rate buckets were seeded.
- MCP PostgreSQL 17 integration and Deno type-check passed in workflow 48231501868. Main CI passed 1,306/1,306 unit/regression tests, 2/2 Signal Relay tests, 3/3 Chromium smoke tests and release publication.
- Authentication v1 uses RIM-managed scoped bearer tokens, not a full OAuth 2.1 authorization server. OAuth authorization-code/PKCE discovery and consent remain a separate milestone.

## RIM MCP v1 — staged implementation — 2026-12-09

- Added stateless MCP JSON-RPC over HTTP POST with `initialize`, `ping`, `tools/list` and `tools/call`.
- Added six read-only tools: own profile, ordinary conversation metadata, own virtual-currency balances, exchange markets, aggregated order book and own exchange orders.
- Access is controlled by per-connection scopes: `identity:read`, `conversations:metadata:read`, `finance:read`, `exchange:read`. There are no message-body, message-send, currency-issuance, transfer or order-placement tools.
- Conversation listing explicitly excludes `is_secret=true` and `e2e_mode!='off'`; no message content or E2E ciphertext is exposed.
- Tokens are random high-entropy bearer credentials. Only SHA-256 hashes are stored; tokens are shown once, expire within 365 days, can be rotated/revoked, and each connection is limited to 10 active tokens.
- MCP calls are rate-limited to 60/minute/connection and tool invocations are audited without storing arguments or message content.
- Database tables are RLS-enabled with no anon/authenticated grants; service-role-only helper RPCs provide account/order data.
- **Deployment gate:** SQL remains in `supabase/staged/mcp-v1.sql`. Edge Functions and schema are not yet deployed. Require the dedicated PostgreSQL 17 workflow and Deno type-check before promotion.
- Authentication v1 uses RIM-managed scoped bearer tokens, not a full OAuth 2.1 authorization server. OAuth authorization-code/PKCE discovery and consent are a separate future milestone.

## Exchange v1 — production deployment — 2026-12-09

- Applied production migration `20261209043314_rim_exchange_v1` to RIM Messenger PostgreSQL 17 after isolated PostgreSQL 17 integration and full main CI passed.
- Created three tables in the non-exposed `rim_private` schema: markets, orders and append-only trades. RLS is enabled on all three.
- Created six authenticated-only RPCs: administrator market creation, market list, aggregated order book, own-order history, atomic limit-order placement/matching and owner-scoped cancellation.
- Live catalog verification: 3/3 exchange tables have RLS; 6/6 RPCs are executable by `authenticated`; 0/6 by `anon`; no direct table SELECT grants to anon/authenticated; all six SECURITY DEFINER RPCs pin `search_path`.
- Matching is serialized by market-row lock and uses price/time priority, resting-order execution price, partial fills, expiry and self-trade prevention. Bid/ask reservations and trade settlement update in the same PostgreSQL transaction.
- Every fill creates a balanced double-entry transaction across both virtual currencies. Trade records are append-only. Price is quote minor units per one whole base unit; quantity is base minor units. Quote notional rounds down; bid reservations round up.
- Production has zero markets, orders, trades or exchange ledger transactions. A superadmin must create active currencies and open a market before trading can begin.
- Only closed-loop RIM virtual currencies are supported. No real-money deposits, withdrawals, custody, payment rails or external securities.

## Financial core v1 — production deployment — 2026-12-09

- Applied production migration `20261209024610_rim_financial_core_v1` to the RIM Messenger PostgreSQL 17 project.
- Production migration ledger: 161 applied production migrations; 161 local SQL sources; 161 exact version matches; db push blocked.
- Created five tables in the non-exposed `rim_private` schema: currencies, accounts, transactions, immutable ledger entries and holds. RLS is enabled on all five.
- Created eight public RPC entry points for currency administration, wallet opening, account snapshots, bounded transaction history, peer transfers, holds and administrator issuance.
- Post-deployment catalog check: 5/5 finance tables have RLS; 8/8 finance RPCs are executable by `authenticated`; 0/8 are executable by `anon`.
- All five tables are empty. No currency, supply, account balance or transaction was seeded. A superadmin must create the initial virtual currency in the Finance workspace before users can open wallets.
- Direct table access is denied to both `anon` and `authenticated` on all five tables; `service_role` retains controlled server access. The security advisor reports 77 authenticated-executable SECURITY DEFINER functions and zero anon-executable functions; all eight finance RPCs pin `search_path` and validate `auth.uid()`.
- The system is closed-loop virtual currency only. It has no deposits, withdrawals, payment-provider integration, custody, external settlement or real-world securities.
- Isolated PostgreSQL 17 integration replay passed before deployment. A production transaction/rollback dry-run passed before applying the migration. The exact migration source and ledger are now reconciled at 161/161.
- Broad `supabase db push` remains disabled; this was a targeted additive migration, not a blanket schema push.

## Tools navigation correction — 2026-12-09

- Removed the oversized finance announcement block from the authenticated app shell; it no longer consumes the primary conversation viewport.
- Added the existing financial workspace as a normal «Финансы» tool tile in «Инструменты». Its existing server-RPC behavior and closed-loop virtual-currency boundary are unchanged.
- Decoupled the financial workspace opener from a page-level announcement DOM button. The composition surface now exposes the same authenticated workspace through the registered `window.rimOpenFinance` action, which the Tools navigation invokes.
- Removed obsolete announcement-only layout styles while retaining the financial workspace and mobile dialog styles.
- This is a navigation/presentation correction, not completion of the banking, payment, exchange, or investment roadmap. No schema, production data, or E2E code is changed.

## Production Supabase security re-audit — 2026-12-08

- Correct production target confirmed: RIM Messenger project `xxvcsaomkyknudoaixbs` (PostgreSQL 17.11). The separate project `rmfjdzlybnuxywnqhcaj` is not the Messenger database; no writes were made to either project during the initial identification check.
- Production migration ledger: 158 applied versions; repository contains 158 executable migration sources with 158 exact version matches; the new music-track guard is a timestamped candidate under `supabase/archive/unapplied/`. Latest applied version remains `20261208182236`.
- Live catalog: 197 public tables, all with RLS enabled. 61 tables have no policies and no `anon`/`authenticated` table grants, so they are default-deny. Do not add blanket policies to these internal tables.
- Live public function inventory: 134 `SECURITY DEFINER` functions; 69 executable by `authenticated`, 0 executable by `anon` or `PUBLIC`. All 69 authenticated-executable functions are owned by `postgres`, have explicit function-level `search_path` settings and reference `auth.uid()`. Five use `row_security=off`; they remain subject to semantic review, not blanket revocation.
- New finding: `supabase_admin` default ACLs in `public` and `graphql_public` still grant future tables, sequences and functions to `anon`/`authenticated`. The table defaults include PostgreSQL 17 `TRUNCATE`, `TRIGGER`, `REFERENCES` and `MAINTAIN`. There are currently zero public objects owned by `supabase_admin`; this is a future-object exposure, not evidence that existing RIM tables are presently open.
- The production SQL executor is `postgres`, not a superuser and not a member of `supabase_admin`. It cannot alter that role's default privileges. A transactional, role-guarded manual remediation script and PostgreSQL 17 integration fixture have been added. The script revokes global default function execution from `PUBLIC`, revokes API-role defaults in `public` and `graphql_public`, and preserves `service_role` defaults.
- Production default ACLs were not changed. The remediation script has not been run. Until an authorized role applies it, create application objects through the existing `postgres`-owned migration workflow, whose defaults are already hardened.
- The audit SQL now reports both exposed schemas, global default function ACLs, and whether the inspection role can administer `supabase_admin`.

## Music-track privacy, Storage and playback boundary — 2026-12-09

- Production target: Messenger project `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11. The `music-library` bucket is private and `storage.objects` RLS is enabled. The live snapshot contains 4 music tracks, 4 objects in that bucket, and 0 rows in `music_track_access`; no current conversation-scoped shares were found.
- PR #78 merged the staged Storage policy correction as `632465c8ae8e95e19e18a3ed382161f84e86f5a8`. PR #80 merged the client runtime correction as `88b3c36406ba7eea4d8b7c56d7423cb8ffa483d1`.
- The staged migration adds the permissive `music_files_shared_track_read` policy and restrictive secret/E2E scope guard. It also introduces the authenticated `rim_music_shared_tracks_ready()` rollout gate. The client keeps owner-only cloud discovery until this RPC exists and returns true; it then queries visible tracks through RLS.
- Remote playback now downloads the selected object with the current user's JWT immediately before playback. The previous one-hour signed-URL creation path has been removed. Cloud statistics updates are skipped for tracks owned by other users.
- PostgreSQL 17 security SQL integration [run 48227924434](https://github.com/dikijkot965-cpu/Rim/actions/runs/48227924434) passed, including the exact staged migration fixture, secret/E2E read/write denials, direct-user and ordinary-group access, and the readiness RPC privilege/behavior checks.
- Main build [run 48227924482](https://github.com/dikijkot965-cpu/Rim/actions/runs/48227924482) passed 1,290/1,290 unit/regression tests, 2/2 Signal Relay tests, Chromium smoke tests, architecture/syntax checks, browser and Cloudflare builds, and source packaging. GitHub Pages deployment [run 48227923290](https://github.com/dikijkot965-cpu/Rim/actions/runs/48227923290) succeeded.
- Release [v4.1.8-iteration.234](https://github.com/dikijkot965-cpu/Rim/releases/tag/v4.1.8-iteration.234) targets generated-assets commit `179fd0acaf635cedded8c818c40f7690cd614b76`. Archive `RIM_4.1.8_ITERATION_234.zip` is 9,130,315 bytes; GitHub reports SHA-256 `d577115ecf5a52699dbf864c4b9a3741a4df9698318f9eba799292e5be281d4c`; the 94-byte checksum sidecar is published.
- The E2E/secret-scope migration remains under `supabase/archive/unapplied/`; it is not an executable migration and has not been applied to production. Production migration ledger/source parity is now 159/159 after the separate financial-core deployment. Production Storage policies and user data were not changed by this music work.
- Downloading bytes into a browser is not reversible: membership revocation blocks subsequent authorized downloads after the migration is deployed, but cannot recall bytes already delivered or stop a file already playing. End-to-end recipient acceptance still requires applying the candidate in a controlled environment and testing grant, playback, revocation and subsequent download denial with two real accounts.
- Detailed evidence and rollout requirements: [Music-track E2E access guard](security/MUSIC_TRACK_E2E_ACCESS_GUARD_2026-12-08.md).

# RIM current status

## RIN integration and runtime repair — 2026-12-08

- Production inspection found a concrete backend gap: the RIN foundation migration had created the settings, chat, bot, consent and quota tables, but the deployed Edge Function also called seven trigger/worker RPCs that did not exist in production. Consequently, shared-chat trigger processing and the internal Edge-to-Worker token path could not complete reliably.
- Added and applied production migration `20261208182236_rim_rin_trigger_runtime`. It creates the short-lived worker-token registry and trigger-claim ledger, plus the missing RPCs for token issuance/consumption, access checks, claim fencing, guarded context retrieval, completion and failure release. The production ledger is now 158/158; db push remains blocked.
- Internal token RPCs and trigger RPCs are executable by `service_role` only. Worker capabilities are SHA-256-hashed at rest, bound to one user, limited to 240 seconds by the Edge Function caller, and allow only the prepare/complete pair.
- The database access helper rejects secret conversations, every E2E mode other than `off`, missing actor/bot membership, inactive bot identity, and any shared conversation where even one non-RIN participant lacks read, write and trigger consent. The user's own installed direct RIN chat is the sole consent-flow exception.
- Context retrieval revalidates the current claim and unanimous consent before selecting message bodies. It returns at most 20 recent plaintext messages and rejects rows carrying encryption metadata. Completion repeats the access/lease check before inserting a RIN reply. Revocation or lease expiry during generation therefore prevents the reply from being committed.
- The RIM bridge sends only a message ID to the Edge Function; the Edge Function, not the browser, checks the trigger word and reads message text only after server-side consent validation. Ordinary chats require a standalone Unicode-aware `РИН` or `RIN` word mention; the dedicated direct RIN chat responds to each user message.
- Deployed Supabase Edge Function `rim-rin` version 2 (ACTIVE) with corrected Unicode word-boundary matching.
- Repaired the RIM integration in `main`: RIN now opens in a fixed, full-viewport overlay rather than being appended beside the Tools grid; the iframe reference and message listener are established before navigation; session handoff uses the already authenticated RIM Supabase session. The embedded auth gate hides the standalone RIM ID login path and waits for RIM session handoff. Standalone RIN login remains a separate RIM ID flow.
- Fixed the chat-list opener registration race by retrying the wrapper while the application bundle loads. Added a mobile history drawer in RIN. Updated the RIM bridge asset cache key so browsers do not keep the previous bridge.
- Added regression tests for full-screen launch, session handoff, chat opener registration, Unicode trigger matching, consent-before-body-read ordering, E2E ciphertext exclusion, and service-role-only RPC grants.
- Production database migration 158/158 is applied; Supabase Edge Function `rim-rin` version 3 is ACTIVE; Cloudflare Worker `rin-ai` version 12 runs at 100% traffic with RIN 0.2.3. RIN CI passed (run 48133310531), RIM full build/verification passed (run 48133687246), and the latest GitHub Pages deployment passed (run 48133685907).
- A rollback-only production SQL integration test passed for unanimous consent, no claim without consent, revocation blocking context and completion, encrypted-message exclusion, exactly-once reply insertion, and scoped two-use Worker tokens. All temporary writes were rolled back; follow-up counts confirmed zero residual test conversations, messages, jobs or tokens.
- Public Worker health reports RIN 0.2.3 and the standalone PKCE start endpoint returns the correct RIM Pages callback. Embedded HTML is server-rendered with the RIM ID button hidden and `no-store` headers; CI tests verify that response and parse the complete browser script.
- A real authenticated Android/RIM account acceptance and final session handoff under the user's account have not been performed in this engineering session. Do not treat source, database, endpoint or CI checks as proof of that final user-session acceptance.
- RIN's existing browser/server chat storage and personalization remain separate from RIM message history. RIN does not ingest conversations automatically: only a user-enabled ordinary chat can trigger it, and shared chats require unanimous participant consent. Secret/E2E conversations remain excluded.
- Architecture decision: [ADR-0002 — server-authoritative RIN trigger processing](adr/ADR-0002-rin-trigger-processing.md).

## Financial economy foundation — 2026-12-08

- Added exact integer minor-unit arithmetic, balanced double-entry journal construction, account normal-side balance calculation, spendable-balance checks, hold lifecycle rules, capped issuer-only currency issuance and exact FX quote calculations as pure domain modules.
- Financial UI amount input now converts major-unit decimals using each account's `fraction_digits` and formats balances with BigInt-safe grouping; it no longer sends decimal strings into minor-unit RPC parameters or converts large balances through JavaScript `Number`.
- Added regression coverage for decimal parsing, BigInt arithmetic, half-even rational rounding, per-currency balancing, transfer fees and JSON-safe serialization.
- Added the financial architecture baseline and ADR-0001. The economy is initially closed-loop and virtual; no real-money funding, cash-out, payment rails or real securities are implemented.
- Existing Zladen points wallet/ledger remains separate and unchanged.
- RIN/model orchestration is excluded from this workstream.
- Added a bounded, read-only `rim_finance_my_transactions` RPC to the staged SQL baseline. It derives signed per-currency activity only from ledger entries attached to the authenticated user's own accounts and clamps the requested page size to 1–100.
- Wired the history through the Supabase repository and application service into the wallet workspace; the UI displays the latest 50 operations with date, type, status and signed amount.
- Added service/repository tests, a Tools navigation interaction test and a static SQL contract suite covering RLS, account scoping, grants, bounded history, double-entry and issuance constraints.
- Added a dedicated PostgreSQL 17 GitHub Actions workflow. The staged migration and ledger integration fixture passed on an isolated disposable database, including sender/recipient history isolation and bounded-history assertions. This does not constitute a production deployment or live-Supabase schema comparison.
- No production Supabase schema or user data was changed. The staged financial SQL remains unapplied; persistent financial tables/RPCs still require isolated PostgreSQL replay, live-schema comparison, security review and migration approval before deployment.
- Last fully successful main build: commit `4ac2c9fa`, run `48081529469` — 1,222/1,222 unit/regression tests, 2/2 Signal Relay integration tests, 3/3 Chromium smoke tests, project check across 144 modules, syntax check across 507 JavaScript files, and release publication all passed. A later RIN-only test commit `4ac9daf` triggered a cancelled build before full verification.

## E2E runtime and encrypted media implementation — merged to main

PR #73 was squash-merged into `main` as commit `1d79fd2d3c776c3ac50dc5a5f682a7d425507e2d`. Main CI passed 1,192/1,192 unit/regression tests and 2/2 Signal Relay integration tests; the Pages deployment completed successfully.

The merged implementation extends RIM-native secondary-device transfer and authenticated AES-256-GCM encryption for images and voice recordings. Media keys and descriptors travel inside Signal-encrypted messages; Storage contains opaque ciphertext under the dedicated E2E object namespace. Direct and group text use Signal. Group delivery remains pairwise fan-out, not native Sender Key group messaging. The local group-state adapter preserves the SDK v14.7 metadata contract, but the SDK group-session manager remains disabled until RIM's relay implements the complete `groupServer` capability.

The implementation also adds account/device-bound transfer-vault checks, expiry cleanup, strict media descriptor/path validation, and member-scoped reads for encrypted Storage objects. SQL migration snapshots remain under `supabase/archive/unapplied/`; they are not part of the deployable migration set and have not been applied to production. The production schema is unchanged. Both `e2eDeviceLinkPrimaryProofEnabled` and `e2eEncryptedMediaStorageEnabled` remain false by default: secondary-device linking and E2E media uploads stay blocked until their matching SQL/Edge Function protections are deployed and verified.

Remaining production gates: reconcile and review the staged SQL against the production migration ledger; deploy SQL and matching Edge Functions in order; complete real two-device Android/browser acceptance across restart, offline/reconnect and revocation; verify media access after membership changes; and perform a production two-account acceptance. Historical message/media history is not transferred, old plaintext history is not retroactively encrypted, and unsupported document/poll/channel-media paths remain fail-closed.

## Latest engineering update — 2026-12-07

- Audited main HEAD: `30ff7a481c9359bdc352af36ec8942163a1edab7`; source verification commit: `f74b9d05042dc1482e2bd6248098fab23ccb58a1`. Application release remains `4.1.8-iteration.210`.
- Main build and verification run [47846115359](https://github.com/dikijkot965-cpu/Rim/actions/runs/47846115359) passed: 1,164/1,164 unit/regression tests, 2/2 Signal relay tests, 3/3 Chromium browser smoke tests, 480 JavaScript files syntax-checked, 135 mapped source modules and 24 legacy scripts checked. Pages deployment [47846357519](https://github.com/dikijkot965-cpu/Rim/actions/runs/47846357519) succeeded.
- Remote repository inventory: 73 branches (72 compared with main), 68 pull requests at the audit snapshot (none open before audit PR #69), 1,128 commits in default-branch history, 20 tags, and 10 latest releases inspected. Latest release tag: `v4.1.8-iteration.210`. Detailed branch dispositions and evidence: [Engineering audit 2026-12-07](ENGINEERING_AUDIT_2026-12-07.md).
- Production Supabase revalidation: 156 migrations installed; exact match against the repository ledger (156/156, zero missing or extra versions). Latest production migration is `20261206085934`. Both staged E2E SQL files also replayed successfully inside an explicit transaction against the live schema and were rolled back; a follow-up catalog check confirmed no staged triggers or data changes persisted. `supabase db push` remains blocked pending a separate reviewed deployment.
- Current E2E pending-group snapshot: 2 private groups, 27 legacy plaintext messages and 1 plaintext reaction. None has an encryption version or encrypted payload; each group currently has one member. The merged quarantine migration preserves these rows, blocks new plaintext writes and keeps activation blocked until reconciliation; it does not encrypt the old history.
- Current secret-direct invitation snapshot: 4 required-E2E conversations without acceptance rows, 0 messages in those conversations, and 11 unexpired pair-scoped relay envelopes (5 undelivered). Cancellation/decline must remain blocked until the envelopes are safely reconciled.
- Primary-device proof and RIM-native secondary-device transfer/runtime are implemented in main (PR #73 and its follow-up hardening). The client can select slots 2–5 only after local non-exportable approval-key binding, a matching active server-directory entry, and imported Signal identity; per-device local stores are account/slot isolated. This supersedes the older primary-device-only audit statement. Production remains disabled: live `rim-e2e-device-link` is v1 and `rim-e2e-relay` is v2; the production schema has no per-device approval-key columns; the live catalog has 3 active registered primary devices across 3 accounts, 0 secondary slots and 0 link requests. The feature flag remains off. Real Android/browser two-device acceptance and a complete device-revocation lifecycle are still outstanding.
- Updated source/production evidence: [E2E multi-device runtime status — 2026-12-08](security/E2E_MULTI_DEVICE_RUNTIME_STATUS_2026-12-08.md). The older `security/E2E_MULTI_DEVICE_AUDIT_2026-12-07.md` is a historical pre-PR #73 snapshot.
- Supabase security advisor currently reports leaked-password protection disabled, 69 authenticated-executable SECURITY DEFINER functions, 14 multiple-permissive-policy warnings, 96 unindexed foreign keys, 53 RLS-enabled tables without policies and 136 unused indexes. These require semantic/query-plan review rather than bulk automated changes.
- Critical RLS finding: `private.rim_e2e_activation_context` has RLS disabled and no policies. A direct catalog check found no anon schema usage/table grants and no authenticated table grants (authenticated does have schema USAGE). This is still a defense-in-depth gap; do not blindly enable RLS without reviewing the transaction-context access path and defining the intended policy.
- Fifteen staged SQL files remain under `supabase/archive/unapplied/`. They are not production migrations and must not be applied as a batch. The PostgreSQL security integration workflow [47839837897](https://github.com/dikijkot965-cpu/Rim/actions/runs/47839837897) passed in isolated CI; this does not mean those migrations were deployed.
- Live group-privacy check: `rim_group_update_settings()` can currently toggle `is_private` on pending/required E2E groups; public-group discovery exposes metadata, while message RLS still requires membership and the public-join RPC rejects pending/required scopes. The merged staged database privacy invariant blocks the visibility downgrade; it is not yet deployed.
- PR #70 (`security/e2e-pending-history-quarantine-20261207`) merged as `25cee918bdb0e1a60613b6f352c1d9caa84b4e09`. PostgreSQL 17 security SQL integration passed (run 47854693207); full build/regression checks passed (run 47854693237: 1,164/1,164 tests, 2/2 Signal relay tests, Playwright smoke, architecture/syntax checks and packaging). Post-merge main verification passed (run 47855225144); Pages deployment passed (run 47855224074). Release `v4.1.8-iteration.210` was refreshed with `RIM_4.1.8_ITERATION_210.zip` and its SHA-256 sidecar. The SQL remains under `supabase/archive/unapplied/` and has not been applied to production.
- PR #69 added the audit report and refreshed `RIM_MODULE_MAP.json` verification metadata. PR #70 added the E2E quarantine and privacy invariant tests. No production DDL, row data, Edge Function or Storage configuration was changed.

## Current release baseline

- Current source baseline: 4.1.8 — Iteration 232 (post-release security hardening). Source verification commit `c0eaf321d4535bfdb40f0a585df9ea4ab1cfa577`; generated browser bundle publication commit `71c1ccebbbd0f1c1bc1e68d900277cc5ce1a1574`. Main verification [48144112915](https://github.com/dikijkot965-cpu/Rim/actions/runs/48144112915) passed: 1,272/1,272 unit/regression tests, 2/2 Signal Relay integration tests, 3/3 Chromium smoke tests, architecture/syntax checks, browser and Cloudflare builds, SDK verification and source packaging. Security SQL integration [48143983769](https://github.com/dikijkot965-cpu/Rim/actions/runs/48143983769) passed, including music privacy and primary-device-proof migration fixtures; financial ledger integration [48143983677](https://github.com/dikijkot965-cpu/Rim/actions/runs/48143983677) passed. GitHub Pages deployment [48144111956](https://github.com/dikijkot965-cpu/Rim/actions/runs/48144111956) succeeded. Release `v4.1.8-iteration.232` targets generated commit `71c1ccebbbd0f1c1bc1e68d900277cc5ce1a1574`; refreshed source archive size 9,114,898 bytes with SHA-256 sidecar. No new version tag was created.
- PR #39 (2026-12-06): partial E2E group delivery is explicitly reported with accepted/failed recipient counts; the local message is marked partial and the sender is warned against blind resend. Regression coverage confirms zero plaintext inserts.
- PR #42: Signal sent-sync transcripts are decoded into the original RIM payload on linked devices; only sync content authenticated as the active local account is accepted. Stable logical IDs make per-member group fan-out copies converge on one local history row.
- PR #43: direct E2E sends now return the same stable logical ID used by local history; the original Signal transport ID is retained separately for diagnostics.
- Latest PR CI: 1,039/1,039 unit/regression tests, 2/2 Signal relay integration tests and 2/2 browser smoke tests passed. This is PR-head verification; post-merge main rebuild/deployment has not yet been verified.
- E2E group architecture: RIM currently fans out one pairwise Signal message per group member; SDK 14.7.0 reconciles each recipient's active device set. RIM's managed Sender Key group API is not yet wired to its Supabase group authority. This is encrypted pairwise fan-out, not native Sender Key group messaging.
- Production database guard `private.rim_guard_encrypted_message_write()` rejects `chat_messages` writes to `e2e_mode='required'` conversations unless the row has the expected encrypted payload/version and an empty plaintext body.
- Production migration ledger: 158 applied production migrations; 158 local SQL sources; 158 exact version matches; db push blocked.
- Iteration 216: production migration `20261205062828_rim_iteration_216_group_role_mutation_serialization` also serializes member-role changes with ownership and membership mutations, locks the target row, and rejects null/unsupported roles.
- Iteration 215: production migration `20261205062548_rim_iteration_215_group_membership_serialization` serializes owner transfer, member removal and self-leave by locking the parent group before rechecking current authority and target membership. This closes a TOCTOU race between concurrent ownership transfers and membership removal.
- Iterations 213–214: production migrations now reject membership deletion from E2E-required private groups and private channels until an atomic device-aware key-rotation workflow is implemented. Guards are database-level `BEFORE DELETE` triggers, so they cover RPCs and indirect membership-sync paths.
- Iteration 212: production migration `20261205055739_rim_iteration_212_anon_grant_revoke` applied. Current catalog verification: `anon` has 0 table grant rows and 0 sequence usage grants in `public` (previously 532 grant rows / 23 sequence grants). Authenticated and service-role grants were left unchanged.
- Six owner-managed `anon` default-ACL records remain across tables, sequences and function EXECUTE defaults for `postgres` and `supabase_admin`. The migration executor lacks permission to alter these owner-managed defaults; the attempted transaction rolled back and existing-object revocation was applied separately. Future default privileges remain unresolved.
- Iteration 211: production migration `20261205055458_rim_iteration_211_production_rpc_hardening` applied successfully. Six RPC definitions were replaced; live catalog verification confirms SECURITY DEFINER and pinned empty search_path remain intact. Migration ledger reconciled: 128 applied versions / 128 local SQL files.
- Iteration 210: staged SQL hardens `rim_channel_join_invite()` (idempotent, serialized usage counter, active-ban guard), `rim_group_join_invite()` and `rim_group_add_member()` (Zladen ban and E2E pending/required guards), and `app_record_spam_event()` (4 KiB metadata bound plus serialized 60/minute per-user rate limit). A production single-pass rewrite of `rim_admin_analytics_timeseries()` also preserves its response contract while aggregating each source table once. The RPC definitions were promoted into the Iteration 211 production migration; the Iteration 210 archive files remain as historical proposal snapshots.
- Iteration 209: production read-only catalog inspection found anonymous grants on 76 public tables and 23 sequences, while all 188 public tables have RLS and no anon/public policies were found. Iteration 212 removed current anon table/sequence grants. Default ACL changes for postgres/supabase_admin were not applied because the migration executor lacks owner privileges. Regression tests cover the production RPC migration.
- Iteration 208: DisposableScope cleanup fix and regression tests passed CI (944/944 unit/regression, 2/2 Signal relay, 2/2 Playwright smoke); Cloudflare Workers and Pages deployments succeeded.
- Presence heartbeat hardening is implemented in application code and as a staged, unapplied SQL change under `supabase/archive/unapplied/`, but the migration has NOT been applied to production.
- OwnPresenceController uses `rim_touch_own_presence()` when installed; the RPC derives the account from `auth.uid()` and writes the database timestamp.
- Until production receives the migration, only missing-function errors trigger a temporary compatibility heartbeat; all other RPC errors fail without fallback. Remove this fallback after migration rollout.
- Voice and own-presence auth-state listeners are now lifecycle-bound and unsubscribe during disposal; pending voice-button refresh timers are cancelled.
- Seven application/composition auth-state listeners now unsubscribe with the root lifecycle.
- Zladen group picker uses delegated DOM actions; group IDs are no longer interpolated into inline JavaScript.
- Block-list modal click delegation is single-bound and removed during settings-surface disposal.
- Profile modal listeners are rebound safely and released during disposal; temporary avatar preview object URLs are revoked, and disposed controllers reject new open/save actions.
- Legacy message action and forward-target dialogs use escaped data attributes and a lifecycle-bound delegated event handler instead of inline JavaScript.
- Direct client UPDATE permission for `profiles.last_seen_at` is revoked by the new pending migration.
- Iteration 211 performed a narrowly scoped production schema migration. Keep `db push` disabled until full live-schema diff, replay, grants, trigger and RLS equivalence checks pass.
- Read-only Supabase audit (2026-12-06): 156 applied migration versions with exact source parity; leaked-password protection remains disabled; 69 authenticated-executable SECURITY DEFINER functions; 14 multiple-permissive-policy warnings; 96 unindexed foreign-key warnings. Zero anon-executable SECURITY DEFINER functions, zero missing pinned search_path values, 88 restrictive seed-only policies, and zero client-role grants on 53 RLS-enabled tables without policies. Detailed historical audit: `docs/SUPABASE_READ_ONLY_AUDIT_2026-12-05.md`; current RPC review: `docs/security/RPC_AUDIT_2026-12-06.md`.
- Iteration 206 completed CI verification: 928/928 unit/regression tests, 2/2 Signal relay integration tests, syntax/architecture checks, Cloudflare build and browser smoke checks.
- Iteration 207 verification passed: 942/942 unit/regression tests, 2/2 Signal relay integration tests, 133 mapped source modules and 428 JavaScript files syntax-checked.
- Build workflow passed pinned Playwright browser smoke tests, Cloudflare build, generated bundle publication, ZIP packaging and GitHub release. Pages deployment also passed.

## RIM current status — Iteration 206 (2026-12-04)

- Profile, member-card, and imperial-feature modals use delegated DOM actions instead of inline JavaScript handlers. Registration numbers are escaped before rendering.
- Message action-sheet message IDs are escaped before insertion into every `data-message-id` attribute; message rows and media slots are located by dataset comparison rather than dynamic CSS selectors.
- Member display-name avatar glyphs are escaped before insertion into the modal template.
- Profile, member-card, imperial, notification settings, block-list, report, admin, forward, and pinned-message controls use delegated DOM actions instead of inline JavaScript.
- Message rows and media placeholders are found through fixed selectors and exact dataset comparisons, not dynamic CSS selector interpolation.
- Regression coverage includes hostile IDs, display names, registration numbers, action dispatch, and CSS-selector injection cases.
- Latest completed verification: 928/928 unit/regression tests and 2/2 Signal relay integration tests passed; build/package workflow passed, including Cloudflare output and browser smoke checks.
- No SQL migration, production Supabase mutation, Signal SDK update, or E2E wire-protocol change.
- See [RELEASE_NOTES_2026-12-04_ITERATION_206.md](../RELEASE_NOTES_2026-12-04_ITERATION_206.md).

## RIM current status — Iteration 205 (2026-12-04)

- Registration requests are bounded by a timeout; rejected requests and post-creation bootstrap failures are reported distinctly.
- Recovery phrase and one-time recovery-code fields are cleared after successful redemption.
- Sign-out clears the legacy current-user bridge as well as window.currentUser.
- Telegram provider-denied callbacks consume pending PKCE state and verifier data.
- The local E2E identity vault validates required key material and cryptographically verifies stored signed prekeys before reuse.
- Runtime logger, public API, ready-event and visible build versions are checked against package metadata.
- Bootstrap failure notices are rendered as text nodes with DOM-created controls; error text is no longer interpolated into innerHTML.
- No production SQL or Signal wire-protocol change is included.
- See [RELEASE_NOTES_2026-12-04_ITERATION_205.md](../RELEASE_NOTES_2026-12-04_ITERATION_205.md).

## Previous RIM status — Iteration 204 (2026-12-04)

- Release iteration is derived from package metadata in the release workflow; missing or ambiguous release notes block publication.
- Source ZIP packaging excludes local Cloudflare secrets and Wrangler/Worker state, then audits the finished archive before release publication.
- Feed composer cancellation preserves draft text/topic and removes stale local-file placeholders; attachment count is enforced at selection time.
- Group/channel command services preserve successful server mutations when optional UI refresh callbacks fail; refresh failures are logged separately.
- E2E local identity vault rejects incomplete or internally inconsistent stored identity/prekey records rather than silently reusing them.
- Email registration now has a bounded network timeout, catches rejected requests, distinguishes account creation from app-bootstrap failure, and preserves the email-confirmation status.
- No production SQL, authentication protocol, Signal message format, or E2E cryptographic behavior changed in this iteration.
- See [RELEASE_NOTES_2026-12-04_ITERATION_204.md](../RELEASE_NOTES_2026-12-04_ITERATION_204.md).

## RIM current status — Iteration 203 (2026-12-04)

- Signal relay subscriptions now receive metadata-only wakeups instead of ciphertext rows.
- Every ciphertext delivery is retrieved through the authenticated Edge Function, which validates the exact active/registered/enabled device slot.
- Wakeups arriving during a mailbox pull trigger a follow-up pull, closing the snapshot race.
- Unit regression coverage includes wakeup filtering, retry, duplicate suppression and in-flight wakeup handling.
- Production SQL migration is pending application after the new client bundle deploys; E2E remains fail-closed and is not activated.
- The current implementation is not yet a 10k-device scale acceptance; realtime load tests and device-specific metadata isolation remain required.

# RIM current status — Iteration 202 (2026-12-04)

- E2E identity vault uses cross-tab first-writer-wins persistence; simultaneous account initialization cannot replace another tab's identity.
- One-time prekey claim is a single IndexedDB readwrite transaction, so overlapping consumers cannot both receive the same private prekey.
- IndexedDB open failures recover cleanly after blocked/error events; late blocked connections are closed.
- Added two concurrency regression tests. GitHub Actions passed: 856/856 unit and regression tests, 2/2 required Chromium smoke tests; 413 JavaScript files passed syntax checking and 132 mapped modules passed architecture checks.
- Cloudflare build, public-output boundary audit, ZIP integrity and GitHub release publication passed. Release: `v4.1.8-iteration.202`.
- No SQL migration, production Supabase mutation, Signal SDK update or wire-format change.

# RIM current status — Iteration 201 (2026-12-03)

## Iteration 201 — CI and package integrity

- Main build workflow now installs pinned Playwright/Chromium and runs the checked-in browser smoke tests in required mode.
- Package manifest, lockfile root metadata and direct dependency declarations are checked for consistency.
- Signal Protocol SDK remains pinned to 14.7.0.
- Version metadata is synchronized to 4.1.8-iteration.201.
- No SQL or production configuration changes were made.
- Verification status: pending the GitHub Actions run for this commit. Do not infer success before checking its jobs.
- Browser smoke is not Android-device acceptance or live two-account production E2E.

## Unresolved critical work

- Production migration ledger: 156 applied production migrations; 156 local SQL sources; 156 exact version matches; db push blocked.
- E2E relay scope guard: production migration `20261206072828_rim_e2e_relay_enabled_scope_guard` restricts prekey fetches, relay envelopes, and peer identity/device lookup to secret direct chats or private groups/channels in `pending`/`required` E2E mode. Relay inserts serialize with scope activation and member-removal locks. SQL was compiled against the production schema in a rolled-back transaction before application; the live catalog confirms the migration is applied.
- E2E activation RPC: migration `20261206074102_rim_e2e_activation_null_scope_type_guard` now rejects a NULL scope type with SQLSTATE `22023`; a rollback-safe authenticated-context test confirmed the corrected behavior.
- Signal SDK local storage uses at-rest encryption in both configured backends: OPFS SQLite with `encryptionAtRest: true`, and the IndexedDB fallback's record cipher. The encryption key is held in same-origin IndexedDB/co-located storage, so this is not protection against same-origin XSS or a copy of the complete browser profile. Separate device-bound/external key custody is not implemented or claimed.
- Voice audio and secret-channel media are not fully E2E protected; current fail-closed restrictions must remain.
- No 10,000-user capacity claim is established; staged load testing is outstanding.
- Production Supabase policies, SECURITY DEFINER functions, Storage and privileged RPCs still require a complete current-state review.

## Historical status snapshots

## Iteration 196 — startup and creation-flow rebuild

- Concurrent auth-state and explicit sign-in calls share one AppBootstrapController promise; INITIAL_SESSION enters the same initialization path.
- Group/channel creation is one UI surface and one application command contract. Public/private/secret modes map to existing atomic RPCs; secret maps to private + E2E required.
- Removed separate group/channel creation UI, prompt-based ComposeChatService.newGroup and obsolete legacy create handlers.
- FeedPostCommandService is the sole feed_posts insert owner. Removed local-only fallback, inline insert/media writer and channel-to-home-feed cross-post UI/write path.
- No SQL migration is included. Historical cross-post SQL remains immutable migration history.
- Detailed audit: docs/ENGINEERING_AUDIT_2026-11-30_ITERATION_196.md.

# RIM current status — Iteration 195 post-release hardening (2026-11-30)

Date: 2026-11-30. Current package: `4.1.8-iteration.196`; this handoff records post-release fixes committed to `main`.

## Iteration 191 changes

- Feed older-page queries now sign media URLs consistently with the initial page.
- Pagination has an explicit server-backed cursor separate from local E2E history; stale responses are rejected by channel ID, request epoch, and state identity.
- Added regression tests for signed media URLs on older pages and channel-switch pagination races.
- Project checks now validate unique SQL migration versions and all SQL fixture paths referenced by tests.
- Applied production migration `20261130050850_rim_iteration_191_rls_initplan_optimization`. Three policies now evaluate `(select auth.uid())`; the Supabase Advisor `auth_rls_initplan` warnings fell from 3 to 0.
- Supabase production migration history: 127 applied versions. Repository has 73 executable migration files; all 73 match production versions exactly, with no duplicate or unregistered local versions. Fifty-four applied historical migrations still have no local SQL source. Four ambiguous snapshots were moved to `supabase/archive/unmapped/`; two non-deployable snapshots remain under `supabase/archive/unapplied/`. **Do not run `supabase db push` until the 54 missing historical SQL sources are recovered and schema equivalence is verified.**
- Security Advisor: 53 RLS-enabled no-policy tables (checked as internal/deny-by-default), 67 authenticated-callable SECURITY DEFINER functions (preliminary actor-guard scan found no obvious omissions), and leaked-password protection disabled.
- Performance Advisor: 97 unindexed foreign keys, 143 unused indexes, 39 multiple-permissive-policy findings. Only the three InitPlan findings were changed; other items require workload-aware review.
- Final CI: 840 unit/regression tests passed, 0 failed; 2 relay integration tests passed. SDK 14.7.0, browser stores, architecture, syntax, Cloudflare build, and public-output boundary checks passed.
- Playwright/browser E2E was skipped because `@playwright/test` is absent from the runner. No real Android or production two-account E2E acceptance is claimed.
- GitHub Pages deployment and source packaging succeeded. Main generated-bundle commit: `250925c047b156a3f8362c9bde26c4ebf0f1cead`.

## Iteration 195 — profile data validation

- Applied production migration `20261130053932_rim_iteration_195_profile_data_constraints`.
- Database constraints now enforce `bio <= 500` characters and six-digit hex `name_color`; both constraints are validated.
- Updated `ProfileController` to enforce the existing database `display_name <= 40` limit instead of allowing 48.
- Invalid color and overlong display-name input are rejected before database writes.

## Iteration 193 — presence privacy

- Production migration `20261130053215_rim_iteration_193_presence_privacy_enforcement` installs a SECURITY INVOKER trigger that clears `profiles.last_seen_at` whenever `show_online=false`.
- Transactional smoke test confirmed a forced heartbeat update is rewritten to NULL and rolled back. Current production aggregate: zero opted-out profiles with a non-null last-seen timestamp.

## Iteration 194 — profile column privileges

- Production migration `20261130053545_rim_iteration_194_profile_column_privileges` removes broad `anon`/`authenticated` table grants on `profiles`.
- Authenticated retains SELECT, can INSERT only `id, username, display_name`, and can UPDATE only user-editable columns. A new own-row INSERT policy supports the existing profile bootstrap fallback.
- Verified `authenticated` cannot update `id`, `member_number`, or `created_at`, and cannot explicitly insert `member_number`. `anon` SELECT is denied.

## Iteration 192 security fix

- Production `public.user_reports` had two permissive INSERT policies. The legacy `reports_create_own` ORed with the stricter `user_reports_insert_own`, bypassing the self-report target restriction.
- Dropped the legacy policy through migration `20261130052235_rim_iteration_192_user_report_self_target_guard`.
- Verified the remaining INSERT policy requires the reporter to equal `auth.uid()` and forbids `reported_user_id = auth.uid()`.
- Supabase Advisor multiple-permissive-policy findings decreased from 39 to 38.
- Added `tests/user-reports-rls-migration.test.js`.

## Earlier post-release fixes

- Feed attachment rollback deletes only metadata for storage paths created by the current failed upload; previous attachments are preserved.
- Feed cleanup checks both thrown exceptions and returned Supabase/Storage errors.
- Recovery-code login synchronizes `window.currentUser` and the legacy lexical runtime through `__RIM_SET_CURRENT_USER`.
- CI consumes the committed lockfile without regenerating it.

## Historical Iteration 187 baseline

Date: 2026-11-29. The codebase retains the modular architecture introduced from iteration.97 onward; archived legacy scripts are not loaded as standalone script tags. Main branch contains Iteration 186 and Iteration 187. Iteration 186 was merged as `510a55a290106e53cd8c3ed47b8ba10316d7441c`; its GitHub Actions verification, source packaging, and GitHub Pages deployment completed successfully. Iteration 187 core/build changes are committed directly to `main`; see the latest GitHub Actions run before treating its checks as complete.

## Iteration 187 — core and build reliability

- **EventBus async failure isolation:** subscribers still execute synchronously and do not block publishers. If a subscriber returns a Promise/thenable, its rejection is observed and sent to the configured error reporter rather than becoming an unhandled rejection.
- **Once listener re-entrancy:** one-shot listeners are removed before callback invocation, so recursive/re-entrant emit cannot invoke them twice.
- **Subscription cleanup:** unsubscribe is idempotent; stale unsubscribe callbacks cannot delete a newer bucket for the same event; `clear(type)` and `dispose()` remove AbortSignal listeners.
- **Fail-closed production build:** missing esbuild is a hard build error. The build no longer silently treats a source-only fallback or stale generated bundle as an acceptable production artifact.
- **Explicit browser-test semantics:** Playwright absence is logged as SKIP by the optional runner; `npm run test:e2e:required` fails if Playwright is missing.
- **Repository pagination:** conversation, channel membership and owned-channel lists are loaded in bounded pages with deterministic ordering instead of a single capped response.

## Iteration 186 — UI reliability

- Chat composer text is cleared only after a different conversation successfully commits.
- Create menu and feed composer/publish actions use document-level capture-phase delegation.
- Mobile viewport controller tracks `visualViewport.height` and `offsetTop`, and disposes listeners/CSS variables.
- Local audio files are written to IndexedDB before cloud synchronization; persistent storage is requested where available and upload progress is shown.
- These changes are in main. The automated tests do not replace acceptance on the user's actual Android device.

## Verification boundaries

- Iteration 186: GitHub Actions verification passed; unit/regression suite 777/777; relay adapter tests 2/2; Cloudflare build and Pages deployment passed.
- Iteration 187: GitHub Actions passed; unit/regression suite 783/783; relay adapter tests 2/2; Signal SDK/browser-store checks, architecture/syntax checks, Cloudflare build and ZIP integrity passed. GitHub Pages deployment completed successfully.
- In-memory relay tests do **not** prove live Supabase two-account delivery.
- A Playwright SKIP is not a browser E2E pass.
- A successful Pages deployment does not prove all real-device UI interactions.

## Data, migrations and security

- Iteration 186/187 add no SQL migrations and no Edge Function changes.
- No Signal SDK version, key material, relay protocol, protected-scope policy or ciphertext path was changed.
- Music files are stored locally before cloud upload. Browser persistent storage remains best-effort and does not survive deliberate clearing of site data or origin changes.
- The production build must fail if the required bundler is absent. Do not copy stale generated assets as a substitute for a fresh build.

## Known work still open

1. **Create post/group/channel:** user reports that the buttons do nothing. Delegated handlers were added in Iteration 186, but the complete Android click → handler → form → command → Supabase RPC → returned ID → refresh/open path still needs reproduction and confirmation. Do not claim final closure without the user confirming successful creation.
2. **Profile birth date visibility:** inspect profile read projections and privacy settings before changing RLS or exposing data.
3. **Search:** verify public-group discovery against real RLS; add signed avatar URLs and per-account query history with navigation.
4. **LiteWriter:** improve section/chapter navigation without redesigning or replacing the existing editor.
5. **Offline:** cache previously opened non-E2E history for read-only access. Keep E2E ciphertext/device-local state separate; do not queue protected plaintext.
6. **Music:** add playlists, repeat/next queue behavior, then evaluate background playback separately.
7. **Voice messages:** finish recording, upload, playback-speed controls, transcription and delivery-state handling.
8. **QAuth + R2:** design RIM OAuth 2.1/OIDC with PKCE, scoped tokens, refresh rotation and revocation; keep R2 credentials in Cloudflare Worker Secrets.
9. **Architecture:** continue decomposing large application controllers, remove stale global entrypoints only after call-site and regression analysis, and keep the module map/version/test counts synchronized.

## Platform constraints

- Local music can play offline while its audio file remains in browser storage.
- A web app may continue audio while backgrounded depending on browser/OS support, but a service worker cannot guarantee continuous playback after the browser process is force-closed.
- Offline chat access is feasible for already-cached history; sending requires a safe queue policy and explicit treatment of E2E scopes.
- QAuth is an authorization server; it is not a storage provider. R2 is a separate object-storage backend.

## Next engineering priorities

1. Finish automated and real-device acceptance for Iteration 186 create/menu, composer and viewport paths.
2. Run full Iteration 187 Actions and package the exact main commit.
3. Audit EventBus call sites for async subscriber assumptions.
4. Extend bounded, deterministic pagination to message history and channel-feed reads; current iteration covers conversation and channel membership lists.
5. Split the feed controller into query/publish/interactions without changing its external contract.
6. Improve typed contracts and tests around Supabase repositories and RPC boundaries.
- Feed internal-table hardening: production migration `20261206083958_rim_feed_internal_table_select_revoke` removes authenticated SELECT grants from `rim_feed_moderation_queue` and `rim_feed_ranking_config`; `service_role` access remains intact. Live catalog verification passed.

- RLS cleanup: migrations `20261206084325`, `20261206084413`, and `20261206084432` remove 18 redundant permissive policies while retaining restrictive seed-only gates and distinct visibility rules. Supabase duplicate-permissive-policy warnings fell from 35 to 14.
- RLS closed-table verification: all 53 tables with RLS enabled and no policies have zero SELECT/INSERT/UPDATE/DELETE grants to `anon` or `authenticated`; service-role access remains service-scoped.

- E2E secret group creation: migration `20261206085142_rim_e2e_group_creation_device_readiness_guard` rejects activation unless every initial member has an active, enabled, registered `OPEN-E2EE-SP1` device. Compatible device rows are locked during activation; ordinary groups are unchanged.
- RLS follow-up: removed a redundant `user_achievements_read` SELECT policy already subsumed by `user_achievements_read_all`; admin write policy and restrictive seed gate remain. The linter warning remains because the admin `FOR ALL` policy also covers SELECT.
- Auth security follow-up: Supabase reports leaked-password protection disabled; this is a dashboard Auth setting and was not changed through the available database connector. Review and enable in Auth password security settings.

- FK index hardening: migration `20261206085934_rim_fk_supporting_indexes_high_value` adds full indexes for E2E relay sender/target device composite FKs and feed poll option/poll FK. Supabase unindexed-FK warnings fell from 97 to 96; the additional relay indexes also cover cascade lookups that the advisor did not flag.

## Additional database and branch audit

- A new read-only SQL diagnostic `supabase/diagnostics/rim_unindexed_fk_audit.sql` inventories uncovered foreign keys by table size and scan counters. It does not create indexes; each proposal still requires workload and query-plan review.
- The 69 authenticated-executable public SECURITY DEFINER functions all referenced `auth.uid()` and had a pinned search_path in the live catalog check. This does not replace function-by-function authorization review.
- The private E2E activation-context table remains RLS-disabled, with no direct SELECT grants for anon/authenticated. Its access path is through owner-controlled SECURITY DEFINER functions. This is still a defense-in-depth issue and is not silently changed in production.
- Older Telegram, E2E scope, group-creation, security and quality branches were inspected. The identified code/tests are already present on main or are older/weaker than main; old migration snapshots were not merged.


## E2E device-link canonical encoding — 2026-12-07

- PR #71 merged as `7844f4d58f3f587529daadebbce24a5a8a9a1a57`.
- Browser client and authenticated Edge Function now reject non-canonical Base64URL encodings by decode/re-encode comparison. The SDK identity-key decoder remains separate to preserve its existing representation.
- The staged primary-device proof migration adds canonical-encoding CHECK constraints to primary-device and pending secondary-device approval public keys.
- Regression tests cover alternate strings that decode to identical bytes, including the stored primary and pending secondary approval keys.
- PR CI passed: 1,166/1,166 unit/regression tests, 2/2 Signal relay tests, browser smoke, architecture/syntax checks and PostgreSQL security integration.
- The updated primary-device proof migration was replayed against the live PostgreSQL 17 schema in an explicit transaction and rolled back. No production schema, rows, Edge Functions or migration ledger were changed; the migration remains staged and the feature flag remains off.

## Financial domain expansion — 2026-12-08

- Added bounded overdraft semantics to financial accounts. An overdraft now requires an explicit positive minor-unit limit; spending cannot exceed that limit. The previous boolean-only flag allowed an unbounded negative balance.
- Added pure deposit-product validation and deterministic simple/daily interest accrual using BigInt minor units and half-even rounding.
- Added loan-product validation, annuity and equal-principal repayment schedules, UTC month-end date clamping, and explicit repayment allocation order (fees → penalties → interest → principal). Unapplied overpayment is returned, never silently discarded.
- Added a deterministic limit-order matcher with price-time priority, partial fills, resting-order execution price, expiry filtering, duplicate/order-side/market/currency checks, future-order rejection, and self-trade prevention.
- The pure domain matcher remains a deterministic reference implementation. The later production PostgreSQL RPC `rim_exchange_place_limit_order` now reserves internal balances, matches price-time orders, supports partial fills, posts double-entry virtual-currency settlement and persists order/trade state atomically. This is a closed-loop currency exchange, not a securities custody/settlement system.
- Scope remains a closed-loop virtual economy. No external deposits, withdrawals, real payment provider, or production database changes were introduced.
- Local focused verification: Node.js v22.16.0, 21/21 tests passed across the new banking, order-book and overdraft test files. GitHub Actions PR run #1565 passed: 1246/1246 full unit/regression tests, 2/2 Signal Relay integration tests, browser and Cloudflare builds, architecture/syntax checks, browser smoke tests and source packaging. Deployment was skipped because this is a PR.


## Financial core implementation — 2026-12-08 (superseded by production rollout 2026-12-09/10)

- PR #76 merged into main as `0c6dc461`; deterministic banking products, capped overdraft and limit-order matching are part of main.
- The RPC-only financial application service and Supabase repository adapter use fail-closed user checks and exact decimal-string amount serialization.
- The staged ledger proposal was promoted into executable production migrations: `20261209024610_rim_financial_core_v1`, `20261209043314_rim_exchange_v1`, `20261209063034_rim_banking_directory_v1`, `20261209184013_rim_bank_admin_directory`, and `20261209184720_rim_currency_catalog_and_rubrim`.
- Correct production target is `xxvcsaomkyknudoaixbs`; `rmfjdzlybnuxywnqhcaj` is the separate Studio/render-queue project. Production is PostgreSQL 17.11.
- Live inventory and repository ledger now report 172 applied/source migrations with 172 exact version matches. `db_push_allowed` remains false pending full schema diff, local migration replay, and function/RLS/policy equivalence checks.
- The financial schema, 28 RPCs, private tables, two currencies, two accounts and one active bank are present in production. Current live balances/journals remain empty; see `supabase/audits/FINANCIAL_PRODUCTION_AUDIT_2026-12-10.md`.
- No external cash rails or real-money deposits/withdrawals are implemented.


## Iteration 231 release verification — 2026-12-08

- Main commit `93b2ce04e08f0f132775c9770b083ef372d61764` passed GitHub Actions run `48117040582`: 1,257/1,257 unit/regression tests, 2/2 Signal Relay integration tests, browser smoke, architecture/syntax checks, browser and Cloudflare builds, source packaging and release publication.
- The build marker is advanced to `4.1.8-iteration.231` consistently across package metadata, lockfile, runtime, HTML asset cache keys, `BUILD_INFO.txt` and module map.
- Financial SQL remains staged outside executable migrations pending isolated PostgreSQL 17 replay and security review. No production financial DDL or data changes were applied.


## Iteration 232 — financial workspace UI (historical snapshot; backend rollout superseded the old status)
- Added authenticated-app entry point and interactive wallet workspace.
- Wired account reads, wallet opening, user-to-user virtual-unit transfers, 24-hour balance holds, and admin-only currency creation to the RPC-backed application service.
- The panel reports backend/RPC availability rather than simulating success.
- Amount entry converts major-unit decimals using each account's `fraction_digits`; displayed balances use BigInt-safe minor-unit formatting. `tests/financial-surface-money.test.js` covers precision beyond `Number.MAX_SAFE_INTEGER`.
- The old statement that production had zero finance RPCs/tables is obsolete. Production now has 28 financial, exchange and bank RPCs, plus the private ledger/currency/exchange/bank tables. The historical staging snapshot is retained only for provenance; canonical source is the corresponding file under `supabase/migrations/`.
- No real-money payments, external deposits/withdrawals or external settlement are available.


## Finance workspaces navigation — 2026-12-10

- Split the existing finance overlay into independent Wallet, Currencies, Banks and Exchanges workspaces without changing their underlying RPC services or database contracts.
- Added direct Tools entry points for those four existing workspaces. RCB and financial analytics are shown as unavailable, non-interactive entries rather than fake actions.
- Removed the RIN entry from Tools; RIN remains outside this RIM finance delivery scope.
- This is a UI navigation and separation change only. It does not claim that external payments, customer deposit/loan contracts, securities trading, RCB or financial analytics are implemented.


## Finance workspace navigation hardening — 2026-12-10

- Corrected the wallet/currency pane DOM boundary so the second currency pane (owner/admin controls) is a sibling, not a hidden descendant of the wallet pane.
- Added a strict allow-list for programmatic pane selection before constructing selectors.
- Added regression contracts for pane hierarchy and pane allow-listing.
- No database or financial journal data changed.


## Deposit contract immutability hardening — 2026-12-12

- Deposit contracts now snapshot the annual rate, term, day-count basis, compounding mode, early-withdrawal permission and penalty at opening.
- Maturity settlement uses the accepted contract snapshot rather than the mutable public product catalogue, preventing retroactive changes to customer terms.
- Added a disposable PostgreSQL integration scenario that edits the source product after deposit opening and then verifies settlement still succeeds under the original accepted terms.
- The staged SQL and tests are committed to the open finance PR branch. Required GitHub Actions validation is running; no production migration, production database write or deployment is claimed.

- Loan applications now snapshot the offered rate, term, repayment method, origination fee and late-fee limits. Loan contracts retain the accepted values; schedule generation and repayments use those snapshots instead of mutable catalogue values.
- Added PostgreSQL integration coverage that edits a loan product after application and verifies that approval and repayment retain the original terms. Validation for these latest commits has not yet been observed; no production migration or deployment is claimed.


## Deposit maturity boundary correction — 2026-12-12

- Replaced calendar-date subtraction in deposit settlement with complete elapsed 24-hour periods, capped at the contract's stored maturity instant.
- Added a PostgreSQL integration case for a one-day deposit opened one second before midnight; closing after midnight but before the exact maturity instant must fail and leave the contract active.
- Added a static contract assertion and documented the maturity semantics. Latest CI for this change is pending; the staged SQL remains outside executable migrations and no production deployment is claimed.

- Corrected deposit settlement journal construction for 0% rates and rounded-to-zero interest: no zero-amount journal rows are inserted. Added disposable PostgreSQL coverage for opening and closing a 0% deposit after returning the matured principal.
- The current follow-up package also covers exact 24-hour maturity boundaries across midnight. CI is being rerun against the latest branch head.

- Banking idempotency is now checked before mutable catalogue availability: retries of a previously accepted deposit opening or loan application still resolve after the bank pauses the product. Disposable PostgreSQL tests exercise both pause/retry/reactivate sequences.
- Finance migration generation now refreshes an existing CLI-generated migration from the current staged SQL on every run, then replays the full local migration history before committing. This closes a stale-generated-migration gap in the previous workflow.

- Deposit-open idempotent retries now return the contract's actual current state; retrying the opening command after closure reports `closed` rather than incorrectly reporting `active`. Added PostgreSQL coverage for the closed-contract replay.
- Duplicate deposit-opening and loan-application commands now repeat the idempotency lookup after acquiring the product-row lock, so concurrent retries observe the committed original result before mutable availability checks. Bank active-state checks are protected by a share lock.


### Banking follow-up — early payoff proposal (2026-12-12)

Added staged borrower payoff quote and early settlement RPCs. The payoff amount is computed server-side from outstanding principal, contractually due interest and overdue fees; future scheduled interest is waived. Settlement is atomic, hold-aware, journal-balanced, audited and idempotent. PostgreSQL integration coverage verifies quote reconciliation, waived future interest, final paid state and replay. This remains a staged SQL proposal until full migration generation/replay and production schema parity gates pass.

Early payoff is permitted only when the bank's accepted product terms allow it. That permission is snapshotted on the loan application and final contract, so later catalogue edits cannot change an existing borrower's rights.

Future interest waived by early payoff is recorded on each installment and displayed separately in the loan schedule; it is not misrepresented as cash paid. The quote is informational and the server recomputes the settlement amount while holding the relevant locks.


## Finance iteration 242 — validation and audit update (2026-12-12)

- Corrected private virtual-currency ledger account ownership: issuer funding accounts use `owner_type='issuer'`, not `central_bank`. This preserves the distinction between private issuers and the Roman Central Bank in ledger queries and institutional reporting.
- Added static SQL contract assertions and a disposable PostgreSQL lifecycle assertion proving that a private issuer receives exactly an issuer-owned account and no central-bank account for the private currency.
- Verified on commit `1ff554704d22038da25b3c852366134cd1e2c1dc`: financial-ledger PostgreSQL integration, SQL security integration, non-E2E security regression, platform hardening, and full build/package verification all passed. Browser smoke, architecture/syntax checks, unit/regression suite, and Signal relay integration also passed.
- The separate full-history migration-generation workflow failed during `supabase start` / local `db reset`, before it reached the new finance SQL. The first historical migration (`20261031195853_rim_privacy_and_locales_v2.sql`) alters `public.profiles`, but a clean local database has no baseline migration creating that pre-existing production table. The live production project confirms `public.profiles` exists; this is a missing historical baseline/replayability issue, not a finance SQL failure.
- No production migration, schema write, external payment integration, or deployment was performed. `db_push_allowed=false` remains in force. Do not promote staged banking SQL until the initial schema baseline is reconstructed and the complete migration history replays cleanly.
\n## Finance continuation — production ACL and migration-baseline audit (2026-12-12)\n\n- Re-queried the live PostgreSQL catalog read-only. All 13 private finance/bank/exchange tables have RLS enabled; anon/authenticated have no direct table privileges. The 28 public finance/exchange/bank RPCs are authenticated-only SECURITY DEFINER endpoints with pinned search_path values.\n- Current production ledger snapshot: 2 currencies, 2 accounts, 0 journal entries, 0 posted transactions and 0 holds. The four bank contract/application/installment tables from staged banking SQL are not present in production.\n- Supabase critical issues: 0. Warning inventory still includes leaked-password protection disabled, 95 authenticated-executable public SECURITY DEFINER functions application-wide, and one duplicate permissive SELECT policy on E2E diagnostics. The latter is unrelated to finance and was not changed.\n- A catalog comparison of all 2026-12-12 production public tables against CREATE TABLE statements retained in the applied migration ledger found 64 pre-migration baseline candidates and 138 tables created by tracked migrations. The earliest tracked migrations already alter six pre-existing public tables: profiles, user_settings, user_reports, conversations, chat_messages and chat_message_attachments. Other referenced tables in those early migration files are created by tracked migrations.\n- Added read-only diagnostic supabase/diagnostics/rim_migration_baseline_audit.sql to reproduce this classification and list early migration dependencies. It performs no DDL/DML and must not be used as a substitute for a reviewed schema baseline.\n- Expanded tests/sql/financial-core-ledger.integration.sql to audit every private finance/bank/exchange table for RLS and denied API-role privileges, and every finance RPC for SECURITY DEFINER, pinned search_path and authenticated-only execution.\n- No production writes, migration applications, payment integrations, or deployments were performed. The staged bank contract SQL remains gated until a complete baseline and clean full-history replay are available.\n\n## Finance continuation — reviewer separation and full validation (2026-12-12)\n\n- Added separation-of-duties protection to staged bank loan review: the applicant cannot review their own application even when they also hold an owner/chair/director/credit-manager role.\n- Added a PostgreSQL CHECK constraint preventing reviewed_by from equalling applicant_user_id, so the invariant also holds for privileged direct writes. The disposable lifecycle test verifies both the RPC rejection and direct database constraint.\n- Expanded financial ACL integration coverage across every private finance/bank/exchange table and every finance RPC: RLS enabled, no direct anon/authenticated table privileges, pinned SECURITY DEFINER search_path, authenticated execution and no anon execution.\n- Latest exact branch head c425389362ab216086f64b8a98f51b41a8910447 passed all five GitHub Actions workflows: financial PostgreSQL lifecycle, security SQL integration, non-E2E security regression, platform hardening, and build/package verification. Build included browser smoke, architecture/syntax checks, full unit/regression suite, Signal relay integration and source packaging.\n- Full-history migration generation remains blocked at the first tracked migration: clean local Supabase applies 20261031195853_rim_privacy_and_locales_v2.sql, which alters public.profiles before any tracked migration creates it. The generator stops before db reset and does not commit the generated staged finance migration.\n- The read-only baseline diagnostic was executed against production; all three statements ran successfully. It reports 64 pre-migration baseline candidate tables, 138 tables created by tracked migrations, and identifies the first migration dependencies. No baseline DDL was generated or applied.\n- Production remains unchanged: no DDL/DML, migration push, external payment integration or deployment. E2E/auth/RIN/MCP implementation was not modified.\n